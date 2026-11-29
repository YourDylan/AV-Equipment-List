"""Turn the old Board Kit Builder's catalogue into starting entries for the equipment list.

Input: a JSON dump of the builder's parts, screens and brackets (made by reading the builder page in a browser).
Output: data/seed/builder-parts.json, in the list's Import format.

Everything it writes is marked for checking (the yellow "filled by Claude" marks), because the old builder's figures
were never checked against data sheets field by field, and the port signals and purposes here are worked out from each
port's name. Generic stand-ins in the builder (a "PoE injector", a "power rail") are left out: the list is for real products.
"""
import json, re, sys, datetime

src = sys.argv[1] if len(sys.argv) > 1 else '/tmp/builder-cat.json'
out = sys.argv[2] if len(sys.argv) > 2 else 'data/seed/builder-parts.json'
d = json.load(open(src))

SKIP = {'window', 'ext_tx', 'ext_rx', 'poeinj', 'poeinj_1g', 'barpsu', 'rail4', 'rail6', 'patch6', 'patch12'}
ROLE = {'bar': 'Video bar', 'codec': 'Codec', 'camera': 'Camera', 'ptz': 'Camera', 'dsp': 'DSP', 'amp': 'Amplifier',
        'switch': 'Network switch', 'poeinj': 'PoE injector', 'extender': 'Extender', 'exttx': 'Extender', 'splitter': 'Splitter',
        'usbext': 'USB extender', 'control': 'Control processor', 'psu': 'Power supply', 'power': 'Power board',
        'touch': 'Touch panel', 'micc': 'Microphone', 'spk': 'Speaker', 'pc': 'Room PC', 'assist': 'Hearing assistance',
        'projector': 'Projector', 'patch': 'Patch panel'}
MAKERS = ['Williams Sound', 'Q-SYS', 'Cisco', 'Poly', 'Yealink', 'Lenovo', 'Blustream', 'QSC', 'Biamp', 'Extron', 'Shure',
          'Quest', 'Logitech', 'Clockaudio', 'Netgear', 'Crestron', 'Icron', 'Epson', 'LG', 'Samsung', 'Sharp', 'EzyMount',
          'Atdec', 'Chief']
SYSTEM = {'Cisco': 'Cisco', 'Poly': 'Poly', 'Yealink': 'Yealink', 'Logitech': 'Logitech', 'Q-SYS': 'Q-SYS', 'QSC': 'Q-SYS',
          'Biamp': 'Biamp', 'Crestron': 'Crestron', 'Shure': 'Shure'}
CONN = {'rj45': 'RJ45', 'hdmi': 'HDMI', 'usba': 'USB-A', 'usbc': 'USB-C', 'jack': '3.5 mm jack', 'sfp': 'SFP',
        'iec': 'IEC C14 (C13 lead)', 'micro': 'Micro USB', 'dc': 'DC barrel', 'rca': 'RCA'}
BRAND = {'lg': 'LG', 'samsung': 'Samsung', 'sharp': 'Sharp'}


def slug(s):
    return re.sub(r'^-+|-+$', '', re.sub(r'[^a-z0-9]+', '-', s.lower()))[:80]


def split_name(name):
    for m in MAKERS:
        if name.startswith(m + ' '):
            return m, name[len(m) + 1:]
    return name.split(' ')[0], ' '.join(name.split(' ')[1:])


def port(p):
    """Work out signals, direction and purpose from a port's connector and the name printed by it."""
    c, l = p.get('conn'), (p.get('label') or '')
    t = l.lower()
    sig, dr, pu = [], '', ''
    if c == 'iec':
        sig, dr, pu = ['Mains power'], 'In', 'Power in'
    elif c == 'dc':
        sig, dr, pu = ['DC power'], 'In', 'Power in'
    elif c == 'hdmi':
        sig = ['Video (HDMI)']
        if 'out' in t: dr, pu = 'Out', 'Screen out'
        elif 'camera' in t: dr, pu = 'In', 'Camera in'
        elif 'in' in t or 'laptop' in t: dr, pu = 'In', 'Content in'
    elif c == 'rj45':
        if 'console' in t: sig, dr, pu = ['RS-232 control'], 'Both', 'Control'
        elif 'camera control' in t: sig, dr, pu = ['RS-232 control'], 'Out', 'Control'
        elif 'to the tx' in t: sig, dr, pu = ['HDBaseT'], 'Both', 'Link to its own kit'
        elif 'oob' in t or 'management' in t: sig, dr, pu = ['Network'], 'Both', 'Control'
        elif 'poe+ in' in t: sig, dr, pu = ['Network', 'PoE power'], 'In', 'Network uplink'
        elif 'touch' in t or 'navigator' in t: sig, dr, pu = ['Network', 'PoE power'], 'Out', 'Touch panel link'
        elif 'poe' in t: sig, dr, pu = ['Network', 'PoE power'], 'Out', 'Network to a device'
        elif t.startswith('port'): sig, dr, pu = ['Network'], 'Both', 'Network to a device'
        elif 'lan' in t or 'ethernet' in t: sig, dr, pu = ['Network'], 'Both', 'Network uplink'
        else: sig = ['Network']
    elif c == 'sfp':
        sig, dr, pu = ['Network'], 'Both', 'Network uplink'
    elif c in ('usba', 'micro'):
        sig = ['USB data']
        if 'management' in t or 'service' in t: dr, pu = 'Both', 'Control'
        else: dr, pu = 'Out', 'USB to peripheral'
    elif c == 'usbc':
        if 'console' in t: sig, dr, pu = ['USB data'], 'Both', 'Control'
        else: sig, dr, pu = ['USB data'], 'Both', 'USB to computer'
    elif c in ('jack', 'rca'):
        if 'mic' in t: sig, dr, pu = ['Analogue mic'], 'In', 'Mic in'
        elif 'in' in t.split(' ') or t.startswith('line in'): sig, dr, pu = ['Analogue audio (line)'], 'In', 'Audio in'
        else: sig, dr, pu = ['Analogue audio (line)'], 'Out', 'Audio out'
    return {'label': l, 'connector': CONN.get(c, 'Other'), 'signals': sig, 'direction': dr, 'purpose': pu, 'count': 1,
            'side': '', 'note': '', '_claude': True}


def group_ports(ps):
    """A run of identical numbered ports (Port 1 … Port 24) becomes one row with a count."""
    num = lambda p: int(re.match(r'^(?:Port|SFP) (\d+)', p['label']).group(1)) if re.match(r'^(?:Port|SFP) \d+', p['label']) else None
    first = next((i for i, p in enumerate(ps) if num(p) is not None), None)
    if first is not None:  # numbered ports in number order (the photos list them top row, bottom row)
        numbered = sorted([p for p in ps if num(p) is not None], key=num)
        ps = [p for p in ps[:first] if num(p) is None] + numbered + [p for p in ps[first:] if num(p) is None]
    out = []
    for p in ps:
        m = re.match(r'^(Port|SFP) (\d+)', p['label'])
        prev = out[-1] if out else None
        key = (p['connector'], tuple(p['signals']), p['direction'], p['purpose'])
        if m and prev and prev.get('_run') == (m.group(1), key) and prev['_last'] + 1 == int(m.group(2)):
            prev['count'] += 1; prev['_last'] = int(m.group(2))
            prev['label'] = re.sub(r'\d+(–\d+)?$', '', prev['label']).rstrip() + ' ' + str(prev['_first']) + '–' + m.group(2)
            continue
        if m:
            p['_run'], p['_first'], p['_last'] = (m.group(1), key), int(m.group(2)), int(m.group(2))
        out.append(p)
    for p in out:
        for k in ('_run', '_first', '_last'): p.pop(k, None)
        p['label'] = re.sub(r'^Port (\d+–\d+)$', r'Ports \1', p['label'])
    return out


CAPS = {  # what the builder's capacity table says each head unit can take
    'cisco_bar': dict(out=None, tmic=1, ipmic=None, ptz=0, ptzIp=0), 'cisco_barpro': dict(out=3, tmic=3, ipmic=8, ptz=2, ptzIp=1),
    'cisco_codeceq': dict(out=3, tmic=8, ipmic=8, ptz=3, ptzIp=3), 'poly_x52': dict(out=2), 'poly_x72': dict(out=2, tmic=3, ipmic=3, ptz=2, ptzIp=2),
    'yl_a40': dict(tmic=2), 'yl_a50': dict(out=2, tmic=3), 'poly_v12': dict(out=0)}
CAPROW = {'out': ('Screen', 'screens', 'Video (HDMI)', 'Screens it drives'), 'tmic': ('Microphone', 'devices', '', 'Table mics of its own brand'),
          'ipmic': ('Microphone', 'devices', 'Network', 'Ceiling or network mics'), 'ptz': ('Camera', 'devices', 'Video (HDMI)', 'PTZ cameras over HDMI'),
          'ptzIp': ('Camera', 'devices', 'Network', 'PTZ cameras over the network')}


def blank():
    return {'id': '', 'maker': '', 'model': '', 'partNumbers': [], 'variants': '', 'role': '', 'alsoRoles': [], 'lifecycle': 'Current',
            'replacedBy': '', 'link': '', 'size': {'w': None, 'h': None, 'd': None, 'kg': None}, 'mounting': [], 'vesa': '', 'rackU': None,
            'clearance': '', 'power': {'source': '', 'poeClass': '', 'wattsTyp': None, 'wattsMax': None, 'plug': '', 'brick': '', 'leadM': None, 'heatBtu': None},
            'ports': [], 'limits': [], 'coverage': {}, 'system': '', 'platforms': [], 'lockins': '', 'worksNote': '',
            'commercial': {'priceAud': None, 'priceDate': '', 'supplier': '', 'warrantyYears': None, 'availableAu': ''},
            'files': {'datasheet': None, 'manual': None, 'photos': [], 'cad': []}, 'notes': '', 'claude': [], 'checked': None,
            'createdBy': None, 'createdAt': now, 'updatedBy': None, 'updatedAt': now}


def flag(p):
    """Mark every filled field for checking."""
    keys = ['maker', 'model', 'partNumbers', 'role', 'alsoRoles', 'system', 'mounting', 'vesa', 'link', 'rackU']
    keys += ['size.' + k for k in ('w', 'h', 'd', 'kg')] + ['power.' + k for k in ('source', 'poeClass', 'wattsTyp', 'wattsMax', 'plug', 'brick', 'leadM')]
    keys += ['coverage.' + k for k in p['coverage']]
    def get(o, path):
        for k in path.split('.'): o = (o or {}).get(k)
        return o
    p['claude'] = [k for k in keys if get(p, k) not in (None, '', [])]
    for l in p['limits']: l['_claude'] = True
    return p


now = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.000Z')
products = []
for c in d['parts']:
    if c['id'] in SKIP: continue
    p = blank()
    name = c['name']
    pn = re.findall(r'\(([A-Z0-9][A-Z0-9-]{4,})\)', name)
    name = re.sub(r'\s*\(([A-Z0-9][A-Z0-9-]{4,})\)', '', name)
    p['maker'], p['model'] = split_name(name)
    p['partNumbers'] = pn
    p['role'] = ROLE.get(c['kind'], 'Other')
    if c['kind'] == 'bar': p['alsoRoles'] = ['Camera', 'Microphone', 'Speaker']
    p['system'] = SYSTEM.get(p['maker'], '')
    p['size'] = {'w': c.get('w'), 'h': c.get('h'), 'd': c.get('t'), 'kg': c.get('kg')}
    if c.get('rack'): p['mounting'] = ['Rack']
    if c.get('pd'):
        p['power']['source'] = 'PoE'
        if c.get('poeW'): p['power']['wattsMax'] = c['poeW']
    elif c.get('mains'):
        p['power']['source'] = 'Mains'
    elif c.get('psu'):
        p['power']['source'] = 'DC'; p['power']['brick'] = 'External power supply'
    if c.get('lead'): p['power']['leadM'] = c['lead'] / 1000 if c['lead'] > 20 else c['lead']
    if c['kind'] in ('switch', 'poeinj') and c.get('poeW') and not c.get('pd'):
        p['limits'].append({'what': 'PoE power', 'max': c['poeW'], 'unit': 'W', 'via': 'PoE power', 'note': 'PoE budget'})
    if c.get('aec'): p['limits'].append({'what': 'AEC channels', 'max': c['aec'], 'unit': 'channels', 'via': '', 'note': ''})
    if c['kind'] == 'amp' and c.get('ch'): p['limits'].append({'what': 'Amplifier channels', 'max': c['ch'], 'unit': 'channels', 'via': '', 'note': ''})
    if c.get('outs'): p['limits'].append({'what': 'Screen', 'max': c['outs'], 'unit': 'screens', 'via': 'Video (HDMI)', 'note': 'Outputs'})
    for k, v in CAPS.get(c['id'], {}).items():
        if v is None: continue
        w, u, via, note = CAPROW[k]
        p['limits'].append({'what': w, 'max': v, 'unit': u, 'via': via, 'note': note})
    if c.get('ports'): p['ports'] = group_ports([port(x) for x in c['ports']])
    notes = []
    if c.get('note'): notes.append(c['note'])
    if c.get('est'): notes.append('Some of these figures were estimates in the old builder.')
    if c['kind'] == 'switch' and 'PoE' in name: notes.append('Check which ports carry PoE and add PoE power to their signals.')
    notes.append('Brought across from the old Board Kit Builder: check every yellow field against the data sheet. The old builder measured parts lying on the board, so height and depth may be swapped.')
    p['notes'] = ' '.join(notes)
    p['id'] = slug(p['maker'] + ' ' + p['model'])
    products.append(flag(p))

for s in d['displays']:
    p = blank()
    p['maker'] = BRAND.get(s['brand'], s['brand'].title())
    p['model'] = re.sub('^' + re.escape(p['maker']) + r'\s+', '', s['name'])
    p['role'] = 'Screen'; p['system'] = 'Any (standard connections)'
    p['size'] = {'w': s.get('w'), 'h': s.get('h'), 'd': s.get('d'), 'kg': s.get('kg')}
    p['mounting'] = ['VESA (screen)', 'Wall']
    if s.get('vesa'): p['vesa'] = '%d × %d' % tuple(s['vesa'])
    p['power']['source'] = 'Mains'
    if s.get('typW'): p['power']['wattsTyp'] = s['typW']
    if s.get('maxW'): p['power']['wattsMax'] = s['maxW']
    p['coverage'] = {k: v for k, v in {'screenIn': s.get('inch') or s.get('slot'), 'screenNits': s.get('nits')}.items() if v}
    if s.get('url') and str(s['url']).startswith('https://'): p['link'] = s['url']
    p['notes'] = ((s.get('note') or '') + ' ' + ('Some of these figures were estimates in the old builder. ' if s.get('est') else '') + 'Brought across from the old Board Kit Builder: check every yellow field against the data sheet.').strip()
    p['id'] = slug(p['maker'] + ' ' + p['model'])
    products.append(flag(p))

for b in d['brackets']:
    p = blank()
    p['maker'] = b['brand']; p['model'] = re.sub('^' + re.escape(b['brand']) + r'\s+', '', b['name'])
    p['role'] = 'Bracket or mount'; p['system'] = 'Any (standard connections)'; p['mounting'] = ['Wall']
    p['size'] = {'w': b.get('w'), 'h': b.get('h'), 'd': b.get('depth'), 'kg': b.get('kg')}
    if b.get('cap'): p['limits'].append({'what': 'Screen weight', 'max': b['cap'], 'unit': 'kg', 'via': '', 'note': 'Load rating'})
    if b.get('max'): p['limits'].append({'what': 'Screen size', 'max': b['max'], 'unit': 'in', 'via': '', 'note': 'From %s in' % b['min'] if b.get('min') else ''})
    p['notes'] = ((b.get('note') or '') + ' ' + ('Some of these figures were estimates in the old builder. ' if b.get('est') else '') + 'Brought across from the old Board Kit Builder: check every yellow field against the data sheet.').strip()
    p['id'] = slug(p['maker'] + ' ' + p['model'])
    products.append(flag(p))

ids = [p['id'] for p in products]
dup = {i for i in ids if ids.count(i) > 1}
for i in dup:
    for n, p in enumerate([p for p in products if p['id'] == i][1:], 2): p['id'] = i + '-' + str(n)
json.dump({'format': 'av-equipment-list', 'version': 1, 'exported': now, 'products': products}, open(out, 'w'), indent=1, ensure_ascii=False)
print(len(products), 'products written to', out)
