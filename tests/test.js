// Checks the equipment list page in a real browser, without Claude's servers: the page runs in "this browser only" mode
// and a stand-in for Claude answers "Fill with Claude". Run: node tests/test.js
const path = require('path'), http = require('http'), fs = require('fs');
let playwright; try { playwright = require('playwright'); } catch (e) { playwright = require('/opt/npm-tools/node_modules/playwright'); }
const chrome = fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined;
const root = path.resolve(__dirname, '../app');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.pdf': 'application/pdf' };
const server = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0].split('#')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });

(async () => {
  await new Promise(r => server.listen(0, r)); const url = 'http://localhost:' + server.address().port + '/';
  const browser = await playwright.chromium.launch({ executablePath: chrome, args: ['--no-sandbox'] });
  let fails = 0; const errs = []; const ok = (c, m) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };

  // a one-page "data sheet" to read
  const mk = await browser.newPage();
  await mk.setContent('<h1>Room Bar Pro data sheet TESTSHEET-123</h1><p>Dimensions 960 x 140 x 115 mm. Weight 5.2 kg. Power 100-240 V AC.</p><p>Ports: 2 x HDMI in, 1 x HDMI out, Ethernet, USB-C.</p>');
  const pdf = await mk.pdf({ format: 'A4' }); const pdfPath = '/tmp/avel-test-sheet.pdf'; fs.writeFileSync(pdfPath, pdf); await mk.close();

  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  await ctx.addInitScript(() => {
    window.claude = { use: async n => {
      if (n !== 'sample') return null;
      const f = async () => ({ text: '' });
      f.limits = async () => ({ maxPromptBytes: 262144, images: { maxCount: 8, maxInputBytes: 20e6, mediaTypes: ['image/jpeg', 'image/png'] } });
      f.json = async (input, opts) => {
        window.__asked = { input, images: opts && opts.images ? opts.images.length : 0, tier: opts && opts.modelTier };
        if (window.__hold) {   // a slow answer: wait to be released (or stopped), writing part of it on the way
          await new Promise((res, rej) => { window.__release = res; opts.signal.addEventListener('abort', () => rej({ code: 'cancelled' })); });
          opts.onText({ text: '{"ports":[{"connector":"HDMI"},{"connector":"RJ45"}', delta: '' });
          await new Promise(r => setTimeout(r, 1500));
        }
        if (/There are no documents/.test(input) && /MXA920/.test(input))   // nothing to read: what Claude already knows
          return { fromSources: {}, fromKnowledge: { role: 'Microphone', system: 'Shure', coverage: { micRadiusM: 4.6, micAreaM2: 85 }, power: { source: 'PoE', poeClass: 'Class 2 (7 W)' },
            ports: [{ label: 'Network', connector: 'RJ45', signals: ['Network', 'PoE power', 'Dante'], direction: 'Both', purpose: 'Network uplink', count: 1 }] } };
        if (/There are no documents/.test(input)) return { fromSources: {}, fromKnowledge: {} };
        if (!/TESTSHEET-123/.test(input)) return {};
        return { maker: 'Ignored Maker', size: { w: 960, h: 140, d: 115, kg: '5.2 kg' }, role: 'Video bar', alsoRoles: ['Camera', 'Microphone', 'Speaker'], system: 'Cisco',
          power: { source: 'Mains', plug: 'IEC C7 lead' },
          ports: [{ label: 'HDMI in', connector: 'HDMI', signals: ['Video (HDMI)'], direction: 'In', purpose: 'Content in', count: 2, side: 'Back' },
                  { label: 'Network', connector: 'RJ45', signals: ['Network'], direction: 'Both', purpose: 'Network uplink', count: 1, side: 'Back' }],
          limits: [{ what: 'Microphone', max: 3, unit: 'devices', via: 'Network', note: 'Ceiling mics' }],
          coverage: { camHFov: 120, micRadiusM: 4 }, commercial: { warrantyYears: 1 } };
      };
      return f; } };
  });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto(url); await p.waitForTimeout(500);
  ok(await p.evaluate(() => /No products yet/.test(document.getElementById('emptymsg').textContent)), 'an empty list says how to start');
  ok(await p.evaluate(() => !!document.getElementById('seedbtn')), 'an empty list offers the parts from the old builder');
  ok(await p.evaluate(() => document.getElementById('conn').textContent === 'This browser only'), 'without the shared list it says it is saving in this browser only');

  // add a product
  await p.click('#addbtn'); await p.fill('#amaker', 'Cisco'); await p.fill('#amodel', 'Room Bar Pro'); await p.fill('#apart', 'CS-BARPRO-K9'); await p.click('#addform button[type=submit]');
  await p.waitForTimeout(300);
  ok(await p.evaluate(() => !!document.querySelector('#rows tr[data-id="cisco-room-bar-pro"]') && /Room Bar Pro/.test(document.querySelector('#ehead h2').textContent)), 'Add product puts it on the list and opens its page');
  ok(await p.evaluate(() => location.hash === '#p-cisco-room-bar-pro'), 'the open product is in the address, so a link opens it');
  // a duplicate is caught
  await p.click('#addbtn'); await p.fill('#amaker', 'cisco'); await p.fill('#amodel', 'room bar pro'); await p.click('#addform button[type=submit]'); await p.waitForTimeout(150);
  ok(await p.evaluate(() => /Already on the list/.test(document.getElementById('addmsg').textContent)), 'adding the same product twice warns first');
  await p.click('#adddlg [data-close]');

  // upload the data sheet and fill with Claude
  await p.setInputFiles('input[data-up="datasheet"]', pdfPath); await p.waitForTimeout(400);
  ok(await p.evaluate(() => !!window.__avel.EDIT.files.datasheet && /pdf/.test(window.__avel.EDIT.files.datasheet.type)), 'the data sheet PDF is kept on the product');
  await p.click('[data-act="claude"]');
  await p.waitForFunction(() => !!document.querySelector('#claudebox .job.ok, #claudebox .job.bad'), null, { timeout: 30000 });
  ok(await p.evaluate(() => /filled in \d+ fields/.test(document.getElementById('claudebox').textContent) && document.querySelector('#claudebox .jbar i').style.width === '100%'), 'when Claude is done the bar is full and it says what it filled');
  const asked = await p.evaluate(() => window.__asked);
  ok(asked && /TESTSHEET-123/.test(asked.input) && asked.images >= 1 && asked.tier === 'complex', 'Claude is sent the data sheet text and its page as a picture (' + (asked && asked.images) + ' image)');
  ok(asked && /Word lists:/.test(asked.input) && /connectors: HDMI/.test(asked.input), 'Claude is told to use the word lists');
  ok(asked && /"camZoom": number \(×\) — Zoom \(total\)/.test(asked.input) && /total zoom the maker quotes/.test(asked.input) && await p.evaluate(() => /Zoom \(total\)/.test(document.querySelector('[data-wrap="coverage.camZoom"]').textContent)), 'camera zoom is the total zoom, on the page and in what Claude is asked');
  ok(asked && /length of the power lead that comes in the box/.test(asked.input) && /figure 8 \(IEC C7 lead, IEC C8 inlet\)/.test(asked.input) && !/heatBtu/.test(asked.input), 'Claude is asked for the power lead in the box and which lead it takes, not heat output');
  ok(await p.evaluate(() => !document.querySelector('[data-p="power.heatBtu"]') && /Power lead in the box/.test(document.querySelector('[data-wrap="power.leadM"]').textContent) && /socket on the unit goes under Ports/.test(document.querySelector('[data-wrap="power.plug"]').textContent)), 'there is no heat output field, and the lead field is the power lead in the box');
  const pw = await p.evaluate(() => { const A = window.__avel, w = A.words(), o = A.norm({ maker: 'A', model: 'B', power: { plug: 'IEC C7 lead' }, ports: [{ label: 'AC', connector: 'IEC C8 (C7 lead)' }, { label: 'AC2', connector: 'IEC C14 (C13 lead)' }] });
    return { c: w.connectors, pl: w.plugs, plug: o.power.plug, con: o.ports.map(x => x.connector) }; });
  ok(['IEC C14 inlet (standard IEC)', 'IEC C8 inlet (figure 8)', 'IEC C6 inlet (cloverleaf)'].every((x, i) => pw.c.indexOf(x) === pw.c.indexOf('IEC C14 inlet (standard IEC)') + i) && ['IEC C13 lead (standard IEC)', 'IEC C7 lead (figure 8)', 'IEC C5 lead (cloverleaf)'].every(x => pw.pl.includes(x)) && !pw.c.some(x => /lead\)$/.test(x)), 'power connectors have their real names: standard IEC, figure 8, then cloverleaf, for the inlet and the lead');
  ok(pw.plug === 'IEC C7 lead (figure 8)' && pw.con.join() === 'IEC C8 inlet (figure 8),IEC C14 inlet (standard IEC)', 'a product saved with the old names is brought up to date');
  ok(await p.evaluate(() => !('heatBtu' in window.__avel.norm({ maker: 'A', model: 'B', power: { heatBtu: 120, leadM: 3 } }).power)), 'an old heat output figure is dropped');
  const e1 = await p.evaluate(() => window.__avel.EDIT);
  ok(e1.maker === 'Cisco' && e1.size.w === 960 && e1.size.kg === 5.2 && e1.role === 'Video bar' && e1.system === 'Cisco', 'Claude fills empty fields (and never replaces one you typed, like the maker)');
  ok(e1.ports.length === 2 && e1.ports.every(x => x._claude) && e1.ports[0].count === 2 && e1.limits.length === 1, 'Claude fills the ports and limits, marked for checking');
  ok(e1.claude.includes('size.w') && !e1.claude.includes('maker'), 'what Claude filled is listed for checking');
  ok(await p.evaluate(() => document.querySelector('[data-wrap="size.w"]').classList.contains('cl') && document.querySelectorAll('#s_ports .prow.cl').length === 2 && document.querySelectorAll('#s_limits tr.cl').length === 1), 'Claude\'s fields and port rows show yellow');
  ok(await p.evaluate(() => /Needs checking/.test(document.querySelector('#rows tr[data-id="cisco-room-bar-pro"]').textContent)), 'the list shows it needs checking');
  ok(await p.evaluate(() => !!document.querySelector('#s_coverage [data-wrap="coverage.camHFov"]') && !!document.querySelector('#s_coverage [data-wrap="coverage.spkAngle"]') && !document.querySelector('#s_coverage [data-wrap="coverage.screenIn"]')), 'a video bar shows camera, mic and speaker coverage, not screen');

  // editing a yellow field clears it
  await p.fill('[data-p="size.w"]', '961'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => !window.__avel.EDIT.claude.includes('size.w') && !document.querySelector('[data-wrap="size.w"]').classList.contains('cl')), 'changing a yellow field makes it yours');
  // Claude is asked for every socket, and sent our ports without marks or flags
  ok(/list EVERY socket/.test(asked.input) && /Your list replaces ours/.test(asked.input), 'Claude is asked for every port on the product, since its list replaces ours');
  // a second fill: Claude's ports replace ours, keep marks, and flag what changed or is missing
  await p.evaluate(() => { const E = window.__avel.EDIT;
    E.ports[0].label = 'HDMI 1 (renamed)'; E.ports[0].count = 3; delete E.ports[0]._claude;
    E.ports[1].purpose = 'Network to a device'; E.ports[1].pos = { side: 'Back', on: 'photo', x: 0.4, y: 0.6 }; E.ports[1].note = 'my note'; delete E.ports[1]._claude;
    E.ports.push({ label: 'RS-232', connector: 'RS-232 (DB9)', signals: ['Control (RS-232)'], direction: 'Both', purpose: 'Control', count: 1, side: 'Back', note: '' });
    E.ports.push({ label: '', connector: '', signals: [], direction: '', purpose: '', count: 1, side: '', note: '' }); });
  const sent = await p.evaluate(() => JSON.parse(window.__avel.prompt(window.__avel.EDIT, '', []).split('What we have so far (keep it in mind; you may add to it):\n')[1].split('\n')[0]).ports);
  ok(sent.length === 3 && sent.every(x => !('pos' in x) && !('_claude' in x)), 'our ports go to Claude without their marks, flags or empty rows');
  await p.click('[data-act="claude"]'); await p.waitForFunction(() => /changed 2 ports/.test(document.getElementById('claudebox').textContent), null, { timeout: 30000 }).catch(() => {});
  const r2 = await p.evaluate(() => ({ e: window.__avel.EDIT, msg: document.getElementById('claudebox').textContent, orange: document.querySelectorAll('#s_ports .prow.cg').length, red: document.querySelectorAll('#s_ports .prow.cm').length, flag: [...document.querySelectorAll('#s_ports .pflag')].map(x => x.textContent).join(' | '), note: document.querySelector('.flagnote').textContent }));
  ok(r2.e.ports.length === 3 && r2.e.ports[0].label === 'HDMI in' && r2.e.ports[0].count === 2 && r2.e.ports[1].purpose === 'Network uplink', 'filling again puts Claude\'s ports over the ones you typed (an empty row is dropped)');
  ok(r2.e.ports[0]._changed && r2.e.ports[0]._was.label === 'HDMI 1 (renamed)' && r2.e.ports[0]._was.count === 3 && r2.e.ports[1]._was.purpose === 'Network to a device', 'each port it changed remembers what it was');
  ok(r2.e.ports[1].pos && r2.e.ports[1].pos.side === 'Back' && r2.e.ports[1].pos.x === 0.4 && r2.e.ports[1].note === 'my note', 'a port you marked keeps its mark and your note (' + JSON.stringify(r2.e.ports[1].pos) + ')');
  ok(r2.e.ports[2].label === 'RS-232' && r2.e.ports[2]._missing, 'a port of yours that Claude didn\'t list stays, flagged');
  ok(r2.orange === 2 && r2.red === 1 && /name was "HDMI 1 \(renamed\)", count was "3"/.test(r2.flag) && /didn.t find this port/.test(r2.flag), 'changed ports show orange with what they were, and the missing one has a red outline');
  ok(/changed 2 ports you had/.test(r2.msg) && /One port you had isn.t in its list/.test(r2.msg) && /keep their marks/.test(r2.msg) && /orange/.test(r2.note) && /red outline/.test(r2.note), 'the message and the note say what changed');
  ok(await p.evaluate(() => /Needs checking/.test(document.querySelector('#rows tr[data-id="cisco-room-bar-pro"]').textContent)), 'it needs checking again');
  await p.click('#s_ports [data-act="portkeep"][data-i="0"]'); await p.waitForTimeout(150);
  await p.click('#s_ports [data-act="portundo"][data-i="1"]'); await p.waitForTimeout(150);
  await p.click('#s_ports [data-act="portkeep"][data-i="2"]'); await p.waitForTimeout(150);
  const r3 = await p.evaluate(() => ({ e: window.__avel.EDIT, n: document.querySelectorAll('#s_ports .pflag, #s_ports .prow.cg, #s_ports .prow.cm').length }));
  ok(r3.e.ports[0].label === 'HDMI in' && !r3.e.ports[0]._changed && r3.e.ports[1].purpose === 'Network to a device' && !r3.e.ports[1]._was && r3.e.ports[1].pos && !r3.e.ports[2]._missing && r3.n === 0, '"Keep Claude\'s", "Put mine back" and "Keep it" each settle a port');
  // matching Claude's ports to ours
  const mt = await p.evaluate(() => { const A = window.__avel, mk = ports => A.norm({ maker: 'T', model: 'M', ports });
    const a = mk([{ label: 'LAN', connector: 'RJ45', signals: ['Network'], direction: 'Both', purpose: 'Network uplink', count: 1, pos: { side: 'Back', on: 'photo', x: 0.1, y: 0.5 } },
      { label: 'HDMI in', connector: 'HDMI', signals: ['Video (HDMI)'], direction: 'In', purpose: 'Content in', count: 1 }]);
    const n = A.merge(a, { fromSources: { ports: [{ label: 'Auxiliary', connector: 'RJ45', signals: ['Network'], direction: 'Both', purpose: 'Other', count: 1 },
      { label: 'Ethernet', connector: 'RJ45', signals: ['Network'], direction: 'Both', purpose: 'Network uplink', count: 1 },
      { label: 'HDMI out', connector: 'HDMI', signals: ['Video (HDMI)'], direction: 'Out', purpose: 'Screen out', count: 3 }] },
      fromKnowledge: { ports: [{ label: 'Ethernet', connector: 'RJ45', signals: ['Network'], direction: 'Both', purpose: 'Network uplink' }, { label: 'USB-C', connector: 'USB-C', signals: ['USB audio'], direction: 'Both', purpose: 'USB to peripheral' }] } });
    return { n, ports: a.ports }; });
  ok(mt.ports[1].label === 'Ethernet' && mt.ports[1].pos && mt.ports[1]._was.label === 'LAN' && !mt.ports[0].pos, 'of two RJ45s, your "LAN" is matched to Claude\'s Ethernet, not the auxiliary one, and keeps its mark');
  ok(mt.ports[2].label === 'HDMI out' && mt.ports[mt.ports.length - 1].label === 'HDMI in' && mt.ports[mt.ports.length - 1]._missing, 'an HDMI out is never taken for your HDMI in');
  ok(mt.ports.filter(x => x.label === 'Ethernet').length === 1 && mt.ports.some(x => x.label === 'USB-C' && x._known), 'a port Claude knows of that the data sheet doesn\'t show is added, without doubling one it does');
  // the ports in % done: there are ports, each row described (with its side), every socket marked on a photo
  const pcx = await p.evaluate(() => { const A = window.__avel, pic = { asset: 'p1', name: 'b.jpg', type: 'image/jpeg' }, ks = l => l.map(o => o.k + ':' + o.ok).join(',');
    const none = A.norm({ maker: 'M', model: 'S', role: 'Splitter' });
    const half = A.norm({ maker: 'M', model: 'S', role: 'Splitter', ports: [{ connector: 'HDMI', signals: ['Video (HDMI)'], direction: 'In', purpose: 'Content in', side: '', count: 2 }, { connector: 'DC barrel', signals: ['DC power'], direction: 'In', purpose: 'Power in', side: 'Back' }] });
    const done = A.norm({ maker: 'M', model: 'S', role: 'Splitter', portViews: { Back: { pic, crop: [0, 0, 1, 1], ar: 5 } }, ports: [{ connector: 'HDMI', signals: ['Video (HDMI)'], direction: 'In', purpose: 'Content in', side: 'Back', count: 1, pos: { side: 'Back', on: 'pic', x: .5, y: .5 } }] });
    const cable = A.norm({ maker: 'M', model: 'C', role: 'Cable or adapter', ports: [{ connector: 'HDMI', signals: ['Video (HDMI)'], direction: 'Both', purpose: 'Other', side: 'Back' }] });
    const bracket = A.norm({ maker: 'M', model: 'B', role: 'Bracket or mount' });
    const sc = x => A.score(x);
    return { none: ks(A.portChecks(none)), half: ks(A.portChecks(half)), left: A.portsLeft(half), done: ks(A.portChecks(done)), cable: ks(A.portChecks(cable)), bracket: A.portChecks(bracket).length, s: [sc(none), sc(half), sc(done)] }; });
  ok(pcx.none === 'listed:false,described:false,marked:false' && pcx.half === 'listed:true,described:false,marked:false' && JSON.stringify(pcx.left) === '["a side on row 1","3 sockets to mark on a photo (below)"]'
    && pcx.done === 'listed:true,described:true,marked:true' && pcx.cable === 'listed:true,described:true' && pcx.bracket === 0 && pcx.s[0] < pcx.s[1] && pcx.s[1] < pcx.s[2],
    'ports count three times in % done (listed, each row described with its side, every socket marked on a photo; a cable isn\'t photographed, a bracket has none), and the Ports section says what\'s left (' + JSON.stringify(pcx) + ')');
  // picking a connector fills in the obvious, never over what's there
  const cfx = await p.evaluate(() => { const A = window.__avel, a = { connector: 'DC barrel', signals: [], direction: '', purpose: '' }, b = { connector: 'RJ45', signals: ['PoE power'], direction: '', purpose: '' }, c = { connector: 'HDMI', signals: [], direction: '', purpose: '' }, d = { connector: 'XLR', signals: [], direction: '', purpose: '' };
    [a, b, c, d].forEach(A.conFill); return [a, b, c, d].map(x => x.signals.join('+') + '/' + x.direction + '/' + x.purpose); });
  ok(JSON.stringify(cfx) === '["DC power/In/Power in","PoE power/Both/","Video (HDMI)//","//"]', 'picking a connector fills its usual signals, direction and purpose when they\'re empty: DC barrel is DC power, In, Power in; an RJ45 keeps its PoE and gets Both; an HDMI only its signal; an XLR nothing (' + JSON.stringify(cfx) + ')');
  // Fill with Claude reads the port photos: it marks sockets nobody has marked from where it saw them, and says where the photo and data sheet differ
  const phx = await p.evaluate(() => { const A = window.__avel, pic = { asset: 'p1', name: 'b.jpg', type: 'image/jpeg' };
    const x = A.norm({ maker: 'Y', model: 'Bar', role: 'Video bar', portViews: { Back: { pic, crop: [0, 0, 1, 1], ar: 5 }, 'Back 2': { pic, crop: [.1, .1, .9, .9], ar: 2 } },
      ports: [{ label: 'HDMI out', connector: 'HDMI', signals: ['Video (HDMI)'], direction: 'Out', purpose: 'Screen out', side: 'Back', count: 2, pos: [{ side: 'Back', on: 'pic', x: .1, y: .5 }, null] }] });
    const n = A.merge(x, { fromSources: { photoVsSheet: ['The data sheet shows no Ethernet port'], ports: [
      { label: 'HDMI out', connector: 'HDMI', signals: ['Video (HDMI)'], direction: 'Out', purpose: 'Screen out', side: 'Back', count: 2, at: [{ view: 'Back', x: .9, y: .9 }, { view: 'Back', x: .3, y: .4 }] },
      { label: 'Ethernet', connector: 'RJ45', signals: ['Network'], direction: 'Both', purpose: 'Network uplink', side: 'Back', count: 1, at: [{ view: 'Back 2', x: .5, y: .3 }] },
      { label: 'USB', connector: 'USB-A', signals: ['USB data'], direction: 'Both', purpose: 'USB to peripheral', side: 'Left', count: 1, at: [{ view: 'Left', x: .5, y: .5 }] },
      { label: 'Line out', connector: '3.5 mm jack', signals: ['Analogue audio (line)'], direction: 'Out', purpose: 'Audio out', side: 'Back', count: 1, at: [{ view: 'Back 2', x: .05, y: .5 }] }] } });
    const by = l => x.ports.find(q => q.label === l);
    return { n: { marked: n.marked, differ: n.differ }, hdmi: by('HDMI out').pos, eth: by('Ethernet').pos, usb: by('USB').pos, line: by('Line out').pos, flag: !!by('HDMI out')._claude, at: x.ports.some(q => '_at' in q),
      pr: /"at": \[\{"view"/.test(A.prompt(x, '', [])) && /photoVsSheet/.test(A.prompt(x, '', [])), views: A.photoViews(x) }; });
  ok(phx.n.marked === 2 && JSON.stringify(phx.n.differ) === '["The data sheet shows no Ethernet port"]' && phx.hdmi[0].x === .1 && phx.hdmi[1].x === .3 && phx.hdmi[1].y === .4 && phx.flag
    && phx.eth.view === 'Back 2' && phx.eth.side === 'Back' && phx.eth.x === .5 && Math.abs(phx.eth.y - .25) < 1e-9 && !phx.usb && !phx.line && !phx.at && phx.pr && JSON.stringify(phx.views) === '["Back","Back 2"]',
    'Fill with Claude reads the port photos: a socket already marked stays put, one not marked gets where Claude saw it (on the right photo, allowing for its crop), nothing is marked on a photo that isn\'t there or off the photo, and the differences from the data sheet are reported (' + JSON.stringify(phx) + ')');
  // estimates and N/A
  const es = await p.evaluate(() => { const A = window.__avel, x = A.norm({ maker: 'Neat', model: 'Bar Pro', role: 'Video bar', alsoRoles: ['Camera', 'Microphone', 'Speaker'], coverage: { camHFov: 113 } });
    const n = A.merge(x, { fromSources: { coverage: { micRadiusM: 10 }, notPublished: ['coverage.spkSpl', 'power.wattsTyp', 'maker', 'coverage.micRadiusM'] } });
    const y = A.norm({ maker: 'Shure', model: 'Ceiling', role: 'Microphone', mounting: ['Ceiling'], coverage: { micRadiusM: 4 } }); A.applyEstimates(y);
    return { x, n, y, st: A.score(x) }; });
  ok(es.x.coverage.camVFov === 97 && /113° horizontal view, for a 4:3 sensor/.test(es.x.est['coverage.camVFov']), 'with no vertical view, it\'s worked out from the horizontal one for a 4:3 sensor (113° gives 97°), marked as an estimate');
  ok(es.x.coverage.micAreaM2 === 157 && /Half circle of the 10 m/.test(es.x.est['coverage.micAreaM2']) && es.y.coverage.micAreaM2 === 50 && /Full circle/.test(es.y.est['coverage.micAreaM2']), 'pickup area is a half circle of the radius in front of a video bar (10 m gives 157 m²), and a full circle for a ceiling mic');
  ok(es.x.coverage.spkAreaM2 === 157 && es.x.coverage.spkAngle === 180 && /same 10 m as its mics/.test(es.x.est['coverage.spkAreaM2']), 'a video bar\'s speakers are taken to cover the same 10 m as its mics');
  ok(es.x.na.includes('coverage.spkSpl') && es.x.na.includes('power.wattsTyp') && !es.x.na.includes('maker') && !es.x.na.includes('coverage.micRadiusM') && es.n.na === 2 && es.n.est === 4 && es.x.claude.includes('coverage.camVFov'), 'figures the maker doesn\'t publish are marked N/A (but never a filled field or a name); estimates show yellow');
  await p.click('#addbtn'); await p.fill('#amaker', 'Neat'); await p.fill('#amodel', 'Estimate Test'); await p.click('#addform button[type=submit]'); await p.waitForTimeout(300);
  await p.selectOption('[data-p="role"]', 'Video bar'); await p.waitForTimeout(200);
  await p.fill('[data-p="coverage.camHFov"]', '90'); await p.fill('[data-p="coverage.micRadiusM"]', '6'); await p.click('#s_coverage h3'); await p.waitForTimeout(150);
  await p.click('[data-act="estimate"]'); await p.waitForTimeout(150);
  const ep = await p.evaluate(() => ({ e: window.__avel.EDIT, note: (document.querySelector('[data-wrap="coverage.camVFov"] .estnote') || {}).textContent || '', dashed: document.querySelector('[data-wrap="coverage.camVFov"]').classList.contains('est') }));
  ok(ep.e.coverage.camVFov === 74 && ep.e.coverage.micAreaM2 === 57 && /Estimate: Worked out from the 90°/.test(ep.note) && ep.dashed, 'Work out estimates fills them in on the page, each saying how');
  await p.fill('[data-p="coverage.micRadiusM"]', '8'); await p.click('#s_coverage h3'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => window.__avel.EDIT.coverage.micAreaM2 === 101), 'changing the radius brings the estimated area up to date');
  await p.fill('[data-p="coverage.camVFov"]', '60'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => !('coverage.camVFov' in window.__avel.EDIT.est) && !document.querySelector('[data-wrap="coverage.camVFov"] .estnote')), 'typing your own figure over an estimate makes it yours');
  await p.click('[data-na="coverage.spkSpl"]'); await p.waitForTimeout(150);
  const na1 = await p.evaluate(() => ({ na: window.__avel.EDIT.na, note: (document.querySelector('[data-wrap="coverage.spkSpl"] .estnote') || {}).textContent || '' }));
  ok(na1.na.includes('coverage.spkSpl') && /N\/A: not published/.test(na1.note), 'N/A marks a figure the maker doesn\'t publish');
  await p.click('[data-unna="coverage.spkSpl"]'); await p.waitForTimeout(150);
  ok(await p.evaluate(() => !window.__avel.EDIT.na.includes('coverage.spkSpl') && !!document.querySelector('[data-na="coverage.spkSpl"]')), 'and Undo takes it off');
  await p.click('[data-na="power.wattsTyp"]'); await p.waitForTimeout(150);
  ok(await p.evaluate(() => window.__avel.EDIT.na.includes('power.wattsTyp') && /N\/A/.test(document.querySelector('[data-wrap="power.wattsTyp"]').textContent)), 'N/A works in the power section too');
  await p.click('[data-act="delete"]'); await p.waitForTimeout(100); await p.click('#askyes'); await p.waitForTimeout(300);
  await p.click('#rows tr[data-id="cisco-room-bar-pro"]'); await p.waitForTimeout(200);
  // a splitter's own specs
  const sx = await p.evaluate(() => { const A = window.__avel, x = A.norm({ maker: 'Lindy', model: '1x4', role: 'Splitter' });
    const pr = A.prompt(x, '', []); A.merge(x, { fromSources: { specs: { outputs: '4', maxRes: '4K60 4:4:4', hdcp: '2.2', maxDistM: 100 } } });
    return { x, pr, needs: A.needs(x), dsp: A.needs(A.norm({ maker: 'A', model: 'B', role: 'DSP' })) }; });
  ok(/"specs": \{"inputs": number/.test(sx.pr) && /"maxRes": one of 1080p60\|4K30/.test(sx.pr) && /what matters about a splitter/.test(sx.pr), 'Claude is asked for a splitter\'s own specs, with the options to pick from');
  ok(sx.x.specs.outputs === 4 && sx.x.specs.maxRes === '4K60 4:4:4' && sx.x.specs.hdcp === '2.2' && !('maxDistM' in sx.x.specs) && sx.x.claude.includes('specs.outputs'), 'they fill in, flagged, and an extender\'s spec (max distance) doesn\'t land on a splitter');
  ok(sx.needs.includes('specs.outputs') && sx.needs.includes('specs.maxRes') && !sx.dsp.some(k => /^specs\./.test(k)), 'a splitter\'s outputs, max resolution and HDCP count towards % done');
  await p.click('#addbtn'); await p.fill('#amaker', 'Lindy'); await p.fill('#amodel', 'Splitter Test'); await p.selectOption('#arole', 'Splitter'); await p.click('#addform button[type=submit]'); await p.waitForTimeout(300);
  const spp = await p.evaluate(() => ({ h: (document.querySelector('#s_specs h3') || {}).textContent, fields: [...document.querySelectorAll('#s_specs [data-wrap]')].map(x => x.dataset.wrap) }));
  ok(spp.h === 'Splitter specs' && spp.fields.includes('specs.outputs') && spp.fields.includes('specs.hdcp') && spp.fields.includes('specs.edid') && !spp.fields.includes('specs.maxDistM'), 'a splitter\'s page has a Splitter specs section (outputs, max resolution, HDCP, HDR, EDID…)');
  await p.selectOption('[data-p="specs.maxRes"]', '4K60 4:2:0'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => window.__avel.EDIT.specs.maxRes === '4K60 4:2:0'), 'a spec can be picked on the page');
  await p.selectOption('[data-p="role"]', 'Extender'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => /Extender specs/.test(document.querySelector('#s_specs h3').textContent) && !!document.querySelector('[data-wrap="specs.maxDistM"]') && !!document.querySelector('[data-wrap="specs.cable"]')), 'an extender gets its own: max distance, cable, HDBaseT, what goes over it');
  await p.selectOption('[data-p="role"]', 'Camera'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => !document.getElementById('s_specs')), 'roles without their own specs have no specs section');
  await p.click('[data-act="delete"]'); await p.waitForTimeout(100); await p.click('#askyes'); await p.waitForTimeout(300);
  await p.click('#rows tr[data-id="cisco-room-bar-pro"]'); await p.waitForTimeout(200);
  // prices and certifications
  const pc = await p.evaluate(() => { const A = window.__avel, x = A.norm({ maker: 'Neat', model: 'Bar Pro', platforms: ['Zoom Rooms', 'Microsoft Teams Rooms'], commercial: { warrantyYears: 2 } });
    A.merge(x, { fromSources: { platforms: ['Zoom Rooms', 'Google Meet'] }, fromKnowledge: { commercial: { priceAud: '7,983.99', priceDate: 'Nov 2026', supplier: 'PB Tech', warrantyYears: 1 } } });
    return { x, pr: A.prompt(x, '', []) }; });
  ok(pc.x.platforms.join() === 'Zoom Rooms,Microsoft Teams Rooms,Google Meet' && pc.x.claude.includes('platforms'), 'a certification Claude finds is added to the ones already there, and flagged');
  ok(pc.x.commercial.priceAud === 7983.99 && pc.x.commercial.supplier === 'PB Tech' && pc.x.commercial.priceDate === 'Nov 2026' && pc.x.claudeKnown.includes('commercial.priceAud') && pc.x.commercial.warrantyYears === 2, 'a price from a seller goes in with its supplier and date (dashed), and a warranty you typed stays');
  ok(/Never give a price from what you already know/.test(pc.pr), 'Claude is told never to give a price from memory');
  // one row per socket (so each can be marked) against Claude's "HDMI out ×3"
  const sp = await p.evaluate(() => { const A = window.__avel, h = (n, x) => ({ label: 'HDMI Out ' + n, connector: 'HDMI', signals: ['Video (HDMI)'], direction: 'Out', purpose: 'Screen out', count: 1, side: 'Back', pos: { side: 'Back', on: 'drawing', x, y: 0.34 } });
    const a = A.norm({ maker: 'T', model: 'Bar', ports: [h(1, 0.44), h(2, 0.35), h(3, 0.25),
      { label: 'HDMI In', connector: 'HDMI', signals: ['Video (HDMI)'], direction: 'In', purpose: 'Content in', count: 1, side: 'Back' },
      { label: 'Ethernet Port', connector: 'RJ45', signals: ['Network'], direction: 'Both', purpose: '', count: 1, side: '' }] });
    const n = A.merge(a, { fromSources: { ports: [{ label: 'HDMI out', connector: 'HDMI', signals: ['Video (HDMI)'], direction: 'Out', purpose: 'Screen out', count: 3 },
      { label: 'HDMI in', connector: 'HDMI', signals: ['Video (HDMI)'], direction: 'In', purpose: 'Content in', count: 2 },
      { label: 'Ethernet', connector: 'RJ45', signals: ['Network', 'PoE power'], direction: 'Both', purpose: 'Network uplink', count: 1 },
      { label: 'Auxiliary', connector: 'RJ45', signals: ['Other'], direction: 'Both', purpose: 'Other', count: 1 }] } });
    return { n, ports: a.ports }; });
  const outs = sp.ports.filter(x => /^HDMI Out \d$/.test(x.label));
  ok(outs.length === 3 && outs.every(x => x.pos && x.count === 1 && !x._changed) && !sp.ports.some(x => x._missing), 'Claude\'s "HDMI out ×3" covers your three HDMI Out rows: names and marks kept, nothing flagged as changed');
  const eth = sp.ports.find(x => x.connector === 'RJ45' && x.purpose === 'Network uplink');
  ok(eth && eth.label === 'Ethernet Port' && eth._claude && !eth._changed && eth.signals.includes('PoE power'), 'filling a gap in your port (its purpose, an extra signal) shows yellow, not as a change, and your more exact name stays');
  ok(sp.ports.filter(x => /HDMI in/i.test(x.label)).length === 2 && sp.n.ports === 2 && sp.n.changed === 0, 'an extra socket Claude found (a second HDMI in) is added as its own row, as is the auxiliary port');

  // with no files at all, Claude uses what it already knows, and those fields get a dashed outline
  await p.click('#addbtn'); await p.fill('#amaker', 'Shure'); await p.fill('#amodel', 'MXA920'); await p.click('#addform button[type=submit]'); await p.waitForTimeout(300);
  await p.click('[data-act="addport"]'); await p.selectOption('[data-port="0"][data-k="purpose"]', 'Network uplink'); await p.waitForTimeout(100);
  await p.click('[data-act="claude"]'); await p.waitForFunction(() => !!document.querySelector('#claudebox .job.ok, #claudebox .job.bad'), null, { timeout: 30000 });
  const kn = await p.evaluate(() => ({ e: window.__avel.EDIT, msg: document.getElementById('claudebox').textContent, dashed: !!document.querySelector('[data-wrap="coverage.micRadiusM"].ck'), prow: !!document.querySelector('#s_ports .prow.ck'), note: /dashed outline/.test(document.querySelector('.flagnote').textContent) }));
  ok(kn.e.coverage.micRadiusM === 4.6 && kn.e.coverage.micAreaM2 === 85 && kn.e.role === 'Microphone', 'with no data sheet, Claude fills the mic\'s pickup radius and area from what it knows');
  ok(kn.e.claudeKnown.includes('coverage.micRadiusM') && kn.dashed && kn.prow && kn.note && /already knows/.test(kn.msg), 'those fields and ports get a dashed outline, and the page says to check them against the maker\'s website');
  ok(kn.e.ports.length === 1 && kn.e.ports[0].connector === 'RJ45' && kn.e.ports[0]._known && !kn.e.ports[0]._changed, 'a placeholder port row with no connector or name is replaced by Claude\'s ports');
  ok(/can\'t search the web/.test(kn.msg) && /in a chat/.test(kn.msg), 'with no data sheet and no online look-up here, it says how to have it looked up online');
  // the look-up queue
  const q = await p.evaluate(async () => { const log = [], db = { collection: c => ({ doc: id => ({ set: async v => log.push(['set', c + '/' + id, v]), delete: async () => log.push(['delete', c + '/' + id]) }) }) };
    await window.__avel.queueLookup('shure-mxa920', true, db); await window.__avel.queueLookup('shure-mxa920', false, db); return log; });
  ok(q.length === 2 && q[0][0] === 'set' && q[0][1] === 'lookups/shure-mxa920' && q[0][2].at && q[1][0] === 'delete', 'a look-up puts a small note in the queue (lookups/<id>) for the look-up task, and a failed start takes it out');
  ok(await p.evaluate(() => !document.querySelector('[data-act="lookup"]') && !document.getElementById('lookstrip') && ![...document.querySelectorAll('#fstatus option')].some(o => o.value === 'lookup')), 'there is no "Ask for an online look-up" button, waiting list or schedule any more');
  // Fill with Claude starts the online look-up, after asking
  const fake = () => { window.__calls = []; window.__db = []; const db = { collection: c => ({ doc: id => ({ set: async v => window.__db.push(['set', c + '/' + id, v]), delete: async () => window.__db.push(['delete', c + '/' + id]) }) }) };
    return db; };
  await p.evaluate(fk => { const db = eval('(' + fk + ')')(); window.__avel.setLook({ triggerId: 'trig_test' }, { callTool: async (s, t, i) => { window.__calls.push([s, t, i]); if (window.__mcpFail) throw { code: window.__mcpFail }; return { payload: { ok: true } }; } }, db); }, fake.toString());
  await p.click('[data-act="claude"]'); await p.waitForTimeout(150);
  const dl = await p.evaluate(() => ({ open: document.getElementById('filldlg').open, text: document.getElementById('filltext').textContent, here: document.getElementById('fillhere').textContent }));
  ok(dl.open && /looks Shure MXA920 up online/.test(dl.text) && /uses your Claude usage/.test(dl.text) && dl.here === 'Only what Claude already knows', 'Fill with Claude first asks whether to look it up online too, and says it uses Claude usage');
  await p.click('#fillboth'); await p.waitForTimeout(300);
  const on = await p.evaluate(() => ({ calls: window.__calls, db: window.__db, l: window.__avel.EDIT.lookup, line: document.getElementById('lookline').textContent, btn: { disabled: document.querySelector('[data-act="claude"]').disabled, textContent: document.querySelector('[data-act="claude"]').textContent }, pill: document.querySelector('#rows tr[data-id="shure-mxa920"]').textContent }));
  ok(on.calls.some(c => c[0] === 'Claude Code Remote' && c[1] === 'fire_trigger' && c[2].trigger_id === 'trig_test' && /products\/shure-mxa920/.test(c[2].text)) && on.db.some(x => x[0] === 'set' && x[1] === 'lookups/shure-mxa920'), 'choosing it queues the product and starts the look-up task straight away');
  ok(on.l && on.l.at && /Claude is looking it up online/.test(on.line) && on.btn.disabled && /Looking it up online/.test(on.btn.textContent) && /Looking up/.test(on.pill), 'while it runs, the product and the list say so, and Fill with Claude waits');
  await p.evaluate(() => { const x = window.__avel.P['shure-mxa920']; x.lookup = Object.assign({}, x.lookup, { doneAt: new Date(Date.now() + 1000).toISOString(), note: 'Couldn\'t confirm the PoE class.', source: 'https://example.com/sheet.pdf' }); window.__avel.onlineDone(); });
  await p.click('#rows tr[data-id="shure-mxa920"]'); await p.waitForTimeout(150);
  ok(await p.evaluate(() => /Looked up online by Claude/.test(document.getElementById('lookline').textContent) && /PoE class/.test(document.getElementById('lookline').textContent) && !!document.querySelector('#lookline a[href="https://example.com/sheet.pdf"]') && !document.querySelector('[data-act="claude"]').disabled), 'when it\'s done, the product says what couldn\'t be found and where it came from');
  await p.evaluate(() => { window.__mcpFail = 'server_not_connected'; });
  await p.click('[data-act="claude"]'); await p.waitForTimeout(100); await p.click('#fillboth'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => document.getElementById('infodlg').open && /only be started from the Claude account that set it up/.test(document.getElementById('infotext').textContent) && !!window.__avel.EDIT.lookup.doneAt && window.__db.some(x => x[0] === 'delete')), 'from another account it says the look-up can only start from the one that set it up, takes it out of the queue, and keeps the last look-up');
  await p.click('#infodlg [data-close]'); await p.evaluate(() => { window.__mcpFail = null; window.__avel.setLook(null, null, null); });
  await p.fill('[data-p="coverage.micRadiusM"]', '4.5'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => !window.__avel.EDIT.claudeKnown.includes('coverage.micRadiusM') && !document.querySelector('[data-wrap="coverage.micRadiusM"].ck')), 'changing one of them makes it yours');
  await p.click('[data-act="delete"]'); await p.waitForTimeout(100); await p.click('#askyes'); await p.waitForTimeout(300);
  await p.click('#rows tr[data-id="cisco-room-bar-pro"]'); await p.waitForTimeout(200);

  // the role decides what a product has: a bracket has no ports or power
  const br = await p.evaluate(() => { const A = window.__avel, b = A.norm({ maker: 'Atdec', model: 'Test arm', role: 'Bracket or mount' });
    const pr = A.prompt(b, '', []);
    const n = A.merge(b, { fromSources: { size: { w: 500 }, power: { source: 'Mains' }, ports: [{ label: 'HDMI', connector: 'HDMI', signals: ['Video (HDMI)'], direction: 'In', purpose: 'Content in' }],
      limits: [{ what: 'Screen weight', max: 45, unit: 'kg', via: '' }] } });
    const both = A.norm({ maker: 'X', model: 'Y', role: 'Bracket or mount', alsoRoles: ['Screen'] }), cable = A.norm({ maker: 'X', model: 'C', role: 'Cable or adapter' });
    return { pr, b, n, st: A.status(A.norm({ maker: 'A', model: 'B', role: 'Bracket or mount' })), flaggedHidden: A.status(A.norm({ maker: 'A', model: 'B', role: 'Bracket or mount', claude: ['power.source'] })),
      both: A.partsOf(both).ports, cableNeeds: A.needs(cable), tvNeeds: A.needs(A.norm({ maker: 'X', model: 'T', role: 'Screen' })) }; });
  ok(/has no ports and no power: leave those out/.test(br.pr) && /as limits/.test(br.pr), 'Claude is told a bracket has no ports or power, and to give what it holds as limits');
  ok(br.b.size.w === 500 && !br.b.ports.length && !br.b.power.source && br.b.limits.length === 1 && br.b.claude.includes('size.w') && !br.b.claude.some(k => /^power/.test(k)), 'for a bracket, Claude\'s ports and power are left out, and its size and limits go in');
  ok(!br.cableNeeds.includes('power.source') && br.tvNeeds.includes('power.source'), 'power is optional for a cable or adapter, and still needed for a screen');
  ok(br.st !== 'Needs ports' && br.flaggedHidden !== 'Needs checking' && br.both === 'need', 'a bracket never "needs ports", a hidden yellow flag doesn\'t hold it up, and a bracket that is also a screen still needs ports');
  await p.click('#addbtn'); await p.fill('#amaker', 'Atdec'); await p.fill('#amodel', 'Bracket Test'); await p.selectOption('#arole', 'Bracket or mount'); await p.click('#addform button[type=submit]'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => window.__avel.EDIT.role === 'Bracket or mount' && !document.getElementById('s_ports')), 'the role can be picked when adding a product, so its page opens with the right sections');
  const bp = await p.evaluate(() => ({ ports: !!document.getElementById('s_ports'), power: !!document.getElementById('s_power'), cover: !!document.getElementById('s_coverage'), limits: !!document.getElementById('s_limits'), size: !!document.getElementById('s_size'), note: (document.querySelector('.rolenote') || {}).textContent || '' }));
  ok(!bp.ports && !bp.power && !bp.cover && bp.limits && bp.size && /Ports and Power aren.t shown, because a bracket or mount doesn.t have them/.test(bp.note), 'a bracket\'s page has no Ports, Power or Coverage, and says why (' + bp.note + ')');
  await p.selectOption('[data-p="role"]', 'Cable or adapter'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => !!document.getElementById('s_ports') && !!document.getElementById('s_power') && !document.querySelector('.rolenote')), 'a cable or adapter shows its ports (its ends) and power');
  await p.click('[data-act="delete"]'); await p.waitForTimeout(100); await p.click('#askyes'); await p.waitForTimeout(300);
  await p.click('#rows tr[data-id="cisco-room-bar-pro"]'); await p.waitForTimeout(200);

  // each product is drawn as a schematic block from its ports: inputs left, outputs right, two-way and power under lines
  const sc0 = await p.evaluate(() => { const A = window.__avel, svg = document.querySelector('#schbox svg.schem'), L = A.blockLayout(A.EDIT), E = A.EDIT;
    return { svg: !!svg, pins: svg ? svg.querySelectorAll('.schpin').length : 0, all: A.blockPins(E).length, n: E.ports.reduce((t, x) => t + Math.max(1, x.count || 1), 0),
      hdmi: L.S.io.l.some(q => /HDMI/i.test(q.con)), panel: !!document.getElementById('pnl') || !!document.querySelector('[data-act="markport"]') || !!document.querySelector('.tchip') }; });
  ok(sc0.svg && sc0.pins === sc0.all && sc0.all >= sc0.n && sc0.hdmi && !sc0.panel, 'each product is drawn as a schematic block from its ports, one pin per socket, inputs on the left; there\'s no port panel to place on (' + JSON.stringify(sc0) + ')');
  // a photo the page can't use (iPhone HEIC) is refused with a clear reason
  await p.setInputFiles('input[data-up="manual"]', { name: 'IMG_0001.HEIC', mimeType: 'image/heic', buffer: Buffer.from('not really a picture') }); await p.waitForTimeout(500);
  ok(await p.evaluate(() => document.getElementById('infodlg').open && /HEIC/.test(document.getElementById('infotext').textContent)), 'an iPhone HEIC photo is refused, saying how to fix it');
  await p.click('#infodlg [data-close]');

  // ports: add one and describe it four ways
  await p.click('[data-act="addport"]');
  const pi = await p.evaluate(() => window.__avel.EDIT.ports.length - 1);
  await p.fill('[data-port="' + pi + '"][data-k="label"]', 'USB-C');
  await p.selectOption('[data-port="' + pi + '"][data-k="connector"]', 'USB-C');
  await p.selectOption('[data-port="' + pi + '"][data-k="addsig"]', 'USB video (camera)');
  await p.selectOption('[data-port="' + pi + '"][data-k="addsig"]', 'USB audio');
  await p.selectOption('[data-port="' + pi + '"][data-k="direction"]', 'Out');
  await p.selectOption('[data-port="' + pi + '"][data-k="purpose"]', 'USB to computer');
  const np = await p.evaluate(i => window.__avel.EDIT.ports[i], pi);
  ok(np.connector === 'USB-C' && np.signals.join() === 'USB data,USB video (camera),USB audio' && np.direction === 'Out' && np.purpose === 'USB to computer', 'a port records connector, signals (several), direction and purpose (picking USB-C first filled in USB data and Both, and the direction picked after replaces it)');

  // while Claude works: a bar with the stages and a timer, a marker in the list, and the button can't be pressed twice
  await p.click('#addbtn'); await p.fill('#amaker', 'Test'); await p.fill('#amodel', 'Slow One'); await p.click('#addform button[type=submit]'); await p.waitForTimeout(300);
  await p.setInputFiles('input[data-up="datasheet"]', pdfPath); await p.waitForTimeout(400);
  await p.evaluate(() => { window.__hold = true; }); await p.click('[data-act="claude"]');
  await p.waitForFunction(() => !!document.querySelector('#claudebox .jbar.wait'), null, { timeout: 20000 });
  const w1 = await p.evaluate(() => ({ now: (document.querySelector('#claudebox .steps li.now') || {}).textContent, btn: document.querySelector('[data-act="claude"]').disabled,
    row: /Claude working/.test(document.querySelector('#rows tr[data-id="test-slow-one"]').textContent), note: !document.getElementById('jobnote').hidden && /filling 1 product/.test(document.getElementById('jobnote').textContent),
    past: [...document.querySelectorAll('#claudebox .steps li.past')].map(x => x.textContent) }));
  ok(w1.now === 'Claude thinking' && w1.past.join() === '✓ Reading files', 'while Claude thinks, the bar shows the stage it is at (' + w1.now + ')');
  ok(w1.btn && w1.row && w1.note, 'the list marks the product "Claude working", the top says how many are being filled, and Fill with Claude can\'t be pressed twice');
  await p.waitForTimeout(1200);
  ok(await p.evaluate(() => /0:0[1-9]/.test(document.querySelector('#claudebox .jtime').textContent)), 'a timer counts up while it works');
  // open another product while it works: the answer still goes to the right one, and a note says it's done
  await p.click('#rows tr[data-id="cisco-room-bar-pro"]'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => !document.querySelector('#claudebox .jbar.wait') && !document.querySelector('[data-act="claude"]').disabled), 'another product\'s page doesn\'t show the work going on elsewhere');
  await p.evaluate(() => window.__release()); await p.waitForTimeout(400);
  ok(await p.evaluate(() => /Writing the answer/.test(document.querySelector('#rows tr[data-id="test-slow-one"]').textContent) || /Claude working/.test(document.querySelector('#rows tr[data-id="test-slow-one"]').textContent)), 'it keeps working in the background');
  await p.waitForFunction(() => !!document.querySelector('#toasts .toast'), null, { timeout: 20000 });
  const w2 = await p.evaluate(() => ({ toast: document.querySelector('#toasts .toast').textContent, slow: window.__avel.P['test-slow-one'], open: window.__avel.EDIT.id, barW: window.__avel.EDIT.size.w }));
  ok(/Claude finished Test Slow One/.test(w2.toast) && w2.slow.size.w === 960 && w2.slow.ports.length === 2 && w2.open === 'cisco-room-bar-pro' && w2.barW === 961, 'the answer went to the product it was asked about, not the one open now, and a note says it\'s finished');
  await p.click('#toasts .toast .btn:not(.quiet)'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => window.__avel.EDIT.id === 'test-slow-one' && !!document.querySelector('#claudebox .job.ok') && document.querySelectorAll('#s_ports .prow.cl').length === 2), 'Open on the note goes to it, showing what Claude filled');
  // Stop
  await p.click('[data-act="jobclear"]');
  await p.evaluate(() => { window.__hold = true; }); await p.click('[data-act="claude"]');
  await p.waitForFunction(() => !!document.querySelector('#claudebox .jbar.wait'), null, { timeout: 20000 });
  await p.click('[data-act="stopclaude"]'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => !!document.querySelector('#claudebox .job.bad') && /stopped/.test(document.getElementById('claudebox').textContent) && !document.querySelector('[data-act="claude"]').disabled), 'Stop stops it, and it can be started again');
  await p.evaluate(() => { window.__hold = false; });
  await p.click('[data-act="delete"]'); await p.waitForTimeout(100); await p.click('#askyes'); await p.waitForTimeout(300);
  await p.click('#rows tr[data-id="cisco-room-bar-pro"]'); await p.waitForTimeout(200);

  // no pictures of products: ports are drawn on the panel; a picture of a data sheet is still fine
  ok(await p.evaluate(() => !document.querySelector('input[data-newview], input[data-photo], input[data-drawing], [data-act="drawprompt"], #drawdlg') && !/Port view/.test(document.getElementById('s_files').textContent)), 'Files has no port views, photos or drawings any more');
  const png = await (await browser.newPage()).screenshot({ clip: { x: 0, y: 0, width: 400, height: 200 } });
  await p.setInputFiles('input[data-up="manual"]', { name: 'guide.png', mimeType: 'image/png', buffer: png });
  await p.waitForFunction(() => window.__avel.EDIT.files.manual && window.__avel.EDIT.files.manual.name === 'guide.png', null, { timeout: 15000 }).catch(() => {});
  ok(await p.evaluate(() => { const d = window.__avel.EDIT.files.manual; return d && d.name === 'guide.png' && /^data:image\/png/.test(d.data || ''); }), 'a picture of a guide or data sheet is kept');
  await p.click('[data-act="unfile"][data-k="manual"]'); await p.waitForTimeout(100);
  // the schematic block: where each pin goes, its colour and connector, channels, and tapping a pin
  const bl = await p.evaluate(() => { const A = window.__avel, x = A.norm({ maker: 'Q', model: 'DSP 8', role: 'DSP', ports: [
      { label: 'Mic in CH1-CH4', connector: 'Phoenix (Euroblock)', pins: 12, signals: ['Analogue mic'], direction: 'In', count: 1 },
      { label: 'Mic in CH5-CH8', connector: 'Phoenix (Euroblock)', pins: 12, signals: ['Analogue mic'], direction: 'In', count: 1 },
      { label: 'Line out', connector: 'Phoenix (Euroblock)', pins: 6, signals: ['Analogue audio (line)'], direction: 'Out', count: 2 },
      { label: 'Speaker out', connector: 'Phoenix (Euroblock)', pins: 4, pitch: '5.08 mm', signals: ['Speaker'], direction: 'Out', count: 1 },
      { label: 'HDMI in', connector: 'HDMI', signals: ['Video (HDMI)'], direction: 'In', count: 2 },
      { label: 'LAN', connector: 'RJ45', signals: ['Network', 'Dante'], direction: 'Both', count: 1 },
      { label: 'USB C', connector: 'USB-C', signals: ['USB audio', 'Video (DisplayPort)'], direction: 'Both', count: 1 },
      { label: 'RS232', connector: 'Phoenix (Euroblock)', pins: 3, signals: ['RS-232 control'], direction: 'Both', count: 1 },
      { label: 'GPIO', connector: 'Phoenix (Euroblock)', pins: 10, signals: ['Contact closure / GPIO', 'DC power'], direction: 'In', count: 1 },
      { label: 'Power', connector: 'IEC C14 inlet (standard IEC)', signals: ['Mains power'], direction: 'In', count: 1 },
      { label: 'PoE out', connector: 'RJ45', signals: ['Network', 'PoE power'], direction: 'Out', count: 1 },
      { label: '12 V out', connector: 'DC barrel (5.5 x 2.1 mm)', signals: ['DC power'], direction: 'Out', count: 1 }] }), L = A.blockLayout(x), nm = a => a.map(q => q.name);
    return { L: nm(L.S.io.l), R: nm(L.S.io.r), two: [nm(L.S.two.l), nm(L.S.two.r)], pow: [nm(L.S.pow.l), nm(L.S.pow.r)], fam: L.pins.map(q => q.name + ':' + q.fam + ':' + q.con) }; });
  ok(JSON.stringify(bl.L) === JSON.stringify(['Mic in 1', 'Mic in 2', 'Mic in 3', 'Mic in 4', 'Mic in 5', 'Mic in 6', 'Mic in 7', 'Mic in 8', 'HDMI in 1', 'HDMI in 2', 'GPIO']), 'inputs go on the left, an audio Phoenix block giving a pin per channel named from its range (' + bl.L.join(', ') + ')');
  ok(JSON.stringify(bl.R) === JSON.stringify(['Line out 1', 'Line out 2', 'Line out 3', 'Line out 4', 'Speaker out 1', 'Speaker out 2', 'PoE out']), 'outputs go on the right, counted on across sockets; a speaker block\'s pins go in twos (' + bl.R.join(', ') + ')');
  ok(bl.two[0].length + bl.two[1].length === 3 && bl.two[1].includes('LAN') && JSON.stringify(bl.pow) === JSON.stringify([['Power'], ['12 V out']]), 'two-way ports go under a line, on the shorter side; power last, in on the left and out on the right (' + JSON.stringify([bl.two, bl.pow]) + ')');
  const fams = Object.fromEntries(bl.fam.map(f => [f.split(':')[0], f.split(':').slice(1).join(':')]));
  ok(fams['HDMI in 1'] === 'video:HDMI' && fams['Mic in 1'] === 'audio:Phoenix' && fams.LAN === 'network:RJ45' && fams['USB C'] === 'usb:USB-C' && fams.RS232 === 'control:Phoenix' && fams.GPIO === 'control:Phoenix' && fams.Power === 'power:IEC C14' && fams['PoE out'] === 'network:RJ45' && fams['12 V out'] === 'power:DC',
    'each pin is coloured by what it carries (video, audio, network, USB, control, power), with its connector written beside it (' + JSON.stringify(fams) + ')');
  const tp = await p.evaluate(() => { const A = window.__avel, svg = document.querySelector('#schbox svg.schem'), g = svg.querySelector('.schpin[data-pi="1"]'), t = g.querySelector('title').textContent, keys = [...svg.querySelectorAll('rect[width="10"]')].length;
    return { t, keys, lab: g.getAttribute('aria-label'), vb: svg.getAttribute('viewBox') }; });
  ok(/Network|RJ45/.test(tp.t) && tp.keys >= 2 && /Show its row/.test(tp.lab), 'each pin says what it is (its connector, signals and side), with a key to the colours (' + tp.t + ')');
  await p.click('#schbox .schpin[data-pi="1"]'); await p.waitForTimeout(250);
  ok(await p.evaluate(() => document.querySelectorAll('#s_ports .prow')[1].classList.contains('flash')), 'tapping a pin lights up its row in the ports above');
  await p.fill('[data-port="0"][data-k="label"]', 'HDMI input'); await p.waitForTimeout(400);
  ok(await p.evaluate(() => [...document.querySelectorAll('#schbox .sn')].some(t => /^HDMI input( 1)?$/.test(t.textContent))), 'the block keeps up as the ports are changed');
  await p.fill('[data-port="0"][data-k="label"]', 'HDMI in'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => { const x = window.__avel.norm({ maker: 'a', model: 'b', panels: { Back: { w: 60, h: 16 } }, portViews: { Back: { pic: { asset: 'p1', name: 'b.jpg', type: 'image/jpeg' }, crop: [0, 0, 1, 1], ar: 5 } }, ports: [{ connector: 'HDMI', count: 1, side: 'Back', signals: [], pos: { side: 'Back', on: 'panel', cx: 10, cy: 8 } }] });
    return x.ports[0].pos.cx === 10 && x.panels.Back.w === 60 && x.portViews.Back.pic.asset === 'p1' && window.__avel.productFiles(x).some(([o, k]) => o === x.portViews.Back && k === 'pic'); }), 'marks, panel sizes and port pictures from before are kept as they were (and exported), just not shown');
  // moving a port to another side drops its marks for the old side
  await p.evaluate(() => { window.__avel.EDIT.ports[1].pos = { side: 'Back', on: 'panel', mx: 20, my: 10 }; });
  await p.selectOption('[data-port="1"][data-k="side"]', 'Front'); await p.waitForTimeout(150);
  ok(await p.evaluate(() => !window.__avel.EDIT.ports[1].pos), 'a port moved to another side drops its old mark');
  await p.selectOption('[data-port="1"][data-k="side"]', 'Back'); await p.waitForTimeout(150);
  // the port view: a tab per side with its picture, numbered callouts and a table; the schematic in its own tab
  const tv = await p.evaluate(() => ({ tabs: [...document.querySelectorAll('#schbox [data-view]')].map(b => b.dataset.view), on: document.querySelector('#schbox [data-view].on').dataset.view }));
  ok(tv.tabs.includes('Back') && tv.tabs[tv.tabs.length - 1] === 'schem' && tv.on === 'schem', 'each side with ports has a tab, then the schematic, which shows first when there are no pictures (' + JSON.stringify(tv) + ')');
  await p.click('#schbox [data-view="Back"]'); await p.waitForTimeout(150);
  const nv = await p.evaluate(() => { const A = window.__avel; return { none: !!document.querySelector('#schbox .pvnone'), rows: document.querySelectorAll('#schbox .pvtbl tr').length, side: A.sidePorts(A.EDIT, 'Back').length, add: !!document.querySelector('[data-act="picadd"]'), pr: !!document.querySelector('[data-act="picprompt"]') }; });
  ok(nv.none && nv.rows === nv.side && nv.add && !nv.pr, 'a side with no photo says so, lists its ports, and offers Add a photo (no ChatGPT prompt: people add their own photos) (' + JSON.stringify(nv) + ')');
  const pg = await browser.newPage({ viewport: { width: 600, height: 180 } }); await pg.setContent('<body style="margin:0;background:#fff"><div style="position:absolute;left:60px;top:40px;width:480px;height:96px;background:#16181a"></div><div style="position:absolute;left:100px;top:70px;width:60px;height:20px;background:#2a62c4"></div></body>');
  const pic = await pg.screenshot(); await pg.close();
  await p.setInputFiles('#picfile', { name: 'back.png', mimeType: 'image/png', buffer: pic }); await p.waitForTimeout(500);
  const cr = await p.evaluate(() => { const A = window.__avel; return { open: document.getElementById('cropdlg').open, handles: [...document.querySelectorAll('#cropdlg .croph')].filter(e => !e.hidden).length, ok: !document.getElementById('cropok').disabled, c: A.autoCrop(document.getElementById('cropimg')), q: A.CROP.q }; });
  ok(cr.open && cr.handles === 4 && cr.ok && Math.abs(cr.c[0] - .1) < .01 && Math.abs(cr.c[1] - .222) < .015 && Math.abs(cr.c[2] - .9) < .01 && Math.abs(cr.c[3] - .756) < .015 && JSON.stringify(cr.q) === JSON.stringify([[cr.c[0], cr.c[1]], [cr.c[2], cr.c[1]], [cr.c[2], cr.c[3]], [cr.c[0], cr.c[3]]]), 'Add a photo finds the unit on its plain background and puts a corner circle on each of its corners (' + JSON.stringify(cr) + ')');
  await p.click('#cropok'); await p.waitForTimeout(600);
  const pv = await p.evaluate(() => { const A = window.__avel, v = A.EDIT.portViews.Back, s = document.querySelector('#schbox .pvsvg');
    return { v: v && { ar: v.ar, pic: !!(v.pic && (v.pic.data || v.pic.asset)), crop: v.crop, src: !!(v.src && v.src.pic && v.src.quad && v.src.quad.length === 4) }, view: A.VIEW, img: !!(s && s.querySelector('image.pvimg')), drawn: !!(s && s.querySelector('.pvdraw .pvpanel')), ask: (document.querySelector('#schbox .pvask') || {}).textContent || '', calls: document.querySelectorAll('#schbox .pvcall').length, tags: document.querySelectorAll('#schbox .nm-tag').length }; });
  ok(pv.v && pv.v.pic && pv.v.src && JSON.stringify(pv.v.crop) === '[0,0,1,1]' && Math.abs(pv.v.ar - 5) < .2 && pv.view === 'Back' && pv.drawn && !pv.img && /not marked on the photo yet/.test(pv.ask) && pv.calls === 0 && pv.tags > 0, 'Use this keeps the photo for that side, straightened to the unit\'s corners (and the photo as taken, to crop again); the side is drawn as a plain panel, and it says which sockets aren\'t marked yet (' + JSON.stringify(pv) + ')');
  // Mark them: asks for each socket in turn; one tap each
  await p.click('[data-act="markrest"]'); await p.waitForTimeout(150);
  ok(await p.evaluate(() => /Tap HDMI in 1 on the photo/.test(document.querySelector('#schbox .pvask').textContent) && JSON.stringify(window.__avel.MARKING) === '[0,0]' && !!document.querySelector('#schbox image.pvimg') && !document.querySelector('#schbox .pvdraw')), 'Mark them shows the photo and asks for the first socket by name');
  const hit = async (fx, fy) => { const b = await p.$eval('#schbox .pvhit', r => { const q = r.getBoundingClientRect(); return { x: q.left, y: q.top, w: q.width, h: q.height }; }); await p.mouse.click(b.x + fx * b.w, b.y + fy * b.h); await p.waitForTimeout(150); };
  await hit(.2, .7);
  const m1 = await p.evaluate(() => ({ m: window.__avel.EDIT.ports[0].pos[0], next: window.__avel.MARKING, ask: document.querySelector('#schbox .pvask').textContent }));
  ok(m1.m && m1.m.on === 'pic' && m1.m.side === 'Back' && Math.abs(m1.m.x - .2) < .01 && Math.abs(m1.m.y - .7) < .01 && JSON.stringify(m1.next) === '[0,1]' && /Tap HDMI in 2/.test(m1.ask), 'one tap marks it (as fractions across and down the picture) and asks for the next (' + JSON.stringify(m1) + ')');
  await hit(.35, .7); await p.click('[data-act="markskip"]'); await p.waitForTimeout(100); await p.click('[data-act="markstop"]'); await p.waitForTimeout(100);
  const cl = await p.evaluate(() => { const c = [...document.querySelectorAll('#schbox .pvcall')]; return { n: c.map(g => g.textContent), lines: document.querySelectorAll('#schbox .pvline').length, dots: document.querySelectorAll('#schbox .pvdot').length, below: c.every(g => +g.querySelector('circle').getAttribute('cy') > +document.querySelector('#schbox .pvhit').getAttribute('y') + +document.querySelector('#schbox .pvhit').getAttribute('height')), marking: window.__avel.MARKING }; });
  ok(JSON.stringify(cl.n) === '["1","1"]' && cl.lines === 2 && cl.dots === 2 && cl.below && !cl.marking, 'a port\'s sockets far apart each get its numbered callout, outside the unit (below, for sockets in its bottom half), with a line to each; Skip and Done work (' + JSON.stringify(cl) + ')');
  await p.click('#schbox .pvcall'); await p.waitForTimeout(250);
  ok(await p.evaluate(() => document.querySelectorAll('#s_ports .prow')[0].classList.contains('flash')), 'tapping a callout lights up its row');
  // Move ports: drag a socket to move it (not without Move ports)
  await p.waitForTimeout(600);
  const still = await p.evaluate(() => { const g = document.querySelector('#schbox .pvsock[data-pi="0"][data-pk="1"]'), r = g.getBoundingClientRect(); return { moving: !!document.querySelector('#schbox .pvsvg.moving'), x: r.left + r.width / 2, y: r.top + r.height / 2, at: window.__avel.EDIT.ports[0].pos[1] }; });
  await p.click('[data-act="pvmove"]'); await p.waitForTimeout(150);
  const mv0 = await p.evaluate(() => ({ moving: !!document.querySelector('#schbox .pvsvg.moving'), on: window.__avel.MOVE, btn: document.querySelector('[data-act="pvmove"]').textContent, ask: (document.querySelector('#schbox .pvmove') || {}).textContent || '' }));
  ok(!still.moving && mv0.moving && mv0.on && mv0.btn === 'Done moving' && /Drag a socket/.test(mv0.ask), 'sockets only move in Move ports, which says how (' + JSON.stringify(mv0) + ')');
  await p.$eval('#schbox .pvsock[data-pi="0"][data-pk="1"]', g => g.scrollIntoView({ block: 'center', inline: 'center' })); await p.waitForTimeout(150);
  const s0 = await p.$eval('#schbox .pvsock[data-pi="0"][data-pk="1"] .pvgrab', g => { const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const hb = await p.$eval('#schbox .pvhit', r => { const q = r.getBoundingClientRect(); return { x: q.left, y: q.top, w: q.width, h: q.height }; });
  const to = { x: s0.x - 60, y: hb.y + .3 * hb.h }, want = { x: still.at.x + (to.x - s0.x) / hb.w, y: still.at.y + (to.y - s0.y) / hb.h };
  await p.mouse.move(s0.x, s0.y); await p.mouse.down(); await p.mouse.move(to.x, to.y, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(200);
  const dr = await p.evaluate(() => ({ at: window.__avel.EDIT.ports[0].pos[1], sel: window.__avel.PSEL }));
  ok(Math.abs(dr.at.x - want.x) < .01 && Math.abs(dr.at.y - want.y) < .015 && JSON.stringify(dr.sel) === '[0,1]' && await p.evaluate(() => [...document.querySelectorAll('#schbox .pvcall circle')].some(c => +c.getAttribute('cy') < +document.querySelector('#schbox .pvhit').getAttribute('y'))), 'a socket is dragged where it\'s wanted and stays picked; one moved to the top half gets its callout above (' + JSON.stringify([dr, want]) + ')');
  await p.click('[data-act="pvmove"]'); await p.waitForTimeout(150);
  // the drawing: each marked socket's connector picture at its mark, at its real size
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const dw = await p.evaluate(png => { const A = window.__avel; A.SPRITES.hdmi = { data: png }; A.drawBlock(); const s = document.querySelector('#schbox .pvsvg'), D = A.panelMm(A.EDIT, 'Back', A.EDIT.portViews.Back), vb = s.querySelector('.pvdraw').getAttribute('viewBox').split(' ').map(Number);
    const im = [...s.querySelectorAll('.pvsock image')], m = A.EDIT.ports[0].pos[0], hit = s.querySelector('.pvhit'), hw = +hit.getAttribute('width'), dot = [...s.querySelectorAll('.pvdot')].sort((a, b) => Math.abs(+a.getAttribute('cx') - m.x * hw) - Math.abs(+b.getAttribute('cx') - m.x * hw))[0], cy = +hit.getAttribute('y') + m.y * +hit.getAttribute('height');
    return { socks: s.querySelectorAll('.pvsock').length, imgs: im.length, w: im[0] && +im[0].getAttribute('width'), h: im[0] && +im[0].getAttribute('height'), vb, D, h0: A.EDIT.size.h, edge: +dot.getAttribute('cy') - cy, tf: s.querySelector('.pvsock').getAttribute('transform') }; }, PNG);
  ok(dw.socks === 2 && dw.imgs === 2 && dw.w === 15.2 && dw.h === 6 && dw.vb[2] === dw.D[0] && dw.vb[3] === dw.h0 && Math.abs(dw.D[0] / dw.D[1] - 4.92) < .05 && dw.edge > 3 && /^translate\(/.test(dw.tf), 'the side is drawn in mm (its height times the photo\'s shape), each marked socket\'s connector picture at its mark at its real size, with the leader ending at its edge (' + JSON.stringify(dw) + ')');
  const shown = async v => { await p.click('#schbox [data-pvmode="' + v + '"]'); await p.waitForTimeout(100); return p.evaluate(() => { const s = document.querySelector('#schbox .pvsvg'); return { img: !!s.querySelector('image.pvimg'), drawn: !!s.querySelector('.pvdraw'), cls: s.getAttribute('class'), on: document.querySelector('#schbox [data-pvmode].on').dataset.pvmode }; }); };
  const ph = [await shown('photo'), await shown('both'), await shown('draw')];
  ok(ph[0].img && !ph[0].drawn && ph[0].on === 'photo' && ph[1].img && ph[1].drawn && /\bboth\b/.test(ph[1].cls) && ph[2].drawn && !ph[2].img && ph[2].on === 'draw', 'Drawing, Photo and Overlay (the drawing over the photo) switch what the side shows (' + JSON.stringify(ph) + ')');
  const tn = await p.evaluate(() => { const A = window.__avel; A.EDIT.ports[0].pos[1].r = 1; A.drawBlock(); const g = document.querySelector('#schbox .pvsock[data-pi="0"][data-pk="1"]'); return { tf: g.getAttribute('transform'), t: A.turnOf({ r: 7 }), n: A.turnOf({ r: -1 }) }; });
  await p.click('[data-act="pvmove"]'); await p.waitForTimeout(150);
  await p.$eval('#schbox .pvsock[data-pi="0"][data-pk="1"]', g => g.scrollIntoView({ block: 'center', inline: 'center' })); await p.waitForTimeout(150);
  const t1 = await p.$eval('#schbox .pvsock[data-pi="0"][data-pk="1"] .pvgrab', g => { const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await p.mouse.click(t1.x, t1.y); await p.waitForTimeout(150);
  const before = await p.evaluate(() => Object.assign({}, window.__avel.EDIT.ports[0].pos[1])), bar = await p.evaluate(() => (document.querySelector('#schbox .pvmove') || {}).textContent || '');
  const btns = await p.evaluate(() => [...document.querySelectorAll('#schbox .pvmove button')].map(b => b.textContent));
  await p.click('[data-act="pvturn"]'); await p.waitForTimeout(100); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(100);
  const after = await p.evaluate(() => Object.assign({}, window.__avel.EDIT.ports[0].pos[1])), D = await p.evaluate(() => window.__avel.panelMm(window.__avel.EDIT, 'Back', window.__avel.EDIT.portViews.Back));
  await p.keyboard.press('ArrowUp'); await p.waitForTimeout(100);
  const key = await p.evaluate(() => Object.assign({}, window.__avel.EDIT.ports[0].pos[1]));
  const t2 = await p.$eval('#schbox .pvsock[data-pi="0"][data-pk="1"] .pvgrab', g => { const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await p.mouse.move(t2.x, t2.y); await p.mouse.down(); await p.mouse.move(t2.x + 30, t2.y, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(200);
  const kept = await p.evaluate(() => window.__avel.EDIT.ports[0].pos[1]);
  await p.click('[data-act="pvmove"]'); await p.waitForTimeout(150);
  ok(/rotate\(90\)/.test(tn.tf) && tn.t === 3 && tn.n === 3 && /HDMI in 2/.test(bar) && btns.includes('Rotate') && !btns.some(t => /Turn|←|→|↑|↓|Narrower|Wider/.test(t)) && after.r === 2 && Math.abs(after.x - before.x - .5 / D[0]) < .0002 && Math.abs(before.y - key.y - .5 / D[1]) < .0002 && kept.r === 2 && kept.x > key.x && Math.abs(kept.y - key.y) < .01 && !await p.evaluate(() => window.__avel.MOVE),
    'a mark\'s r turns its socket; in Move ports a tapped socket has a Rotate button (no nudge arrows), the arrow keys nudge it 0.5 mm, and it can be dragged, keeping its turn (' + JSON.stringify([tn, btns, before, after, key, kept]) + ')');
  // a socket's own size, to match the photo: drag the dot on its corner; Usual size goes back
  await p.click('[data-act="pvmove"]'); await p.waitForTimeout(150);
  await p.$eval('#schbox .pvsock[data-pi="0"][data-pk="1"]', g => g.scrollIntoView({ block: 'center', inline: 'center' })); await p.waitForTimeout(150);
  const z1 = await p.$eval('#schbox .pvsock[data-pi="0"][data-pk="1"] .pvgrab', g => { const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const noDot = await p.evaluate(() => !document.querySelector('#schbox .pvsz'));
  await p.mouse.click(z1.x, z1.y); await p.waitForTimeout(120);
  const usual = await p.evaluate(() => { const A = window.__avel; return A.markSize(A.EDIT.ports[0], A.EDIT.ports[0].pos[1]); });
  const dot = await p.evaluate(() => { const A = window.__avel, z = document.querySelector('#schbox .pvsz'), r = z && z.querySelector('.pvszdot').getBoundingClientRect(), hit = document.querySelector('#schbox .pvhit').getBoundingClientRect(), D = A.panelMm(A.EDIT, 'Back', A.EDIT.portViews.Back);
    return z && { x: r.left + r.width / 2, y: r.top + r.height / 2, k: hit.width / D[0], n: document.querySelectorAll('#schbox .pvsz').length, tip: /corner/.test(document.querySelector('#schbox .pvmove').textContent) }; });
  await p.mouse.move(dot.x, dot.y); await p.mouse.down(); await p.mouse.move(dot.x + 30, dot.y + 6, { steps: 5 });
  const live = await p.evaluate(() => /scale\(/.test(document.querySelector('#schbox .pvsock[data-pi="0"][data-pk="1"]').getAttribute('transform')));
  await p.mouse.up(); await p.waitForTimeout(150);
  const sz = await p.evaluate(() => { const A = window.__avel, m = A.EDIT.ports[0].pos[1], g = document.querySelector('#schbox .pvsock[data-pi="0"][data-pk="1"] .pvgrab'); return { s: m.s, r: m.r, grab: +g.getAttribute('width'), reset: !!document.querySelector('[data-act="pvsize0"]') }; });
  const z2 = await p.$eval('#schbox .pvsock[data-pi="0"][data-pk="1"] .pvgrab', g => { const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await p.mouse.move(z2.x, z2.y); await p.mouse.down(); await p.mouse.move(z2.x + 20, z2.y, { steps: 3 }); await p.mouse.up(); await p.waitForTimeout(150);
  const keptS = await p.evaluate(() => window.__avel.EDIT.ports[0].pos[1].s);
  await p.click('[data-act="pvsize0"]'); await p.waitForTimeout(100);
  const sback = await p.evaluate(() => ({ s: window.__avel.EDIT.ports[0].pos[1].s, r: window.__avel.EDIT.ports[0].pos[1].r }));
  await p.click('[data-act="pvmove"]'); await p.waitForTimeout(150);
  const wantW = Math.round((usual[0] + 60 / dot.k) * 10) / 10, wantH = Math.round((usual[1] + 12 / dot.k) * 10) / 10;   /* turned twice, so it shows as drawn */
  ok(noDot && dot && dot.n === 1 && dot.tip && live && sz.r === 2 && Math.abs(sz.s[0] - wantW) < .25 && Math.abs(sz.s[1] - wantH) < .25 && Math.abs(sz.grab - (sz.s[0] + 1.6)) < .01 && sz.reset && JSON.stringify(keptS) === JSON.stringify(sz.s) && sback.s === undefined && sback.r === 2,
    'a picked socket has a dot on its corner: dragging it resizes the socket about its centre to match the photo (its own size, s, in mm), it keeps it when moved, and Usual size goes back (' + JSON.stringify([usual, dot, wantW, wantH, sz, keptS, sback]) + ')');
  // a round socket keeps its shape when resized; a wide figure keeps its sideways scroll when it's redrawn
  const rd = await p.evaluate(() => { const A = window.__avel; A.EDIT.ports.push({ label: 'Mic', connector: '3.5 mm jack', signals: [], direction: 'In', purpose: '', count: 1, side: 'Back', note: '', pos: { side: 'Back', on: 'pic', x: .6, y: .5 } }); A.drawBlock(); return A.EDIT.ports.length - 1; });
  await p.click('[data-act="pvmove"]'); await p.waitForTimeout(150);
  await p.$eval('#schbox .pvsock[data-pi="' + rd + '"]', g => g.scrollIntoView({ block: 'center', inline: 'center' })); await p.waitForTimeout(100);
  const j1 = await p.$eval('#schbox .pvsock[data-pi="' + rd + '"] .pvgrab', g => { const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }); await p.mouse.click(j1.x, j1.y); await p.waitForTimeout(120);
  const jd = await p.$eval('#schbox .pvsz .pvszdot', c => { const r = c.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await p.mouse.move(jd.x, jd.y); await p.mouse.down(); await p.mouse.move(jd.x + 25, jd.y + 3, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(150);
  const js = await p.evaluate(i => window.__avel.EDIT.ports[i].pos.s, rd);
  const sc = await p.evaluate(() => { const A = window.__avel, box = document.querySelector('#schbox'); box.style.width = '360px'; A.drawBlock(); const f = box.querySelector('.pvfig'), wide = f.scrollWidth > f.clientWidth + 50; f.scrollLeft = 150; const at = f.scrollLeft;
    A.drawBlock(); const f2 = box.querySelector('.pvfig'), kept = f2.scrollLeft; box.style.width = ''; A.drawBlock(); return { wide, at, kept }; });
  await p.click('[data-act="pvmove"]'); await p.waitForTimeout(100); await p.evaluate(() => { window.__avel.EDIT.ports.pop(); window.__avel.drawBlock(); });
  ok(js && js[0] === js[1] && js[0] > 6.8 && sc.wide && sc.at > 100 && Math.abs(sc.kept - sc.at) < 3,
    'a round socket keeps its shape when its dot is dragged, and a figure scrolled sideways stays where it was when it\'s redrawn (' + JSON.stringify([js, sc]) + ')');
  // dragging holds up: a redraw asked for mid-drag waits, a release the page didn't hear ends it, past the edge it stops at the edge, and of two overlapping sockets the nearer one is taken
  await p.click('[data-act="pvmove"]'); await p.waitForTimeout(150);
  await p.$eval('#schbox .pvsock[data-pi="0"][data-pk="0"]', g => g.scrollIntoView({ block: 'center', inline: 'center' })); await p.waitForTimeout(100);
  const d0 = await p.$eval('#schbox .pvsock[data-pi="0"][data-pk="0"] .pvgrab', g => { const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const hit0 = await p.$eval('#schbox .pvhit', r => { const q = r.getBoundingClientRect(); return { x: q.left, y: q.top, w: q.width, h: q.height }; });
  const start0 = await p.evaluate(() => Object.assign({}, window.__avel.EDIT.ports[0].pos[0]));
  await p.mouse.move(d0.x, d0.y); await p.mouse.down(); await p.mouse.move(d0.x + 20, d0.y, { steps: 3 });
  const mid1 = await p.evaluate(() => { const A = window.__avel, el = document.querySelector('#schbox .pvsock[data-pi="0"][data-pk="0"]'); A.drawBlock(); return { kept: el.isConnected && el === document.querySelector('#schbox .pvsock[data-pi="0"][data-pk="0"]'), drag: A.DRAG }; });
  await p.mouse.move(d0.x + 40, d0.y, { steps: 3 }); await p.mouse.up(); await p.waitForTimeout(200);
  const end1 = await p.evaluate(() => ({ at: window.__avel.EDIT.ports[0].pos[0].x, drag: window.__avel.DRAG }));
  const g1 = await p.$eval('#schbox .pvsock[data-pi="0"][data-pk="0"] .pvgrab', g => { const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await p.mouse.move(g1.x, g1.y); await p.mouse.down(); await p.mouse.move(g1.x + 10, g1.y, { steps: 2 });
  const lost = await p.evaluate(() => { window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', buttons: 0, clientX: 5, clientY: 5 })); return window.__avel.DRAG; });
  await p.mouse.up(); await p.waitForTimeout(150);
  const g2 = await p.$eval('#schbox .pvsock[data-pi="0"][data-pk="0"] .pvgrab', g => { const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await p.mouse.move(g2.x, g2.y); await p.mouse.down(); await p.mouse.move(g2.x, hit0.y - 80, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(150);
  const top = await p.evaluate(() => window.__avel.EDIT.ports[0].pos[0].y);
  const ov = await p.evaluate(() => { const A = window.__avel, D = A.panelMm(A.EDIT, 'Back', A.EDIT.portViews.Back); A.EDIT.ports[0].pos[0] = { side: 'Back', on: 'pic', x: .4, y: .5 }; A.EDIT.ports[0].pos[1] = { side: 'Back', on: 'pic', x: .4 + 14 / D[0], y: .5 }; A.PICK.length = 0; A.drawBlock(); return D; });
  await p.$eval('#schbox .pvsock[data-pi="0"][data-pk="0"]', g => g.scrollIntoView({ block: 'center', inline: 'center' })); await p.waitForTimeout(100);
  const pt = await p.evaluate(D => { const r = document.querySelector('#schbox .pvhit').getBoundingClientRect(); return { x: r.left + (.4 + 6 / D[0]) * r.width, y: r.top + .5 * r.height }; }, ov);
  await p.mouse.click(pt.x, pt.y); await p.waitForTimeout(120);
  const near = await p.evaluate(() => JSON.stringify(window.__avel.PSEL));
  const noRedraw = await p.evaluate(() => { const el = document.querySelector('#schbox .pvsvg'); window.dispatchEvent(new Event('resize')); return new Promise(r => setTimeout(() => r(el.isConnected), 300)); });
  await p.click('[data-act="pvmove"]'); await p.waitForTimeout(120);
  await p.evaluate(s0 => { const A = window.__avel; A.EDIT.ports[0].pos[0] = s0; delete A.EDIT.ports[0].pos[1].s; A.drawBlock(); }, start0);
  const sj = await p.evaluate(() => { const A = window.__avel; return A.stableJson({ b: 1, a: { d: [1, { y: 2, x: 1 }], c: 2 } }) === A.stableJson({ a: { c: 2, d: [1, { x: 1, y: 2 }] }, b: 1 }); });
  ok(mid1.kept && mid1.drag && !end1.drag && Math.abs(end1.at - start0.x - 40 / hit0.w) < .004 && lost === false && top === 0 && near === '[0,0]' && noRedraw && sj,
    'dragging holds up: a redraw asked for mid-drag waits until it\'s let go, a release the page didn\'t hear ends the drag, dragged past the edge it stops at the edge, of two overlapping sockets the one whose centre is nearer is taken, a height-only resize doesn\'t redraw, and the list\'s own echo of a save compares equal (' + JSON.stringify([mid1, end1, start0.x, lost, top, near, noRedraw, sj]) + ')');
  // a photo cropped to just the port area (a video bar's recess) has its own width: typed in, or worked out from a socket
  const pa0 = await p.evaluate(() => { const A = window.__avel, V = A.EDIT.portViews.Back, nw = Object.assign({}, V); delete nw.w;
    return { D0: A.panelMm(A.EDIT, 'Back', V), warn: A.sizeHint(Object.assign({}, A.EDIT, { size: { w: 999, h: A.EDIT.size.h, d: 1 } }), 'Back', nw), rj: A.sockSize({ connector: 'RJ45', signals: [] }) }; });
  await p.click('#schbox .pvtools [data-act="pvarea"]'); await p.waitForTimeout(100);
  await p.fill('#pvareaw', '120'); await p.keyboard.press('Enter'); await p.waitForTimeout(150);
  const pa1 = await p.evaluate(() => { const A = window.__avel, V = A.EDIT.portViews.Back; return { w: V.w, D: A.panelMm(A.EDIT, 'Back', V), ar: V.ar, bar: (document.querySelector('#schbox .pvarea') || {}).textContent || '', vb: document.querySelector('#schbox .pvdraw').getAttribute('viewBox'),
    hint: A.sizeHint(Object.assign({}, A.EDIT, { size: { w: 999, h: A.EDIT.size.h, d: 1 } }), 'Back', V), more: !!document.querySelector('#schbox .pvtools [data-act="pvarea"]') }; });
  await p.evaluate(() => { const A = window.__avel, m = A.EDIT.ports[0].pos; m[0].s = [7.6, 3]; m[1].s = [10, 4]; A.drawBlock(); });
  await p.click('[data-act="pvmove"]'); await p.waitForTimeout(150);
  await p.$eval('#schbox .pvsock[data-pi="0"][data-pk="0"]', g => g.scrollIntoView({ block: 'center', inline: 'center' })); await p.waitForTimeout(100);
  const pq0 = await p.$eval('#schbox .pvsock[data-pi="0"][data-pk="0"] .pvgrab', g => { const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }); await p.mouse.click(pq0.x, pq0.y); await p.waitForTimeout(120);
  const scb = await p.evaluate(() => (document.querySelector('[data-act="pvscale"]') || {}).textContent || '');
  await p.click('[data-act="pvscale"]'); await p.waitForTimeout(120);
  const pa2 = await p.evaluate(() => { const A = window.__avel, m = A.EDIT.ports[0].pos; return { w: A.EDIT.portViews.Back.w, s0: m[0].s, s1: m[1].s }; });
  await p.click('[data-act="pvmove"]'); await p.waitForTimeout(120); await p.click('#schbox [data-act="pvareaoff"]'); await p.waitForTimeout(120);
  const pa3 = await p.evaluate(() => { const A = window.__avel, V = A.EDIT.portViews.Back; delete A.EDIT.ports[0].pos[1].s; A.drawBlock(); return { w: V.w, D: A.panelMm(A.EDIT, 'Back', V) }; });
  ok(/data-act="pvarea"/.test(pa0.warn) && JSON.stringify(pa0.rj) === '[16,13.2]' && pa1.w === 120 && pa1.D[0] === 120 && Math.abs(pa1.D[1] - 120 / pa1.ar) < .01 && /Port area only: 120 × \d+ mm/.test(pa1.bar) && pa1.vb.split(' ')[2] === '120' && pa1.hint === '' && !pa1.more
    && scb === 'Scale from this' && pa2.w === 240 && pa2.s0 === undefined && JSON.stringify(pa2.s1) === '[20,8]' && pa3.w === undefined && JSON.stringify(pa3.D) === JSON.stringify(pa0.D0),
    'a photo cropped to just the ports gets its own width (typed in, the size warning offers it), Scale from this works it out from a socket fitted to the photo (that socket goes back to its usual size, the others scale with it), and Whole side goes back; an RJ45 is drawn 16 mm wide (' + JSON.stringify([pa0, pa1, scb, pa2, pa3]) + ')');
  ok(await p.evaluate(() => { const A = window.__avel, x = { connector: 'USB-B (USB 3)', signals: [] }; return JSON.stringify(A.markSize(x, { s: [9, 8] })) === '[9,8]' && JSON.stringify(A.markSize(x, {})) === '[10.3,12.4]' && JSON.stringify(A.markSize(x, { s: [0, 3] })) === '[10.3,12.4]'; }),
    'a mark\'s own size is used when it has one; otherwise the connector\'s usual size (a USB-B 3.0 with its shell is 10.3 x 12.4 mm)');
  ok(await p.evaluate(png => { const A = window.__avel; A.SPRITES.usba3 = { data: png }; A.SPRITES.xlr = { data: png };
    const sq = A.sockDrawn({ connector: 'USB-A (USB 3)', signals: [] }), rd = A.sockDrawn({ connector: 'XLR (female)', signals: [] }); delete A.SPRITES.usba3; delete A.SPRITES.xlr;
    return /preserveAspectRatio="none"/.test(sq) && /preserveAspectRatio="xMidYMid meet"/.test(rd) && A.ROUND_SOCK.has('xlr') && !A.ROUND_SOCK.has('usba3'); }, PNG),
    'a rectangular socket\'s picture is stretched to its real size; a round one keeps its shape');
  // Pick several: tap to pick, then Same height, Space evenly, Same column; a picked group moves together
  const lu0 = await p.evaluate(() => { const A = window.__avel; A.EDIT.ports.push({ label: 'Spare USB', connector: 'USB-A (USB 3)', signals: [], direction: 'Both', purpose: '', count: 3, side: 'Back', note: '', pos: [{ side: 'Back', on: 'pic', x: .3, y: .45 }, { side: 'Back', on: 'pic', x: .47, y: .58 }, { side: 'Back', on: 'pic', x: .8, y: .5 }] }); A.drawBlock(); return A.EDIT.ports.length - 1; });
  await p.click('[data-act="pvmove"]'); await p.waitForTimeout(150); await p.click('[data-act="pvseveral"]'); await p.waitForTimeout(100);
  const tapSock = async k => { await p.$eval('#schbox .pvsock[data-pi="' + lu0 + '"][data-pk="' + k + '"]', g => g.scrollIntoView({ block: 'center', inline: 'center' })); await p.waitForTimeout(80);
    const c = await p.$eval('#schbox .pvsock[data-pi="' + lu0 + '"][data-pk="' + k + '"] .pvgrab', g => { const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }); await p.mouse.click(c.x, c.y); await p.waitForTimeout(100); };
  await tapSock(0); await tapSock(1); await tapSock(2); await tapSock(1); await tapSock(1);
  const pk3 = await p.evaluate(() => ({ pick: window.__avel.PICK, sel: document.querySelectorAll('#schbox .pvsock.sel').length, bar: document.querySelector('#schbox .pvmove').textContent, btns: [...document.querySelectorAll('[data-act="pvline"]')].map(b => b.dataset.how) }));
  await p.click('[data-act="pvline"][data-how="row"]'); await p.waitForTimeout(100);
  const rowY = await p.evaluate(i => window.__avel.EDIT.ports[i].pos.map(m => m.y), lu0);
  await p.click('[data-act="pvline"][data-how="space"]'); await p.waitForTimeout(100);
  const gaps = await p.evaluate(i => { const A = window.__avel, D = A.panelMm(A.EDIT, 'Back', A.EDIT.portViews.Back), w = A.sockSize(A.EDIT.ports[i])[0], xs = A.EDIT.ports[i].pos.map(m => m.x * D[0]).sort((a, b) => a - b); return [xs[1] - xs[0] - w, xs[2] - xs[1] - w, xs[0], xs[2]]; }, lu0);
  await p.keyboard.press('ArrowUp'); await p.waitForTimeout(100);
  const nudged = await p.evaluate(i => window.__avel.EDIT.ports[i].pos.map(m => m.y), lu0);
  const g0 = await p.$eval('#schbox .pvsock[data-pi="' + lu0 + '"][data-pk="0"] .pvgrab', g => { const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const before2 = await p.evaluate(i => window.__avel.EDIT.ports[i].pos.map(m => [m.x, m.y]), lu0);
  await p.mouse.move(g0.x, g0.y); await p.mouse.down(); await p.mouse.move(g0.x + 40, g0.y + 10, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(150);
  const after2 = await p.evaluate(i => window.__avel.EDIT.ports[i].pos.map(m => [m.x, m.y]), lu0);
  await p.click('[data-act="pvline"][data-how="col"]'); await p.waitForTimeout(100);
  const colX = await p.evaluate(i => window.__avel.EDIT.ports[i].pos.map(m => m.x), lu0);
  await p.evaluate(i => { window.__avel.EDIT.ports[i].pos[0].s = [14, 7]; window.__avel.drawBlock(); }, lu0);
  const sameBtn = await p.evaluate(() => !!document.querySelector('[data-act="pvsame"]'));
  await p.click('[data-act="pvsame"]'); await p.waitForTimeout(80); await p.click('[data-act="pvturn"]'); await p.waitForTimeout(80);
  const same = await p.evaluate(i => window.__avel.EDIT.ports[i].pos.map(m => [m.s, m.r || 0]), lu0);
  await p.click('[data-act="pvclear"]'); await p.waitForTimeout(80);
  const cleared = await p.evaluate(() => window.__avel.PICK.length);
  await p.click('[data-act="pvmove"]'); await p.waitForTimeout(100); await p.evaluate(() => { window.__avel.EDIT.ports.pop(); window.__avel.drawBlock(); });
  const dxs = after2.map((v, j) => v[0] - before2[j][0]), dys = after2.map((v, j) => v[1] - before2[j][1]);
  ok(pk3.pick.length === 3 && pk3.sel === 3 && /3 sockets/.test(pk3.bar) && pk3.btns.join() === 'row,col,space' && rowY.every(y => Math.abs(y - rowY[0]) < 1e-4) && Math.abs(gaps[0] - gaps[1]) < .05 && Math.abs(gaps[2] - .3 * gaps[3] / .8) < .5
    && nudged.every((y, j) => Math.abs(rowY[j] - y - .5 / 140 * 0) < 1 && y < rowY[j]) && dxs.every(d => Math.abs(d - dxs[0]) < 2e-4 && d > 0) && dys.every(d => Math.abs(d - dys[0]) < 2e-4) && colX.every(x => Math.abs(x - colX[0]) < 1e-4) && cleared === 0
    && sameBtn && same.every(q => JSON.stringify(q[0]) === '[14,7]' && q[1] === 1),
    'Pick several: taps pick and unpick sockets; Same height levels them, Space evenly makes the gaps between them equal (the outer two stay), the arrow keys and drags move them all together, Same column stacks them, Same size gives them the first one\'s size, Rotate turns every one (even of the same port), Clear unpicks (' + JSON.stringify([pk3, rowY, gaps, dxs, dys, colX, same]) + ')');
  // callouts: a stack of one port's sockets gets one line; two close side by side share a callout; far apart, one each
  const st = await p.evaluate(png => { const A = window.__avel, P = (c, pos) => ({ connector: c, count: pos.length, side: 'Back', signals: [], pos: pos.map(([x, y]) => ({ side: 'Back', on: 'pic', x, y })) });
    const fig = ports => { const d = document.createElement('div'); d.innerHTML = A.viewFig(A.norm({ maker: 'a', model: 'b', size: { w: 200, h: 40 }, ports }), 'Back', { ar: 5, crop: [0, 0, 1, 1], pic: { data: png } }, 1000); return { calls: d.querySelectorAll('.pvcall').length, lines: d.querySelectorAll('.pvline').length }; };
    return [fig([P('USB-A (USB 3)', [[.5, .4], [.5, .62]])]), fig([P('RJ45', [[.5, .5], [.58, .5]])]), fig([P('RJ45', [[.2, .5], [.8, .5]])])]; }, PNG);
  ok(JSON.stringify(st) === '[{"calls":1,"lines":1},{"calls":1,"lines":2},{"calls":2,"lines":2}]', 'a stack of one port\'s sockets gets one callout and one line; two close side by side (a few mm apart) share a callout; far apart, a callout each (' + JSON.stringify(st) + ')');
  const hbk = await p.evaluate(png => { const A = window.__avel; A.SPRITES['hd-green'] = { data: png, cuts: [.38, .63], iw: 100, ih: 50 };
    const one = A.sockDrawn({ connector: 'Phoenix (Euroblock)', pins: 6, blockColour: 'Green', pitch: '3.5 mm', signals: [] }), two = A.sockDrawn({ connector: 'Phoenix (Euroblock)', pins: 6, blockRows: 2, blockColour: 'Green', pitch: '3.5 mm', signals: [] }), bare = A.sockDrawn({ connector: 'RJ45', signals: [] });
    const vb = [...one.matchAll(/viewBox="([\d.]+) 0 ([\d.]+) /g)].map(m => [+m[1], +m[2]]), ov = vb.slice(0, -1).every((v, i) => v[0] + v[1] > vb[i + 1][0] + .5) && Math.abs(vb[5][0] + vb[5][1] - 100) < .01;
    delete A.SPRITES['hd-green']; delete A.SPRITES.hdmi; return { one: (one.match(/<svg /g) || []).length, two: (two.match(/<svg /g) || []).length, bare: !/<image/.test(bare) && /<rect/.test(bare), ov }; }, PNG);
  ok(hbk.one === 6 && hbk.two === 6 && hbk.bare && hbk.ov, 'a terminal block is joined up from its colour\'s header picture, a row at a time, each piece running under the next so no seam shows, and a socket with no picture gets the page\'s own drawing (' + JSON.stringify(hbk) + ')');
  const grp = await p.evaluate(png => { const A = window.__avel; A.SPRITES['hd-blue'] = { data: png, cuts: [.38, .63], iw: 100, ih: 50, open: [.3, .7] };
    const blk = (pins, more) => Object.assign({ connector: 'Phoenix (Euroblock)', pins, blockColour: 'Blue', pitch: '3.5 mm', signals: [] }, more), n = h => (h.match(/class="tbgap"/g) || []).length;
    const flex = blk(12, { signals: ['Analogue mic'], pinNames: ['+', '-', '⏚', '+', '-', '⏚', '+', '-', '⏚', '+', '-', '⏚'] }), gpio = blk(10, { signals: ['Contact closure / GPIO'], pinNames: ['+', '1', '2', '3', '4', '5', '6', '7', '8', '⏚'] });
    const rs1 = blk(6, { signals: ['RS-232 control'], pinNames: ['TX', 'RX', '⏚', 'TX', 'RX', '⏚'] }), rs2 = Object.assign({}, rs1, { blockRows: 2 }), spk = blk(4, { signals: ['Speaker level audio'], pinNames: ['+', '-', '+', '-'] });
    const h = A.sockSize(flex)[1], ys = [...A.sockDrawn(flex).matchAll(/class="tbgap" x1="[-\d.]+" y1="([-\d.]+)" x2="[-\d.]+" y2="([-\d.]+)"/g)].map(m => [(+m[1] + h / 2) / h, (+m[2] + h / 2) / h]);
    const out = { g: [flex, gpio, rs1, rs2, spk].map(A.blockGroup), lines: [flex, gpio, rs1, rs2, spk].map(x => n(A.sockDrawn(x))), inside: ys.length === 3 && ys.every(y => y[0] > .3 && y[1] < .7 && y[1] - y[0] > .25) }; delete A.SPRITES['hd-blue']; return out; }, PNG);
  ok(JSON.stringify(grp) === '{"g":[3,0,3,3,2],"lines":[3,0,1,0,1],"inside":true}', 'a block in groups of pins (a channel\'s + - ⏚, a speaker\'s + -, a repeated TX RX ⏚) gets a line between groups inside its opening only, but not between rows (' + JSON.stringify(grp) + ')');
  const pm = await p.evaluate(() => { const A = window.__avel, V = { ar: 5 }; return [A.panelMm({ size: { w: 100, h: 20 } }, 'Back', V), A.panelMm({ size: { w: 100 } }, 'Back', V), A.panelMm({ size: { d: 50, h: 10 } }, 'Left', V), A.panelMm({ size: { w: 80, d: 40 } }, 'Top', V), A.panelMm({ size: {} }, 'Back', V)]; });
  ok(JSON.stringify(pm) === '[[100,20],[100,20],[50,10],[200,40],null]', 'a side\'s size comes from its height and the photo\'s shape, or its width, or nothing (' + JSON.stringify(pm) + ')');
  // a photo and a size that don't agree (height and depth swapped): the page says so, and swaps them
  const keepSize = await p.evaluate(() => { const A = window.__avel, V = A.EDIT.portViews.Back, k = JSON.stringify(A.EDIT.size); A.EDIT.size = { w: Math.round(V.ar * 30), h: 142, d: 30, kg: null }; A.drawBlock(); return k; });
  const hw = await p.evaluate(() => ({ t: (document.querySelector('#schbox .pvwarn') || {}).textContent || '', btn: !!document.querySelector('#schbox [data-act="swaphd"]') }));
  await p.click('#schbox [data-act="swaphd"]'); await p.waitForTimeout(150);
  const hs = await p.evaluate(() => ({ size: window.__avel.EDIT.size, warn: !!document.querySelector('#schbox .pvwarn'), field: (document.querySelector('[data-k="size.h"], [data-p="size.h"], #f_size_h') || {}).value }));
  const odd = await p.evaluate(() => window.__avel.sizeHint({ size: { w: 158, h: 64, d: 64 } }, 'Back', { ar: 6.84 }));
  await p.evaluate(k => { window.__avel.EDIT.size = JSON.parse(k); window.__avel.drawBlock(); }, keepSize);
  ok(/don't agree/.test(hw.t) && /height and depth look swapped/.test(hw.t) && hw.btn && hs.size.h === 30 && hs.size.d === 142 && !hs.warn && /Check its height and width/.test(odd) && !/swaphd/.test(odd),
    'when the photo and the size don\'t agree the port view says so, offers to swap a swapped height and depth, and the swap fixes it (' + JSON.stringify([hw, hs]) + ')');
  // crop again: the photo as taken, with its corners where they were; drag inside to move them all, drag a circle (with the magnifier) to move one
  const q0 = await p.evaluate(() => window.__avel.EDIT.portViews.Back.src.quad);
  await p.click('[data-act="piccrop"]'); await p.waitForTimeout(500);
  const reopen = await p.evaluate(() => JSON.stringify(window.__avel.CROP.q));
  const cb = await p.$eval('#cropimg', i => { const r = i.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }), at = (x, y) => [cb.x + x * cb.w, cb.y + y * cb.h];
  const mid = at((q0[0][0] + q0[2][0]) / 2, (q0[0][1] + q0[2][1]) / 2);
  await p.mouse.move(mid[0], mid[1]); await p.mouse.down(); await p.mouse.move(mid[0] + .05 * cb.w, mid[1], { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(60);
  const moved = await p.evaluate(() => window.__avel.CROP.q);
  const drag = async (c, x, y) => { const h = await p.$eval('#cropdlg .croph[data-c="' + c + '"]', e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }), to = at(x, y);
    await p.mouse.move(h.x, h.y); await p.mouse.down(); await p.mouse.move(to[0], to[1], { steps: 6 }); const lp = await p.evaluate(() => !document.getElementById('croploupe').hidden); await p.mouse.up(); await p.waitForTimeout(60); return lp; };
  const lp = await drag(2, .85, .8); await drag(0, .2, .25);
  const loupeGone = await p.evaluate(() => document.getElementById('croploupe').hidden);
  await p.click('#cropok'); await p.waitForTimeout(600);
  const rq = await p.evaluate(() => { const v = window.__avel.EDIT.portViews.Back; return { q: v.src.quad, crop: v.crop, ar: v.ar }; });
  ok(reopen === JSON.stringify(q0) && moved.every((v, i) => Math.abs(v[0] - q0[i][0] - .05) < .006 && Math.abs(v[1] - q0[i][1]) < .006) && lp && loupeGone && Math.abs(rq.q[0][0] - .2) < .01 && Math.abs(rq.q[0][1] - .25) < .01 && Math.abs(rq.q[2][0] - .85) < .01 && Math.abs(rq.q[2][1] - .8) < .01 && JSON.stringify(rq.crop) === '[0,0,1,1]',
    'Crop reopens the photo as taken with its corners; dragging inside moves them all, dragging a circle moves one with a magnifier showing, and the new corners are kept (' + JSON.stringify([q0, moved, rq]) + ')');
  // straightening: the photo between four corners comes out as a level rectangle
  const wq = await p.evaluate(() => { const A = window.__avel, c = document.createElement('canvas'); c.width = 400; c.height = 300; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 400, 300);
    g.translate(200, 150); g.rotate(10 * Math.PI / 180); g.fillStyle = '#0000ff'; g.fillRect(-120, -40, 240, 80); g.fillStyle = '#ff0000'; g.fillRect(-120 + 48, -40 + 16, 36, 32);
    const co = Math.cos(10 * Math.PI / 180), si = Math.sin(10 * Math.PI / 180), P = (x, y) => [(200 + x * co - y * si) / 400, (150 + x * si + y * co) / 300];
    const out = A.warpQuad(c, [P(-120, -40), P(120, -40), P(120, 40), P(-120, 40)], 2400), og = out.getContext('2d'), px = (u, v) => [...og.getImageData(Math.floor(u * out.width), Math.floor(v * out.height), 1, 1).data.slice(0, 3)];
    return { w: out.width, h: out.height, red: px(.27, .4), blue: px(.7, .7) }; });
  ok(Math.abs(wq.w / wq.h - 3) < .05 && wq.red[0] > 200 && wq.red[2] < 60 && wq.blue[2] > 200 && wq.blue[0] < 60, 'a tilted unit between four corners comes out as a level rectangle, the right way round (' + JSON.stringify(wq) + ')');
  // two boxes: the whole unit, then the port area inside it, whose size is worked out from the unit's width
  const fwd = await p.evaluate(() => { const A = window.__avel, Q = [[.1, .2], [.9, .2], [.9, .6], [.1, .6]], [a, b, c, d, e, f, g, h] = A.sqMap(Q), z = g * .5 + h * .5 + 1; return [(a * .5 + b * .5 + c) / z, (d * .5 + e * .5 + f) / z]; });
  const oldSize = await p.evaluate(() => { const o = JSON.parse(JSON.stringify(window.__avel.EDIT.size)); window.__avel.EDIT.size = { w: 900, h: 80, d: 120 }; return o; });
  await p.click('[data-act="piccrop"]'); await p.waitForTimeout(500);
  await p.click('#croparea'); await p.waitForTimeout(100);
  const tb0 = await p.evaluate(() => { const A = window.__avel; return { edit: A.CROP.edit, a: A.CROP.a && A.CROP.a.length, q: JSON.stringify(A.CROP.q), title: document.getElementById('croptitle').textContent, hint: document.getElementById('crophint').textContent, orange: document.querySelectorAll('#cropdlg .croph.area:not([hidden])').length, btn: document.getElementById('croparea').textContent, whole: !document.getElementById('cropnoarea').hidden }; });
  const ah = await p.$eval('#cropdlg .croph[data-c="0"]', e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const a00 = await p.evaluate(() => window.__avel.CROP.a[0].slice());
  await p.mouse.move(ah.x, ah.y); await p.mouse.down(); await p.mouse.move(ah.x - 15, ah.y - 10, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(60);
  const tb1 = await p.evaluate(a0 => { const A = window.__avel; return { aMoved: A.CROP.a[0][0] < a0[0], q: JSON.stringify(A.CROP.q) }; }, a00);
  /* a bar: its ends are rounded, so the green box's bottom corners sit in from its top ones; that's not the photo's angle */
  const barWant = await p.evaluate(() => { const A = window.__avel, im = document.getElementById('cropimg'), iw = im.naturalWidth, ih = im.naturalHeight; A.CROP.q = [[.1, .4], [.9, .4], [.85, .6], [.15, .6]]; A.CROP.a = [[.4, .45], [.6, .45], [.6, .55], [.4, .55]];
    const k = 900 / (.8 * iw); return { w: .2 * iw * k, h: .1 * ih * k, px: (.2 * iw) / (.1 * ih) }; });
  await p.click('#cropok'); await p.waitForTimeout(600);
  const tb2 = await p.evaluate(() => { const A = window.__avel, V = A.EDIT.portViews.Back; return { w: V.w, ar: V.ar, area: !!(V.src && V.src.area), D: A.panelMm(A.EDIT, 'Back', V), bar: (document.querySelector('#schbox .pvarea') || {}).textContent || '', boxes: !!document.querySelector('#schbox .pvarea [data-act="piccrop"]'), warn: !!document.querySelector('#schbox .pvwarn') }; });
  await p.click('#schbox .pvarea [data-act="piccrop"]'); await p.waitForTimeout(500);
  const tb3 = await p.evaluate(() => ({ edit: window.__avel.CROP.edit, a: !!window.__avel.CROP.a }));
  await p.click('#cropnoarea'); await p.waitForTimeout(60);
  const tb4 = await p.evaluate(() => ({ a: window.__avel.CROP.a, btn: document.getElementById('croparea').textContent, orange: document.querySelectorAll('#cropdlg .croph.area').length }));
  await p.click('#cropdlg [data-close]'); await p.waitForTimeout(150); await p.evaluate(o => { window.__avel.EDIT.size = o; }, oldSize);
  ok(Math.abs(fwd[0] - .5) < 1e-6 && Math.abs(fwd[1] - .4) < 1e-6 && tb0.edit === 'area' && tb0.a === 4 && tb0.title === 'Crop to the port area' && /width \(900 mm\)/.test(tb0.hint) && tb0.orange === 4 && /unit's corners/.test(tb0.btn) && tb0.whole
    && tb1.aMoved && tb1.q === tb0.q && Math.abs(tb2.w - barWant.w) < .1 && Math.abs(tb2.ar - barWant.px) < .02 && tb2.area && tb2.D[0] === tb2.w && new RegExp('Port area only: ' + Math.round(barWant.w) + ' × ' + Math.round(barWant.h) + ' mm, from the unit\'s width').test(tb2.bar) && tb2.boxes && !tb2.warn
    && tb3.edit === 'area' && tb3.a && tb4.a === null && tb4.btn === 'Ports in a smaller area' && tb4.orange === 0,
    'Crop has a second box for the port area: its corners move on their own, and Use this keeps just the port area, its width worked out from the unit\'s width over the green box\'s longer side (a bar\'s rounded ends don\'t skew it) and its shape kept as photographed; Crop again opens on it, and Whole side takes it away (' + JSON.stringify([fwd, barWant, tb0, tb1, tb2, tb3, tb4]) + ')');
  // a tall, narrow photo (the end of a bar) fits the screen instead of running several screens down
  const tallv = await p.evaluate(() => { const A = window.__avel, V = A.EDIT.portViews.Back, keep = V.ar; V.ar = .25; A.drawBlock();
    const sv = document.querySelector('#schbox .pvsvg'), r = sv.getBoundingClientRect(), f = sv.parentNode.getBoundingClientRect(), out = { h: Math.round(r.height), w: Math.round(r.width), vh: innerHeight, centred: Math.abs((r.left + r.right) / 2 - (f.left + f.right) / 2) < 2 };
    V.ar = keep; A.drawBlock(); return out; });
  ok(tallv.h <= tallv.vh * .5 + 93 && tallv.w < 300 && tallv.centred, 'a tall, narrow photo (the end of a bar) is drawn no taller than about half the screen, centred, so all its ports show without scrolling (' + JSON.stringify(tallv) + ')');
  // another photo of a side: ports on the walls of a bay (a video bar's back) get a photo each, still on the back
  await p.click('#schbox .pvtools [data-act="picmore"]'); await p.waitForTimeout(100);
  await p.setInputFiles('#picfile', { name: 'wall.png', mimeType: 'image/png', buffer: pic }); await p.waitForTimeout(500);
  const ov0 = await p.evaluate(() => ({ area: document.getElementById('croparea').hidden, title: document.getElementById('croptitle').textContent }));
  await p.click('#cropok'); await p.waitForTimeout(600);
  const ov1 = await p.evaluate(() => { const A = window.__avel, V = A.EDIT.portViews['Back 2']; return { view: A.VIEW, pic: !!(V && V.pic), tabs: [...document.querySelectorAll('#schbox [data-view]')].map(b => b.dataset.view + '=' + b.textContent),
    focus: (document.activeElement || {}).id, warn: (document.querySelector('#schbox .pvwarn') || {}).textContent || '', back: !!A.EDIT.portViews.Back.pic }; });
  await p.fill('#pvname', 'bay, left wall'); await p.keyboard.press('Enter'); await p.waitForTimeout(150);
  await p.click('#schbox .pvwarn [data-act="pvarea"]'); await p.waitForTimeout(100); await p.fill('#pvareaw', '60'); await p.keyboard.press('Enter'); await p.waitForTimeout(150);
  const ov2 = await p.evaluate(() => { const A = window.__avel, V = A.EDIT.portViews['Back 2']; return { name: V.name, w: V.w, D: A.panelMm(A.EDIT, 'Back 2', V), tab: document.querySelector('#schbox [data-view="Back 2"]').textContent,
    bar: (document.querySelector('#schbox .pvarea') || {}).textContent || '', whole: !!document.querySelector('#schbox [data-act="pvareaoff"]'), warn: !!document.querySelector('#schbox .pvwarn') }; });
  await p.click('#schbox [data-view="Back"]'); await p.waitForTimeout(150); await p.click('[data-act="pvmove"]'); await p.waitForTimeout(150);
  await p.$eval('#schbox .pvsock[data-pi="0"][data-pk="0"]', g => g.scrollIntoView({ block: 'center', inline: 'center' })); await p.waitForTimeout(100);
  const mq0 = await p.$eval('#schbox .pvsock[data-pi="0"][data-pk="0"] .pvgrab', g => { const r = g.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }); await p.mouse.click(mq0.x, mq0.y); await p.waitForTimeout(120);
  const toBtn = await p.evaluate(() => [...document.querySelectorAll('[data-act="pvto"]')].map(b => b.dataset.to + '=' + b.textContent));
  await p.click('[data-act="pvto"][data-to="Back 2"]'); await p.waitForTimeout(150);
  const ov3 = await p.evaluate(() => { const A = window.__avel, m = A.EDIT.ports[0].pos[0]; return { view: A.VIEW, m: { side: m.side, view: m.view }, here: !!document.querySelector('#schbox .pvsock[data-pi="0"][data-pk="0"]'),
    onBack: A.picMark(m, 'Back'), left: A.unmarked(A.EDIT, 'Back').some(q => q[0] === 0 && q[1] === 0), back: [...document.querySelectorAll('[data-act="pvto"]')].map(b => b.dataset.to) }; });
  await p.click('[data-act="pvto"][data-to="Back"]'); await p.waitForTimeout(150); await p.click('[data-act="pvmove"]'); await p.waitForTimeout(120);
  const ov4 = await p.evaluate(() => { const A = window.__avel, m = A.EDIT.ports[0].pos[0]; return { view: A.VIEW, hasView: 'view' in m, onBack: A.picMark(m, 'Back') }; });
  const mtag = await p.evaluate(() => { const A = window.__avel, x = A.EDIT.ports[0], keep = JSON.stringify(x.pos); x.pos = x.pos.map(m => m && Object.assign({}, m, { view: 'Back 2' }));
    A.drawBlock(); const tag = (document.querySelector('#schbox .pvtbl tr[data-pi="0"] .nm-tag.else') || {}).textContent || ''; x.pos = JSON.parse(keep); A.drawBlock(); return tag; });
  const keep1 = await p.evaluate(() => { const A = window.__avel, x = A.EDIT.ports[0], k = JSON.stringify(x.pos[1]); x.pos[1] = Object.assign({}, x.pos[1], { view: 'Back 2' }); document.querySelector('#schbox [data-view="Back 2"]').click(); return k; });
  await p.waitForTimeout(100); await p.click('#schbox [data-act="picdel"]'); await p.waitForTimeout(100); await p.click('#askyes'); await p.waitForTimeout(200);
  const ov5 = await p.evaluate(k => { const A = window.__avel, x = A.EDIT.ports[0], r = { gone: !A.EDIT.portViews['Back 2'], cleared: x.pos[1] === null, view: A.VIEW, tab: !!document.querySelector('#schbox [data-view="Back 2"]') }; x.pos[1] = JSON.parse(k); A.drawBlock(); return r; }, keep1);
  const nk = await p.evaluate(() => { const A = window.__avel, pic = { asset: 'p1', name: 'b.jpg', type: 'image/jpeg' }, x = A.norm({ maker: 'a', model: 'b', portViews: { 'Back 2': { pic }, 'Back 1': { pic }, 'Nope 2': { pic }, Back: { pic } } });
    return Object.keys(x.portViews).sort().join(',') + '|' + A.sideOf('Back 2') + '|' + A.isMore('Back') + A.isMore('Back 2'); });
  ok(ov0.area && ov0.title === 'Crop to the ports' && ov1.view === 'Back 2' && ov1.pic && ov1.back && ov1.tabs.includes('Back=Back') && ov1.tabs.includes('Back 2=Back (photo 2)') && ov1.focus === 'pvname' && /width isn't set/.test(ov1.warn)
    && ov2.name === 'bay, left wall' && ov2.w === 60 && ov2.D[0] === 60 && ov2.tab === 'Back (bay, left wall)' && /This photo: 60 × \d+ mm/.test(ov2.bar) && !ov2.whole && !ov2.warn
    && JSON.stringify(toBtn) === '["Back 2=bay, left wall"]' && ov3.view === 'Back 2' && ov3.m.side === 'Back' && ov3.m.view === 'Back 2' && ov3.here && !ov3.onBack && !ov3.left && JSON.stringify(ov3.back) === '["Back"]'
    && mtag === 'on bay, left wall' && ov4.view === 'Back' && !ov4.hasView && ov4.onBack && ov5.gone && ov5.cleared && ov5.view === 'Back' && !ov5.tab && nk === 'Back,Back 2|Back|falsetrue',
    'Another photo of a side: its own crop (no port-area box), named, its own width, its own tab; a socket can be moved to it and back (still on the back, marked, numbered the same), the table says which photo a port is on, and removing it clears the marks on it (' + JSON.stringify([ov0, ov1, ov2, toBtn, ov3, mtag, ov4, ov5, nk]) + ')');
  await p.click('[data-act="picdel"]'); await p.waitForTimeout(100); await p.click('#askyes'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => !window.__avel.EDIT.portViews.Back &&!!document.querySelector('#schbox .pvnone') && window.__avel.EDIT.ports[0].pos[0].on === 'pic'), 'Remove picture takes the picture away; the marks are kept for a new picture of that side');
  await p.click('#schbox [data-view="schem"]'); await p.waitForTimeout(150);

  // colour options, each with its own part number
  await p.click('[data-act="addcolour"]'); await p.waitForTimeout(100); await p.fill('[data-col="0"][data-k="name"]', 'Carbon'); await p.fill('[data-col="0"][data-k="part"]', 'CS-BARPRO-K9');
  await p.click('[data-act="addcolour"]'); await p.waitForTimeout(100); await p.fill('[data-col="1"][data-k="name"]', 'First Light'); await p.click('#s_identity h3'); await p.waitForTimeout(150);
  const co = await p.evaluate(() => window.__avel.EDIT.colours);
  ok(co.length === 2 && co[0].name === 'Carbon' && co[0].part === 'CS-BARPRO-K9' && co[1].name === 'First Light', 'colour options are added on the product page, each with its part number');
  const mc = await p.evaluate(() => { const A = window.__avel, x = A.norm({ maker: 'Cisco', model: 'Desk', colours: [{ name: 'Carbon', part: '' }] }); A.merge(x, { fromSources: { colours: [{ name: 'carbon', part: 'A' }, { name: 'First Light', part: 'B' }] } }); return x; });
  ok(mc.colours.length === 2 && mc.colours[1].name === 'First Light' && mc.colours[1].part === 'B' && mc.claude.includes('colours'), 'Claude adds colour options it finds, without doubling one already there');
  await p.click('[data-act="delcolour"][data-i="1"]'); await p.waitForTimeout(100); await p.click('[data-act="delcolour"][data-i="0"]'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => window.__avel.EDIT.colours.length === 0 && !document.getElementById('askdlg').open), 'a colour can be removed');
  // pictures from before are dropped when a product is read
  const mg = await p.evaluate(() => window.__avel.norm({ maker: 'A', model: 'B', files: { views: [{ side: 'Back', asset: 'v' }], photos: [{ side: 'Front', data: 'data:image/png;base64,AA' }], drawings: [{ side: 'Back', data: 'data:image/png;base64,BB' }], datasheet: { name: 'd.pdf', asset: 'd' } } }).files);
  ok(!mg.views && !mg.photos && !mg.drawings && mg.datasheet.asset === 'd' && Array.isArray(mg.cad), 'port views, photos and drawings from before are dropped; the data sheet stays');

  // the drawings and symbols, and old marks on pictures
  const kinds = await p.evaluate(() => { const A = window.__avel, k = c => A.sockKind({ connector: c }); return [k('HDMI'), k('HDMI (micro)'), k('IEC C14 inlet (standard IEC)'), k('IEC C8 inlet (figure 8)'), k('IEC C6 inlet (cloverleaf)'), k('IEC C20 inlet (16 A)'), k('Speaker terminal'), k('Phoenix (Euroblock)'), k('RS-232 (DB9)'), k('Fibre (LC)'), k('AU 3-pin outlet (GPO)'), k('HDMI 2.1 (new word)'), k('Something new'), k('USB-A'), k('USB-A (USB 3)'), k('USB-B'), k('USB-B (USB 3)'), k('USB-C'), k('Micro USB')].join(); });
  ok(kinds === 'hdmi,mhdmi,iec,c8,c6,c20,spk,tb,db9,lc,gpo,hdmi,gen,usba,usba3,usbb,usbb3,usbc,micro', 'each connector word gets its own drawing, and a new word finds the nearest one (' + kinds + ')');
  ok(await p.evaluate(() => window.__avel.words().connectors.every(c => /<svg/.test(window.__avel.sprite({ connector: c, signals: [] })))), 'every connector in the word list can be drawn');
  const old = await p.evaluate(() => window.__avel.norm({ maker: 'a', model: 'b', size: { w: 900, h: 140 }, ports: [
    { connector: 'HDMI', count: 1, side: 'Back', signals: [], pos: { side: 'Back', on: 'view', x: 0.52, y: 0.3 } }, { connector: 'HDMI', count: 1, side: 'Back', signals: [], pos: { side: 'Back', on: 'photo', x: 0.53, y: 0.7 } }] }));
  ok(old.ports[0].pos.on === 'view' && old.ports[0].pos.x === 0.52 && old.ports[1].pos.on === 'photo', 'old marks on pictures are kept as they were (they\'re not shown)');
  // Phoenix (Euroblock) blocks: pins, size and colour
  const bw = await p.evaluate(() => window.__avel.words());
  ok(bw.blockSizes.join() === '3.5 mm,3.81 mm,5.0 mm,5.08 mm,7.62 mm' && ['Green', 'Black', 'Orange', 'Blue'].every(c => bw.blockColours.includes(c)), 'Phoenix sizes (3.5, 3.81, 5.0, 5.08 and 7.62 mm) and colours (green, black, orange, blue…) are word lists');
  await p.click('[data-act="addport"]'); await p.waitForTimeout(100);
  const bi = await p.evaluate(() => window.__avel.EDIT.ports.length - 1);
  ok(await p.evaluate(i => !document.getElementById('pt' + i + 'pins'), bi), 'a port that isn\'t a terminal block has no pins, size or colour');
  await p.selectOption('#pt' + bi + 'connector', 'Phoenix (Euroblock)'); await p.waitForTimeout(150);
  await p.fill('#pt' + bi + 'pins', '6'); await p.selectOption('#pt' + bi + 'pitch', '5.08 mm'); await p.waitForTimeout(100); await p.selectOption('#pt' + bi + 'blockColour', 'Orange'); await p.waitForTimeout(150);
  await p.selectOption('#pt' + bi + 'side', 'Back'); await p.waitForTimeout(300);
  const bk = await p.evaluate(i => { const A = window.__avel, x = A.EDIT.ports[i]; return { pins: x.pins, pitch: x.pitch, col: x.blockColour, size: A.sockSize(x), pin: !!document.querySelector('#schbox .schpin[data-pi="' + i + '"]') }; }, bi);
  ok(bk.pins === 6 && bk.pitch === '5.08 mm' && bk.col === 'Orange' && Math.abs(bk.size[0] - 31.48) < 0.01 && bk.size[1] === 10.26, 'a Phoenix port records its pins, size and colour, and is drawn that wide (6 × 5.08 mm) (' + JSON.stringify(bk) + ')');
  ok(bk.pin, 'it shows on the schematic straight away');
  await p.selectOption('#pt' + bi + 'blockRows', '2'); await p.waitForTimeout(150);
  ok(await p.evaluate(i => { const A = window.__avel, x = A.EDIT.ports[i], z = A.sockSize(x); return x.blockRows === 2 && Math.abs(z[0] - 16.24) < 0.01 && z[1] === 16.96; }, bi), 'a block can have its pins in two rows (its drawing is half as wide and twice as tall)');
  // what each pin is for, written over its pins
  await p.selectOption('#pt' + bi + 'blockRows', '1'); await p.waitForTimeout(150);
  await p.fill('#pt' + bi + 'pinNames', '24V, 0V, +, -, G, '); await p.waitForTimeout(150);
  const pn = await p.evaluate(i => { const A = window.__avel, x = A.EDIT.ports[i], t = document.querySelector('#schbox .schpin[data-pi="' + i + '"] title'); return { names: x.pinNames, title: t && t.textContent }; }, bi);
  ok(JSON.stringify(pn.names) === '["24V","0V","+","-","G"]', 'pin names are typed with commas, kept in order, with no empty one on the end (' + JSON.stringify(pn) + ')');
  ok(/pins 24V 0V \+ - G/.test(pn.title || ''), 'its pin on the schematic says what each pin is for');
  ok(await p.evaluate(() => window.__avel.sprScale({ connector: 'HDMI', signals: [] }) === 3), 'small pictures of sockets are 3 px per mm');
  ok(await p.evaluate(() => { const A = window.__avel, x = { connector: 'Phoenix (Euroblock)', pins: 3, pitch: '3.5 mm', blockColour: 'Green', signals: [] }, d = document.createElement('div'); d.innerHTML = A.sprite(x, 320, 42, true);
    const vb = d.querySelector('svg').getAttribute('viewBox').split(' ').map(Number), holes = [...d.querySelectorAll('rect')].filter(r => r.getAttribute('fill') === '#06090c'), top = Math.min(...holes.map(r => +r.getAttribute('y')));
    return holes.length === 3 && top > vb[1] + 2.45 && !d.querySelector('circle'); }), 'a drawn plug has a short plain forehead over its row of holes, and no screws');
  ok(await p.evaluate(() => { const A = window.__avel, x = { connector: 'Phoenix (Euroblock)', pins: 4, pitch: '3.5 mm', blockColour: 'Orange', signals: [] }, d = document.createElement('div'); d.innerHTML = A.sprite(x, 320, 42);
    const r = [...d.querySelectorAll('rect')], pins = r.filter(e => /url\(#hd\d+m\)/.test(e.getAttribute('fill'))), body = r[0];
    return pins.length === 4 && body.getAttribute('fill') === '#e3761c' && !/<img/.test(d.innerHTML) && d.querySelectorAll('linearGradient[id^="hd"]').length === 3; }), 'a block is drawn as the header on the device: a surround in its colour with a pin showing for each');
  // a header picture per colour: a 3-pin picture cut into a left end, a middle pin and a right end, joined up for any number of pins
  const hdr = await p.evaluate(async () => { const A = window.__avel, mk = async n => { const d = document.createElement('div'); d.innerHTML = A.sprite({ connector: 'Phoenix (Euroblock)', pins: n, pitch: '3.5 mm', blockColour: 'Green', signals: [] }, 900, 600);
      const svg = d.querySelector('svg'), W = 1200, H = Math.round(W * svg.getAttribute('height') / svg.getAttribute('width')); svg.setAttribute('width', W); svg.setAttribute('height', H); svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      const img = new Image(); img.src = 'data:image/svg+xml,' + encodeURIComponent(svg.outerHTML); await img.decode();
      const c = document.createElement('canvas'); c.width = W + 200; c.height = H + 200; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 100, 100, W, H);
      return c.toDataURL('image/png'); };
    const three = await mk(3), four = await mk(4), blob = await (await fetch(three)).blob(), cut = await A.headerCuts(blob);
    let bad = ''; try { await A.headerCuts(await (await fetch(four)).blob()); } catch (e) { bad = e.message; }
    const ok3 = cut.cuts[0] > .3 && cut.cuts[0] < .42 && cut.cuts[1] > .58 && cut.cuts[1] < .7 && cut.iw === 1400 && cut.open && cut.open[0] > .05 && cut.open[1] < .95 && cut.open[1] - cut.open[0] > .2 && cut.open[0] < .5 && cut.open[1] > .5;
    return { ok3, cut, bad, b64: three.split(',')[1], prompt: A.headerPrompt('Orange') }; });
  ok(hdr.ok3 && /3 pins/.test(hdr.bad), 'a 3-pin header picture is cut halfway between its pins, its opening\'s top and bottom found, and one without 3 pins is turned away (' + JSON.stringify(hdr.cut) + ')');
  ok(/HEADER/.test(hdr.prompt) && /light orange/.test(hdr.prompt) && /three small white square pins/.test(hdr.prompt) && /left end, the middle pin and a right end/.test(hdr.prompt) && /plain white background/.test(hdr.prompt) && !/Phoenix/.test(hdr.prompt), 'each colour has a prompt for a 3-pin header, its pins drawn alike so it can be cut and joined, on plain white');
  await p.click('#sprbtn'); await p.waitForTimeout(150);
  await p.setInputFiles('input[data-sprup="hd-green"]', { name: 'header.png', mimeType: 'image/png', buffer: Buffer.from(hdr.b64, 'base64') });
  await p.waitForFunction(() => window.__avel.SPRITES['hd-green'], null, { timeout: 15000 }).catch(() => {});
  await p.click('#sprdlg [data-close]').catch(() => {}); await p.keyboard.press('Escape').catch(() => {});
  const join = await p.evaluate(() => { const A = window.__avel, v = A.SPRITES['hd-green'], x = { connector: 'Phoenix (Euroblock)', pins: 8, pitch: '3.81 mm', blockColour: 'Green', signals: [], pinNames: ['1', '2', '3', '4', '5', '6', '7', '8'] }, d = document.createElement('div'); document.body.appendChild(d);
    d.innerHTML = A.sprite(x, 320, 42); const pic = d.querySelector('.hdrpic'), pcs = pic ? [...pic.querySelectorAll('.hdrrow i')] : [], w = pic && pic.getBoundingClientRect().width, sum = pcs.reduce((t, e) => t + e.getBoundingClientRect().width - .4, 0);
    const xs = A.pinXs(x, w), mids = pcs.slice(1, -1).map(e => { const r = e.getBoundingClientRect(); return r.left + r.width / 2 - pic.getBoundingClientRect().left; });
    const two = A.sprite(Object.assign({}, x, { pins: 16, blockRows: 2 }), 320, 42); d.remove();
    return { cuts: !!(v && v.cuts && v.iw), n: pcs.length, fit: Math.abs(sum - w) < 1.5, line: mids.every((m, j) => Math.abs(m - xs[j + 1]) < 1), rows: (two.match(/hdrrow/g) || []).length, black: /hdrpic/.test(A.sprite({ connector: 'Phoenix (Euroblock)', pins: 3, pitch: '3.5 mm', blockColour: 'Black', signals: [] })) }; });
  ok(join.cuts && join.n === 8 && join.fit && join.line && join.rows === 2 && !join.black, 'its picture is joined up for an 8-pin block of any size (a piece per pin, as wide as the block, pin names over each pin), two rows for a two-row block, and only for that colour (' + JSON.stringify(join) + ')');
  ok(await p.evaluate(() => { const A = window.__avel, l = A.pinList; return JSON.stringify(l('Tx Rx G')) === '["Tx","Rx","G"]' && JSON.stringify(l('12V,,G')) === '["12V","","G"]' && l('').length === 0 && JSON.stringify(l(['+', null, ' G '])) === '["+","","G"]'; }), 'pin names can be typed with spaces or commas, and a pin can be left blank between commas');
  await p.selectOption('#pt' + bi + 'blockRows', '2'); await p.waitForTimeout(150);
  ok(await p.evaluate(i => { const x = window.__avel.EDIT.ports[i]; return x.blockRows === 2 && x.pinNames.length === 5; }, bi), 'two rows keep the same pin names (top row first)');
  await p.selectOption('#pt' + bi + 'connector', 'RJ45'); await p.waitForTimeout(150);
  ok(await p.evaluate(i => { const x = window.__avel.EDIT.ports[i]; return !x.pins && !x.pitch && !x.blockColour && !x.blockRows && !x.pinNames && !document.getElementById('pt' + i + 'pins'); }, bi), 'changing it to another connector drops the pins, size, colour, rows and pin names');
  await p.click('[data-act="delport"][data-i="' + bi + '"]'); await p.waitForTimeout(150);
  const bd = await p.evaluate(() => { const A = window.__avel, b = c => A.sockSize({ connector: 'Phoenix (Euroblock)', signals: c }), x = A.norm({ maker: 'a', model: 'b', ports: [{ label: 'Mic 1', connector: 'Phoenix (Euroblock)', signals: ['Analogue mic'], direction: 'In', purpose: 'Mic in', count: 1, pins: 3 }] });
    const n = A.merge(x, { fromSources: { ports: [{ label: 'Mic 1', connector: 'Phoenix (Euroblock)', signals: ['Analogue mic'], direction: 'In', purpose: 'Mic in', count: 1, pins: 5, pitch: '3.81', blockColour: 'green' },
      { label: '24V', connector: 'Phoenix (Euroblock)', signals: ['DC power'], direction: 'In', purpose: 'Power in', count: 1, pins: '2', pitch: 5.08, pinNames: '+, -' }] } });
    return { audio: b(['Analogue audio (line)']), power: b(['DC power']), ports: x.ports, pr: A.prompt(x, '', []), facts: A.blockFacts({ pins: '4', pitch: '3.5', blockColour: 'orange' }) }; });
  ok(bd.audio[0] === 11.5 && bd.audio[1] === 7.25 && bd.power[0] === 16.24 && bd.power[1] === 10.26, 'with no size recorded, audio blocks are drawn at 3.5 mm and power at 5.08 mm (' + JSON.stringify([bd.audio, bd.power]) + ')');
  ok(await p.evaluate(() => { const A = window.__avel, x = { connector: 'Phoenix (Euroblock)', pins: 10, signals: ['Contact closure / GPIO', 'DC power'] }; return A.sockSize(x)[0] === 36 && A.blockFacts && true; }), 'a GPIO block with a +12 V pin is still drawn at 3.5 mm, like other control blocks');
  ok(JSON.stringify(bd.facts) === '{"pins":4,"pitch":"3.5 mm","blockColour":"Orange"}', 'Claude\'s pins, size and colour are put in the word lists\' own words');
  ok(bd.ports[0].pins === 5 && bd.ports[0].pitch === '3.81 mm' && bd.ports[0].blockColour === 'Green' && bd.ports[0]._changed && bd.ports[0]._was.pins === 3 && bd.ports[1].pins === 2 && bd.ports[1].pitch === '5.08 mm', 'Fill with Claude fills in pins, size and colour, and flags pins it changed');
  ok(JSON.stringify(bd.ports[1].pinNames) === '["+","-"]' && /"pinNames": \[what each pin is for/.test(bd.pr), 'Claude is asked what each pin is for, and its pin names are put on the port');
  ok(await p.evaluate(() => { const A = window.__avel, x = A.norm({ maker: 'a', model: 'b', ports: [{ label: 'RS-232', connector: 'Phoenix (Euroblock)', signals: ['RS-232'], direction: 'Both', purpose: 'Control', count: 1, pins: 3, pinNames: ['Tx', 'Rx', 'G'] }] });
    A.merge(x, { fromSources: { ports: [{ label: 'RS-232', connector: 'Phoenix (Euroblock)', signals: ['RS-232'], direction: 'Both', purpose: 'Control', count: 1, pins: 3 }] } }); return JSON.stringify(x.ports[0].pinNames) === '["Tx","Rx","G"]' && !x.ports[0]._changed; }), 'pin names someone typed stay when Claude doesn\'t give any');
  ok(/"pins": number of pins/.test(bd.pr) && /blockSizes: 3\.5 mm \| 3\.81 mm/.test(bd.pr) && /blockColours: Green/.test(bd.pr), 'Claude is asked for each terminal block\'s pins, size and colour, from the word lists');
  // connector pictures made by ChatGPT, shared by everyone
  await p.click('#sprbtn'); await p.waitForTimeout(150);
  const sk = await p.evaluate(() => { const A = window.__avel, rows = [...document.querySelectorAll('#sprlist .sprrow')].map(r => r.querySelector('.sprname').firstChild.textContent);
    return { open: document.getElementById('sprdlg').open, rows, hdmi: A.spritePrompt(A.spriteKinds().find(x => x.key === 'hdmi')), style: A.SPRITE_STYLE }; });
  ok(sk.open && sk.rows.length >= 40 && sk.rows.includes('HDMI') && sk.rows.includes('XLR (male)') && sk.rows.includes('3.5 mm jack, IR') && !sk.rows.some(r => /Phoenix|Terminal block|Speaker terminal|^Other$/.test(r)), 'Connector pictures lists each kind of connector once (male and female XLR apart), and Phoenix blocks by their size rather than by name (' + sk.rows.length + ')');
  // Phoenix blocks: one picture each per pins, size and colour
  const pb = await p.evaluate(() => { const A = window.__avel, k = A.spriteKinds(), keys = k.map(x => x.key), o = k.find(x => x.key === 'tb-3_5-3-orange');
    return { keys, name: o && o.names[0], use: o && o.use.join(), pr: o && A.spritePrompt(o), two: A.spritePrompt(k.find(x => x.key === 'tb-3_5-20-black-2r')), count: document.getElementById('sprcount').textContent }; });
  ok(['tb-3_5-2-green', 'tb-3_5-4-green', 'tb-3_5-5-green', 'tb-3_5-6-green', 'tb-3_5-8-green', 'tb-3_5-10-green'].every(x => pb.keys.includes(x)), 'the list has the 3.5 mm green blocks AMX controllers use: 2, 4, 5, 6, 8 and 10 pins');
  ok(['tb-3_5-3-orange', 'tb-3_5-3-blue', 'tb-3_5-3-green', 'tb-3_5-3-grey', 'tb-3_5-20-black-2r', 'tb-3_5-16-black'].every(x => pb.keys.includes(x)) && pb.name === '3-pin 3.5 mm orange' && /phantom/.test(pb.use), 'and the Q-SYS ones in their colours (orange mic/line with phantom, blue flex, green, grey AES3, black GPIO in two rows)');
  ok(['tb-5_08-3-green', 'tb-3_81-3-green', 'tb-3_81-6-green', 'tb-5_08-4-green', 'tb-7_62-4-green', 'tb-5_08-2-orange'].every(x => pb.keys.includes(x)) && /^\d+ of \d+ made$/.test(pb.count), 'and Biamp\'s 5.08 and 3.81 mm blocks, speaker and power blocks, with a count of how many are made');
  ok(/3-pin pluggable terminal block/.test(pb.pr) && /3\.5 mm between pins/.test(pb.pr) && /orange plastic/.test(pb.pr) && /NO screws/.test(pb.pr) && /short plain band of plastic/.test(pb.pr) && !/screw heads in a row/.test(pb.pr) && !/AMX|Biamp|QSC|Q-SYS/.test(pb.pr + pb.two) && /two rows of 10/.test(pb.two), 'each block\'s ChatGPT prompt gives its pins, size, colour and rows, and no maker\'s name');
  await p.click('#blkall'); await p.waitForTimeout(150);
  ok(await p.evaluate(() => { const k = window.__avel.spriteKinds().map(x => x.key); return ['tb-3_5-10-blue', 'tb-3_5-10-red', 'tb-5_08-3-orange', 'tb-3_5-20-grey-2r'].every(x => k.includes(x)); }), 'Show each of these in every colour lists every size in every colour');
  await p.click('#blkall'); await p.waitForTimeout(150);
  await p.fill('#blkpins', '12'); await p.selectOption('#blksize', '3.81 mm'); await p.selectOption('#blkcol', 'Red'); await p.click('[data-spr="addblk"]'); await p.waitForTimeout(150);
  ok(await p.evaluate(() => !!document.querySelector('#sprlist [data-row="tb-3_81-12-red"]')), 'another block can be added to the list by its pins, size and colour');
  ok(await p.evaluate(() => { const A = window.__avel; A.EDIT.ports.push({ connector: 'Phoenix (Euroblock)', pins: 7, pitch: '3.5 mm', blockColour: 'Black', signals: [] }); const it = A.spriteKinds().find(x => x.key === 'tb-3_5-7-black'); A.EDIT.ports.pop(); return it && /On Cisco Room Bar Pro/.test(it.use.join()); }), 'a block a product uses is on the list, saying which product');
  ok(await p.evaluate(() => { const x = window.__avel.blockFromKey('tb-3_5-20-black-2r'); return x.pins === 20 && x.pitch === '3.5 mm' && x.blockColour === 'Black' && x.blockRows === 2; }), 'a block picture\'s name tells its pins, size, colour and rows');
  await p.setInputFiles('input[data-sprup="tb-3_5-3-orange"]', { name: 'tb.png', mimeType: 'image/png', buffer: png });
  await p.waitForFunction(() => window.__avel.SPRITES['tb-3_5-3-orange'], null, { timeout: 15000 }).catch(() => {});
  ok(await p.evaluate(() => { const A = window.__avel; const o = { connector: 'Phoenix (Euroblock)', pins: 3, pitch: '3.5', blockColour: 'orange', signals: [] };
    return /^<img/.test(A.sprite(o, 76, 38, true)) && /^<svg/.test(A.sprite({ connector: 'Phoenix (Euroblock)', pins: 3, pitch: '3.5 mm', blockColour: 'Blue', signals: [] }, 76, 38, true)) && /^<svg/.test(A.sprite(o)); }), 'a plug picture is used for every block with the same pins, size and colour (and only those), and the port panel still draws the header');
  await p.click('#sprlist [data-spr="del"][data-key="tb-3_5-3-orange"]'); await p.waitForTimeout(150);
  const us = await p.evaluate(() => { const A = window.__avel, k = A.spriteKinds(), f = key => k.find(x => x.key === key); return { names: ['usba', 'usba3', 'usbb', 'usbb3'].map(x => f(x) && f(x).names.join()), a2: A.spritePrompt(f('usba')), a3: A.spritePrompt(f('usba3')), b3: A.spritePrompt(f('usbb3')), size: A.sockSize({ connector: 'USB-B (USB 3)' }), pr: A.prompt(A.EDIT, '', []) }; });
  ok(us.names.join('|') === 'USB-A (USB 2)|USB-A (USB 3)|USB-B (USB 2)|USB-B (USB 3)' && /USB 2\.0, with a black plastic tongue/.test(us.a2) && /NOT in the middle/.test(us.a2) && /blue tongue/.test(us.a3), 'USB-A and USB-B come as USB 2 (black tongue) and USB 3 (blue tongue), each with its own picture');
  ok(await p.evaluate(() => { const A = window.__avel, m = A.spritePrompt(A.spriteKinds().find(x => x.key === 'micro')); return /simple technical line drawing/.test(A.SPRITE_STYLE) && /all the same thickness/.test(A.SPRITE_STYLE) && /6\.9 mm wide and only 1\.8 mm tall/.test(m) && /small, shallow angle/.test(m) && /along the TOP inside edge/.test(m); }), 'the style asks for line drawings with even lines, and micro USB is described as very flat with small cut corners');
  ok(await p.evaluate(() => { const A = window.__avel, t = A.spritePrompt(A.spriteKinds().find(x => x.key === 'rj45')), sv = A.sprite({ connector: 'RJ45', signals: [] }); return /notch .* cut UP out of the middle of its TOP edge/.test(t) && /along the BOTTOM inside edge/.test(t) && /M-5\.8 4\.4h11\.6v-6\.6h-3v-2/.test(sv); }), 'RJ45 is the right way up: the clip notch at the top and the contacts along the bottom, in the prompt and the drawing');
  ok(/tall narrow box/.test(us.b3) && /blue plastic tongue/.test(us.b3) && us.size[1] > us.size[0] && /"USB-A \(USB 3\)" or "USB-B \(USB 3\)" when the maker says/.test(us.pr), 'USB-B 3.0 is drawn and described with its extra section on top, and Claude is told when to use the USB 3 words');
  ok(/HDMI Type A socket/.test(sk.hdmi) && /15\.2 mm wide and 6 mm tall/.test(sk.hdmi) && /plain white background/.test(sk.style) && /No text, no labels, no logos/.test(sk.style) && /one picture per message/.test(sk.style), 'the ChatGPT prompts give the style once, then each connector with its real shape, and no logos');
  await p.click('#sprstyle'); await p.waitForTimeout(150);
  ok(await p.evaluate(() => /Copied the style/.test(document.getElementById('sprmsg').textContent) || document.getElementById('infodlg').open), 'Copy the style copies it (or shows it to copy)');
  if (await p.evaluate(() => document.getElementById('infodlg').open)) { await p.click('#infodlg [data-close]'); await p.waitForTimeout(100); }
  await p.setInputFiles('input[data-sprup="hdmi"]', { name: 'hdmi.png', mimeType: 'image/png', buffer: png });
  await p.waitForFunction(() => window.__avel.SPRITES.hdmi, null, { timeout: 15000 }).catch(() => {});
  const sp1 = await p.evaluate(() => ({ s: window.__avel.SPRITES.hdmi, row: /Made by ChatGPT/.test(document.querySelector('#sprlist .sprrow').textContent),
    img: /img/.test(window.__avel.sprite({ connector: 'HDMI', signals: [] })), rj: /<svg/.test(window.__avel.sprite({ connector: 'RJ45', signals: [] })) }));
  ok(sp1.s && /^data:image\/png/.test(sp1.s.data) && sp1.row && sp1.img && sp1.rj, 'an uploaded picture is kept for everyone, and every HDMI picture uses it (others keep their drawing)');
  const cs = await p.evaluate(async () => { const c = document.createElement('canvas'); c.width = 300; c.height = 200; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 300, 200); g.fillStyle = '#333'; g.fillRect(100, 50, 60, 40);
    const b = await new Promise(r => c.toBlob(r, 'image/png')), f = await window.__avel.cleanSprite(new File([b], 'usb.jpg', { type: 'image/png' })), bm = await createImageBitmap(f), d = document.createElement('canvas'); d.width = bm.width; d.height = bm.height; const h = d.getContext('2d'); h.drawImage(bm, 0, 0);
    return { w: bm.width, h: bm.height, name: f.name, type: f.type }; });
  ok(cs.w === 60 && cs.h === 40 && cs.name === 'usb.png' && cs.type === 'image/png', 'an uploaded picture on a white background is made clear and cropped to the connector (' + JSON.stringify(cs) + ')');
  const cs2 = await p.evaluate(async () => { const c = document.createElement('canvas'); c.width = 300; c.height = 200; const g = c.getContext('2d'); g.fillStyle = '#eee'; g.fillRect(90, 40, 80, 60);
    const b = await new Promise(r => c.toBlob(r, 'image/png')), f = await window.__avel.cleanSprite(new File([b], 'x.png', { type: 'image/png' })), bm = await createImageBitmap(f); return { w: bm.width, h: bm.height }; });
  ok(cs2.w === 80 && cs2.h === 60, 'one with a clear background just has its empty edges cropped, keeping its light parts');
  await p.click('#sprlist [data-spr="del"][data-key="hdmi"]'); await p.waitForTimeout(150);
  ok(await p.evaluate(() => !window.__avel.SPRITES.hdmi && /<svg/.test(window.__avel.sprite({ connector: 'HDMI', signals: [] }))), 'Use the drawing goes back to the built-in drawing');
  await p.click('#sprdlg [data-close]'); await p.waitForTimeout(100);

  // mark it checked
  await p.click('[data-act="check"]'); await p.waitForTimeout(200);
  const e2 = await p.evaluate(() => window.__avel.EDIT);
  ok(e2.checked && !e2.claude.length && !e2.ports.some(x => x._claude), 'Mark as checked clears the yellow and records who checked it');
  ok(await p.evaluate(() => /Checked/.test(document.querySelector('#rows tr[data-id="cisco-room-bar-pro"]').textContent) && /1 checked/.test(document.getElementById('progtext').textContent)), 'the list and the progress bar count it as checked');

  // word lists: a new signal is one new line
  await p.click('#wordsbtn'); await p.evaluate(() => { const t = document.querySelector('[data-w="signals"]'); t.value += '\nSDVoE'; }); await p.click('#wordsave'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => [...document.querySelectorAll('[data-k="addsig"] option')].some(o => o.textContent === 'SDVoE')), 'a word added to a list can be picked straight away');

  // simple mode shows the basics only
  await p.click('#modebtn'); await p.waitForTimeout(150);
  ok(await p.evaluate(() => !!document.getElementById('s_identity') && !!document.getElementById('s_files') && !document.getElementById('s_ports') && !document.getElementById('s_power') && !!document.querySelector('[data-p="role"]')), 'Simple mode shows identity, files and notes only');
  await p.click('#modebtn'); await p.waitForTimeout(150);

  // saved in this browser, and back after a reload
  await p.waitForTimeout(1000); await p.reload(); await p.waitForTimeout(600);
  ok(await p.evaluate(() => { const x = window.__avel.P['cisco-room-bar-pro']; return x && x.size.w === 961 && x.ports.length === 4 && x.checked; }), 'everything is still there after a reload');
  ok(await p.evaluate(() => !!document.getElementById('ehead')), 'the product from the address opens again after a reload');

  // export: one zip with the list, the word lists, the connector pictures and every file, that a fresh page can import
  const dlw = p.waitForEvent('download', { timeout: 15000 }).catch(() => null); await p.click('#exportbtn'); const zdl = await dlw;
  ok(zdl && /^av-equipment-list-\d{4}-\d\d-\d\d\.zip$/.test(zdl.suggestedFilename()), 'Export saves one .zip file (' + (zdl && zdl.suggestedFilename()) + ')');
  const exp = await p.evaluate(async () => { const A = window.__avel; A.SPRITES.hdmi = { name: 'hdmi.png', type: 'image/png', data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' };
    const r = await A.exportZip(), buf = await r.blob.arrayBuffer(), z = await A.zipRead(buf), o = JSON.parse(new TextDecoder().decode(z['list.json'])), x = o.products[0];
    const u = new Uint8Array(buf); let bin = ''; for (let i = 0; i < u.length; i += 8192) bin += String.fromCharCode.apply(null, u.subarray(i, i + 8192));
    return { f: o.format, v: o.version, n: o.products.length, w: o.words.signals.includes('SDVoE'), files: Object.keys(o.files).length, inZip: Object.values(o.files).every(f => z[f.path] && z[f.path].length > 0),
      pics: Object.keys(o.sprites).length, sp: Object.keys(A.SPRITES).length, ds: x.files && x.files.datasheet, noData: !/"data":"data:/.test(JSON.stringify(o.products)), b64: btoa(bin), id: x.id, cad: (x.files.cad || []).length, pic: o.sprites.hdmi && z[o.files[o.sprites.hdmi.file].path].length }; });
  await p.evaluate(() => { delete window.__avel.SPRITES.hdmi; });
  ok(exp.f === 'av-equipment-list' && exp.v === 2 && exp.n === 1 && exp.w, 'the export has the whole list and the word lists');
  ok(exp.files >= 1 && exp.inZip && exp.pics === exp.sp && exp.pic > 60 && exp.ds && exp.ds.file && exp.noData, 'and every data sheet, manual and connector picture, each once, as files beside the list (' + exp.files + ' files, ' + exp.pics + ' pictures)');
  const c2 = await browser.newContext({ viewport: { width: 1400, height: 1000 } }), p2 = await c2.newPage(); p2.on('pageerror', e => errs.push(e.message));
  await p2.goto(url); await p2.waitForFunction(() => !!window.__avel);
  await p2.evaluate(b64 => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); window.__avel.importZip(u.buffer); }, exp.b64);
  await p2.waitForSelector('#askdlg[open]'); const q2 = await p2.$eval('#asktext', e => e.textContent); await p2.click('#askyes'); await p2.waitForSelector('#infodlg[open]', { timeout: 15000 });
  const back = await p2.evaluate(id => { const A = window.__avel, x = A.P[id]; return { ok: !!x, ds: x && x.files.datasheet && /^data:/.test(x.files.datasheet.data || ''), name: x && x.files.datasheet && x.files.datasheet.name, cad: x && (x.files.cad || []).length, sp: Object.keys(A.SPRITES).length, msg: document.getElementById('infotext').textContent }; }, exp.id);
  ok(/connector picture/.test(q2) && back.ok && back.ds && back.name === exp.ds.name && back.cad === exp.cad && back.sp === exp.pics && /Imported 1 product/.test(back.msg), 'a fresh page imports it all: the product, its files (opened again) and the connector pictures (' + JSON.stringify(back) + ')');
  await c2.close();

  // import two more
  const imp = '/tmp/avel-import.json';
  fs.writeFileSync(imp, JSON.stringify({ products: [{ maker: 'Poly', model: 'TC10', role: 'Touch panel', system: 'Poly' }, { maker: 'Shure', model: 'MXA920', role: 'Microphone', system: 'Shure' }] }));
  await p.setInputFiles('#importfile', imp); await p.waitForTimeout(200); await p.click('#askyes'); await p.waitForTimeout(400);
  ok(await p.evaluate(() => Object.keys(window.__avel.P).length === 3), 'Import adds products from a file');
  await p.click('#infodlg [data-close]');
  // search and filters
  await p.fill('#q', 'mxa'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => document.querySelectorAll('#rows tr').length === 1), 'search finds by model');
  await p.fill('#q', ''); await p.selectOption('#frole', 'Touch panel'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => document.querySelectorAll('#rows tr').length === 1), 'the role filter works');
  await p.selectOption('#frole', '');

  // delete asks first
  await p.click('#rows tr[data-id="poly-tc10"]'); await p.waitForTimeout(200);
  await p.click('[data-act="delete"]'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => document.getElementById('askdlg').open), 'Delete asks first');
  await p.click('#askyes'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => !window.__avel.P['poly-tc10'] && !document.getElementById('ehead')), 'then removes it');

  // the starting list from the old builder imports cleanly, every product marked for checking
  const seedPage = await ctx.newPage(); await seedPage.goto(url); await seedPage.evaluate(() => localStorage.clear()); await seedPage.reload(); await seedPage.waitForTimeout(500);
  await seedPage.click('#seedbtn'); await seedPage.waitForTimeout(300); await seedPage.click('#askyes'); await seedPage.waitForTimeout(1500);
  const seedN = await seedPage.evaluate(() => Object.keys(window.__avel.P).length); await seedPage.close();
  ok(seedN === 90, 'Load the 90 parts fills an empty list from the file beside the page (' + seedN + ')');
  await p.setInputFiles('#importfile', path.resolve(__dirname, '../data/seed/builder-parts.json')); await p.waitForTimeout(200); await p.click('#askyes'); await p.waitForTimeout(1200);
  const seed = await p.evaluate(() => { const L = Object.values(window.__avel.P).map(window.__avel.norm); return { n: L.length, check: L.filter(x => window.__avel.status(x) === 'Needs checking').length, bad: L.filter(x => !x.maker || !x.model || !x.role).length }; });
  ok(seed.n >= 90 && seed.check >= 90 && seed.bad === 0, 'the 90 parts from the old builder import, each with a maker, model and role, all waiting to be checked (' + JSON.stringify(seed) + ')');
  await p.click('#infodlg [data-close]');

  // a narrow window
  const m = await ctx.newPage(); m.on('pageerror', e => errs.push('narrow: ' + e.message)); await m.setViewportSize({ width: 390, height: 844 }); await m.goto(url); await m.waitForTimeout(500);
  ok(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'nothing sticks out on a phone-width window');
  await m.click('#rows tr[data-id="cisco-room-bar-pro"]'); await m.waitForTimeout(200);
  ok(await m.evaluate(() => getComputedStyle(document.querySelector('.listpane')).display === 'none' && !!document.getElementById('ehead') && document.documentElement.scrollWidth <= innerWidth + 1), 'on a narrow window the product page takes the whole width, with a way back');
  await m.screenshot({ path: '/tmp/avel-narrow.png', fullPage: false });
  await p.click('#rows tr[data-id="cisco-room-bar-pro"]'); await p.waitForTimeout(200); await p.screenshot({ path: '/tmp/avel-wide.png', fullPage: false });

  // a look-up done in a chat goes in the same way, through the page's own code
  { const dir = fs.mkdtempSync('/tmp/avel-merge-'), pf = path.join(dir, 'p.json'), af = path.join(dir, 'a.json');
    fs.writeFileSync(pf, JSON.stringify({ id: 'x', maker: 'Neat', model: 'Bar Pro', lookup: { by: 'u1', at: '2026-11-29T01:00:00Z' },
      ports: [{ label: 'LAN', connector: 'RJ45', signals: ['Network'], direction: 'Both', purpose: 'Network to a device', count: 1, side: 'Back', pos: { side: 'Back', on: 'photo', x: 0.3, y: 0.5 } }] }));
    fs.writeFileSync(af, JSON.stringify({ fromSources: { size: { w: 890 }, ports: [{ label: 'Ethernet', connector: 'RJ45', signals: ['Network'], direction: 'Both', purpose: 'Network uplink', count: 1, side: 'Back' },
      { label: 'Auxiliary', connector: 'RJ45', signals: ['Network'], direction: 'Both', purpose: 'Other', count: 1, side: 'Back' }] }, fromKnowledge: {} }));
    let mp = null; try { mp = JSON.parse(require('child_process').execFileSync('node', [path.resolve(__dirname, '../tools/merge-answer.js'), pf, af, '--source', 'https://example.com/bar', '--note', 'Speed not stated'], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 90000 }).toString()); } catch (e) {}
    ok(mp && mp.size.w === 890 && mp.claude.includes('size.w') && mp.ports.length === 2 && mp.ports[0]._was.label === 'LAN' && mp.ports[0].pos && mp.ports[1]._claude
      && mp.lookup.doneAt && mp.lookup.by === 'u1' && mp.lookup.note === 'Speed not stated' && mp.link === 'https://example.com/bar' && mp.updatedBy === 'claude',
      'tools/merge-answer.js fills a product from a chat look-up exactly like the page, and marks the look-up done'); }

  // checking port views across products, with the page's own code
  { const dir = fs.mkdtempSync('/tmp/avel-views-'), pf = path.join(dir, 'p.json'), pv = { Back: { pic: { name: 'b.jpg', data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' }, crop: [0, 0, 1, 1], ar: 5 } };
    const port = (label, connector, x, y, more) => Object.assign({ label, connector, signals: [], direction: 'Both', purpose: '', count: 1, side: 'Back', pos: x == null ? null : { side: 'Back', on: 'pic', x, y } }, more || {});
    fs.writeFileSync(pf, JSON.stringify([
      { id: 'a', maker: 'Acme', model: 'One', size: { w: 220, h: 44 }, portViews: pv, ports: [port('LAN A', 'RJ45', .5, .5), port('LAN B', 'RJ45', .52, .5), port('GPIO', 'Phoenix (Euroblock)', .2, .5, { pins: 6, pitch: '3.5 mm', blockColour: 'Black' }), port('USB', 'USB-C', null)] },
      { id: 'b', maker: 'Acme', model: 'Two', size: { w: 400, h: 44 }, portViews: pv, ports: [port('GPIO', 'Phoenix (Euroblock)', .2, .5, { pins: 6, pitch: '3.81 mm', blockColour: 'Black' })] },
      { id: 'c', maker: 'Acme', model: 'Bar', size: { w: 900, h: 80 }, portViews: { Back: Object.assign({}, pv.Back, { w: 150 }) }, ports: [port('HDMI', 'HDMI', .5, .5)] },
      { id: 'd', maker: 'Other', model: 'Bay', size: { w: 220, h: 44 }, portViews: { Back: pv.Back, 'Back 2': pv.Back }, ports: [port('HDMI', 'HDMI', .5, .5), port('USB', 'USB-A', null, null, { pos: { side: 'Back', view: 'Back 2', on: 'pic', x: .5, y: .5 } })] }]));
    let rep = ''; try { rep = require('child_process').execFileSync('node', [path.resolve(__dirname, '../tools/check-views.js'), pf], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 90000 }).toString(); } catch (e) {}
    ok(/LAN A and LAN B would be drawn on top of each other/.test(rep) && /1 socket not marked/.test(rep) && /Back \(photo 2\): its width isn't set/.test(rep) && !/HDMI and USB/.test(rep) && /the photo makes it 220 mm wide but its size says 400 mm/.test(rep) && !/900 mm/.test(rep) && /gpio: Acme One \(Phoenix \(Euroblock\), 6-pin, 3\.5 mm, black\) vs Acme Two \(Phoenix \(Euroblock\), 6-pin, 3\.81 mm, black\)/.test(rep),
      'tools/check-views.js finds overlapping sockets, unmarked ones, a photo that doesn\'t match the size (but not a crop of just the port area), and the same port differing across a maker\'s products (' + rep.replace(/\n/g, ' / ').slice(0, 300) + ')'); }

  // a screen with no port photo: its ports drawn in groups by "Where on the screen"
  { const sctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
    const sp = (label, connector, where, more) => Object.assign({ label, connector, signals: ['Video (HDMI)'], direction: 'In', purpose: 'Content in', count: 1, side: 'Back' }, where ? { where } : {}, more || {});
    await sctx.addInitScript(ports => { localStorage.setItem('avel.v1', JSON.stringify({ products: { 'tv-1': { id: 'tv-1', maker: 'Acme', model: 'TV 65', role: 'Screen', ports } } })); }, [sp('HDMI 1', 'HDMI', 'Bottom left, facing down'), sp('HDMI 2', 'HDMI', 'bottom left, facing down'), sp('LAN', 'RJ45', 'Right side, facing sideways', { signals: ['Network'], direction: 'Both', purpose: 'Network uplink' }),
      sp('AC IN', 'IEC C14 inlet (standard IEC)', '', { signals: ['Mains power'], purpose: 'Power in', count: 1 }), sp('USB', 'USB-A', 'Right side, facing sideways', { count: 2, signals: ['USB data'], direction: 'Both', purpose: 'USB to peripheral' })]);
    const s = await sctx.newPage(); s.on('pageerror', e => errs.push('screen: ' + e.message)); await s.goto(url + '#p-tv-1'); await s.waitForTimeout(700);
    const fig = await s.evaluate(() => ({ auto: !!document.querySelector('#schbox .pvsvg.auto'), caps: [...document.querySelectorAll('#schbox .pvcap')].map(t => t.textContent), socks: document.querySelectorAll('#schbox .pvsock').length,
      calls: [...document.querySelectorAll('#schbox .pvcall text')].map(t => t.textContent).join(','), where: !!document.getElementById('pt0where'), tab: document.querySelector('#schbox .vtabs button.on').textContent,
      left: (document.querySelector('#s_ports .portleft') || {}).textContent || '', wide: document.querySelector('#schbox .pvsvg.auto').getBoundingClientRect().width <= document.getElementById('schbox').clientWidth }));
    ok(fig.auto && fig.tab === 'Back' && JSON.stringify(fig.caps) === JSON.stringify(['Bottom left, facing down', 'Right side, facing sideways', 'Where not given yet']) && fig.socks === 6 && fig.calls === '1,2,3,5,5,4' && fig.where && /where on the screen on row 4/.test(fig.left) && fig.wide,
      'a screen with no photo draws its ports grouped by where they are on the screen, the same place typed two ways is one group, and ones not placed yet come last (' + JSON.stringify(fig) + ')');
    await s.click('#schbox .pvsock[data-pi="2"]'); await s.waitForTimeout(400);
    ok(await s.evaluate(() => document.querySelectorAll('#s_ports .prow')[2].classList.contains('flash')), 'tapping a socket on the screen\'s drawing shows its row');
    await s.fill('#pt3where', 'Bottom left, facing down'); await s.waitForTimeout(400);
    const after = await s.evaluate(() => { const A = window.__avel, p = A.EDIT; return { caps: document.querySelectorAll('#schbox .pvcap').length, marked: A.portChecks(p).find(c => c.k === 'marked').ok, left: !document.querySelector('#s_ports .portleft'), opts: document.querySelectorAll('#wherelist option').length }; });
    await s.dispatchEvent('#pt3where', 'change'); await s.waitForTimeout(100);
    const opts = await s.evaluate(() => [...document.querySelectorAll('#wherelist option')].map(o => o.value));
    ok(after.caps === 2 && after.marked && after.left && opts.length === 2, 'typing where a port is redraws the screen\'s port view, counts it as placed, and offers the places typed so far (' + JSON.stringify([after, opts]) + ')');
    const kept = await s.evaluate(() => { const A = window.__avel, p = A.norm(JSON.parse(JSON.stringify(A.EDIT)));
      A.merge(p, { fromSources: { ports: [{ label: 'HDMI 1', connector: 'HDMI', signals: ['Video (HDMI)'], direction: 'In', purpose: 'Content in', count: 1, side: 'Back', note: 'HDMI 2.0' }] }, fromKnowledge: {} });
      return p.ports.filter(x => /^bottom left, facing down$/i.test(x.where || '')).length; });
    ok(kept === 3, 'a look-up that replaces a screen\'s ports keeps where each one is (' + kept + ')');
    ok(await s.evaluate(() => { const A = window.__avel; return !A.isScreen({ role: 'Codec', alsoRoles: [] }) && A.isScreen({ role: 'Video bar', alsoRoles: ['Screen'] }); }), 'only screens get the drawn-from-the-ports view');
    await sctx.close(); }

  // dark mode: text stays readable
  { const dctx = await browser.newContext({ viewport: { width: 1300, height: 900 }, colorScheme: 'dark' });
    await dctx.addInitScript(() => { localStorage.setItem('avel.v1', JSON.stringify({ products: {
      'x-checked': { id: 'x-checked', maker: 'A', model: 'Checked', role: 'Microphone', checked: { by: null, at: '2026-11-29T08:00:00Z' } },
      'x-flag': { id: 'x-flag', maker: 'B', model: 'Flagged', role: 'Video bar', claude: ['size.w'], size: { w: 890 }, coverage: { camHFov: 113, camVFov: 97 }, est: { 'coverage.camVFov': 'Worked out' },
        lookup: { by: 'claude', at: '2026-11-29T08:00:00Z', doneAt: '2026-11-29T08:05:00Z', note: 'n', source: 'https://example.com/a' } } } })); });
    const d = await dctx.newPage(); d.on('pageerror', e => errs.push('dark: ' + e.message)); await d.goto(url + '#p-x-flag'); await d.waitForTimeout(600);
    await d.evaluate(() => { const t = document.createElement('div'); t.className = 'toast bad'; t.innerHTML = '<span id="badtoast">Claude stopped</span>'; document.getElementById('toasts').appendChild(t); });
    const cr = await d.evaluate(() => {
      const rgb = c => (c.match(/[\d.]+/g) || []).map(Number), lum = c => { const v = rgb(c).slice(0, 3).map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
      const bg = el => { for (let e = el; e; e = e.parentElement) { const b = getComputedStyle(e).backgroundColor; if (rgb(b).length && (rgb(b)[3] === undefined || rgb(b)[3] > 0.5)) return b; } return getComputedStyle(document.body).backgroundColor; };
      const ratio = el => { if (!el) return 0; const a = lum(getComputedStyle(el).color), b = lum(bg(el)); return Math.round(100 * (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) / 100; };
      return { checked: ratio(document.querySelector('#rows tr[data-id="x-checked"] .pill')), flagged: ratio(document.querySelector('#rows tr[data-id="x-flag"] .pill')), toast: ratio(document.getElementById('badtoast')),
        note: ratio(document.querySelector('.flagnote')), label: ratio(document.querySelector('[data-wrap="size.w"] label')), est: ratio(document.querySelector('.estnote')), link: ratio(document.querySelector('#lookline a')), dark: getComputedStyle(document.body).backgroundColor }; });
    ok(Object.entries(cr).filter(([k]) => k !== 'dark').every(([, v]) => v >= 4.5) && /\b13\b/.test(cr.dark), 'in dark mode the status pills, warnings, labels, estimate notes and links are all easy to read (' + JSON.stringify(cr) + ')');
    await dctx.close(); }

  ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS');
  await browser.close(); server.close(); process.exit(fails ? 1 : 0);
})();
