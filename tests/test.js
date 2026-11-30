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
  ok(r2.e.ports[1].pos && r2.e.ports[1].pos.side === 'Back' && Number.isFinite(r2.e.ports[1].pos.mx) && r2.e.ports[1].note === 'my note', 'a port you marked keeps its mark and your note (' + JSON.stringify(r2.e.ports[1].pos) + ')');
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

  // ports are placed on a drawn panel, so Mark works with no pictures at all
  const pn0 = await p.evaluate(() => { const f = document.getElementById('pnl'); return { w: f && f.getBoundingClientRect().width, screws: f && f.querySelectorAll('.scr').length, grid: f && f.classList.contains('edit'), side: window.__avel.MARKSIDE, tray: document.querySelectorAll('.tchip').length, sprite: !!document.querySelector('.tchip svg') }; });
  ok(pn0.w >= 300 && pn0.screws === 4 && pn0.grid && pn0.side === 'Back' && pn0.tray > 0 && pn0.sprite, 'each product has a drawn faceplate (with corner screws and a grid to place on) for the side its ports are on, with its ports waiting to be placed, each with a little drawing of its connector (' + JSON.stringify(pn0) + ')');
  await p.click('#s_ports [data-act="markport"][data-i="0"]'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => !document.getElementById('infodlg').open && document.getElementById('pnl').classList.contains('placing') && /Now tap where/.test(document.getElementById('markhint').textContent)), 'Mark needs no picture: the panel shows its free spots and says to tap one');
  await p.click('#s_ports [data-act="markport"][data-i="0"]'); await p.waitForTimeout(100);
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
  ok(np.connector === 'USB-C' && np.signals.join() === 'USB video (camera),USB audio' && np.direction === 'Out' && np.purpose === 'USB to computer', 'a port records connector, signals (several), direction and purpose');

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
  const tiles = () => p.evaluate(() => [...document.querySelectorAll('#pnl .tile')].map(t => ({ n: t.querySelector('.pno').textContent, i: +t.dataset.pi, k: +t.dataset.pk, x: t.offsetLeft, y: t.offsetTop, w: t.offsetWidth, h: t.offsetHeight })));
  const apart = ts => ts.every((a, j) => ts.every((b, m) => m <= j || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y));
  /* the middle of a socket's drawing, in px from the panel's top-left */
  const sprMid = (pi, pk) => p.evaluate(([pi, pk]) => { const t = document.querySelector('#pnl .tile[data-pi="' + pi + '"][data-pk="' + pk + '"]'), s = t.querySelector('.spr').getBoundingClientRect(), f = document.getElementById('pnl').getBoundingClientRect();
    return { x: s.left + s.width / 2 - f.left, y: s.top + s.height / 2 - f.top, cx: s.left + s.width / 2, cy: s.top + s.height / 2 }; }, [pi, pk]);
  const setW = async w => { await p.fill('[data-face="w"]', String(w)); await p.press('[data-face="w"]', 'Enter'); await p.evaluate(() => document.querySelector('[data-face="w"]').dispatchEvent(new Event('change', { bubbles: true }))); await p.waitForTimeout(150); };
  await p.evaluate(() => { const A = window.__avel; A.EDIT.ports.forEach((x, i) => { if (i) x.pos = null; }); A.redraw(); });
  await p.click('#s_ports [data-act="markport"][data-i="0"]'); await p.waitForTimeout(100);
  await p.click('#pnl', { position: { x: 60, y: 70 } }); await p.waitForTimeout(150);
  const mid = await p.evaluate(() => ({ c: window.__avel.EDIT.ports[0].count, hint: document.getElementById('markhint').textContent, btn: document.querySelector('#s_ports [data-act="markport"][data-i="0"]').textContent }));
  ok(mid.c === 2 && /socket 1\.2/.test(mid.hint) && /2 of 2/.test(mid.hint) && mid.btn === 'Stop marking', 'a port with a count of 2 moves straight on to its second socket (1.2)');
  await p.click('#pnl', { position: { x: 300, y: 70 } }); await p.waitForTimeout(150);
  const pk = await p.evaluate(() => { const A = window.__avel; return { pos: A.EDIT.ports[0].pos, face: A.EDIT.panels.Back, k: A.PNLK }; }), m0 = await sprMid(0, 0), m1 = await sprMid(0, 1);
  ok(Array.isArray(pk.pos) && pk.pos.length === 2 && pk.pos.every(m => m.side === 'Back' && m.on === 'panel' && m.mx * 10 === Math.round(m.mx * 10) && m.my * 10 === Math.round(m.my * 10) && !('cx' in m) && !('x' in m) && !('gx' in m)) && pk.pos[1].mx > pk.pos[0].mx + 20
    && Math.hypot(m0.x - 60, m0.y - 70) <= 14 && Math.hypot(m1.x - 300, m1.y - 70) <= 14 && Math.abs(m1.x - pk.pos[1].mx * pk.k) < 1.5 && pk.face && pk.face.mm && pk.face.w > 0, 'each socket goes where it was tapped: its middle is kept in mm (to 0.1 mm) from the panel\'s top-left, and the side keeps its size (' + JSON.stringify(pk) + ')');
  const nb = await p.evaluate(() => { const t = document.querySelector('#pnl .tile[data-pi="0"][data-pk="0"]'), shown = () => getComputedStyle(t.querySelector('.pno')).display !== 'none', lab = t.querySelector('.plab');
    const before = shown(); document.querySelector('[data-pnlnum]').click(); const after = shown() && document.querySelector('#pnl .tile[data-pi="0"][data-pk="0"] .pno').textContent === '1.1'; document.querySelector('[data-pnlnum]').click();
    return { before, after, lab: lab.textContent, fs: parseFloat(lab.style.fontSize), k: window.__avel.PNLK, ico: !!t.querySelector('.ico') }; });
  ok(!nb.before && nb.after && nb.lab && Math.abs(nb.fs - 2.3 * nb.k) < .1 && !nb.ico, 'a placed socket has its name printed small under it (2.3 mm), and its number shows only with Numbers ticked (' + JSON.stringify(nb) + ')');
  ok(await p.evaluate(() => document.querySelector('#s_ports [data-act="markport"][data-i="0"]').textContent === 'Marked all 2 ✓'), 'the button says they\'re all marked');
  // tap one, then another spot: it moves there
  await p.click('#pnl .tile[data-pi="0"][data-pk="1"]'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => /Tap a spot to move socket 1\.2/.test(document.getElementById('markhint').textContent) && !!document.querySelector('[data-act="unplace"]') && !!document.querySelector('[data-act="turn"]') && document.querySelector('#pnl .tile.sel') && getComputedStyle(document.querySelector('#pnl .tile.sel .pno')).display !== 'none'), 'tapping a placed socket picks it up (showing its number), with buttons to turn it and take it off');
  await p.click('#pnl', { position: { x: 200, y: 70 } }); await p.waitForTimeout(100);
  ok(Math.abs((await sprMid(0, 1)).x - 200) <= 14, 'it moves to where the panel is tapped');
  // drag one to an empty spot: it goes there, kept where it was held; onto another: the nearest free spot, never on top
  await setW(260); await p.$eval('#pnl', f => f.scrollIntoView({ block: 'center' }));
  let a1 = await sprMid(0, 1); const f0 = await p.$eval('#pnl', f => { const r = f.getBoundingClientRect(); return { x: r.left, y: r.top }; });
  await p.mouse.move(a1.cx, a1.cy); await p.mouse.down(); await p.mouse.move(a1.cx + 20, a1.cy, { steps: 3 }); await p.mouse.move(f0.x + 420, a1.cy, { steps: 6 });
  ok(await p.evaluate(() => !!document.querySelector('#pnl .drop .dbox') && !!document.querySelector('.ghost.tileghost')), 'while dragging, an outline shows where it will go');
  await p.mouse.up(); await p.waitForTimeout(150);
  ok(await p.evaluate(() => !document.querySelector('.ghost') && !document.querySelector('#pnl .drop') && window.__avel.EDIT.ports[0].pos[1].on === 'panel') && Math.abs((await sprMid(0, 1)).x - 420) <= 14, 'a socket can be dragged anywhere on the panel, kept where it was held');
  a1 = await sprMid(0, 1); const a0 = await sprMid(0, 0);
  await p.mouse.move(a1.cx, a1.cy); await p.mouse.down(); await p.mouse.move(a1.cx - 20, a1.cy, { steps: 3 }); await p.mouse.move(a0.cx + 4, a0.cy, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(450);
  const t1 = await tiles(), d1 = await sprMid(0, 1);
  ok(apart(t1) && Math.abs(d1.x - a0.x) < 420 - a0.x - 20 && await p.evaluate(() => !document.querySelector('.ghost')), 'dropped on another socket, it goes in the nearest free spot instead, never on top (' + JSON.stringify(t1) + ')');
  // lining up: dropped a little off another one's middle, it lines up with it, and a line shows while dragging
  const lineUp = await p.evaluate(() => { const A = window.__avel, E = A.EDIT, a = E.ports[0].pos[0]; A.putTile(E, 'Back', 0, 1, a.mx + 40, a.my + 1.2, null, 2.5); const b = E.ports[0].pos[1];
    const s = A.snapSpot(E, 'Back', 0, 1, a.mx + 40, a.my - 1.4, null, 2.5); return { same: b.my === a.my, guide: s.guides.some(g => g.h === a.my), far: A.snapSpot(E, 'Back', 0, 1, a.mx + 40, a.my + 6, null, 2.5).f[1] !== a.my }; });
  ok(lineUp.same && lineUp.guide && lineUp.far, 'put near another one\'s middle, a socket lines up with it exactly (with a line to show it), but not when it\'s further off (' + JSON.stringify(lineUp) + ')');
  const gapUp = await p.evaluate(() => { const A = window.__avel, E = A.EDIT, a = E.ports[0].pos[0], L = A.layoutSide(E, 'Back'), r0 = L.items.find(o => o.i === 0 && o.k === 0).r, F = A.footOf(E.ports[0], 0);
    const s = A.snapSpot(E, 'Back', 0, 1, r0.x1 + A.MM.gap + F.l + 1.6, a.my, null, 2.5); return Math.abs((s.f[0] - F.l) - (r0.x1 + A.MM.gap)) < .01; });
  ok(gapUp, 'put just beside another one, it closes up to the set gap (1 mm)');
  await p.click('#pnl', { position: { x: 5, y: 5 } }).catch(() => {}); await p.evaluate(() => { const A = window.__avel; A.putTile(A.EDIT, 'Back', 0, 1, A.EDIT.ports[0].pos[0].mx + 60, A.EDIT.ports[0].pos[0].my); }); await p.click('[data-pnlnum]'); await p.click('[data-pnlnum]'); await p.waitForTimeout(100);
  // turn it a quarter turn at a time, about its middle
  await p.click('#pnl .tile[data-pi="0"][data-pk="1"]'); await p.waitForTimeout(100);
  const tw0 = await sprMid(0, 1);
  await p.click('[data-act="turn"]'); await p.waitForTimeout(100);
  const tr = await p.evaluate(() => { const A = window.__avel, t = document.querySelector('#pnl .tile[data-pi="0"][data-pk="1"]'); return { m: A.EDIT.ports[0].pos[1], rot: t.querySelector('.rot').style.transform, sel: t.classList.contains('sel'), title: t.title }; }), tw1 = await sprMid(0, 1);
  ok(tr.m.rot === 1 && /rotate\(90deg\)/.test(tr.rot) && tr.sel && /Turned 90°/.test(tr.title) && Math.hypot(tw1.x - tw0.x, tw1.y - tw0.y) <= 3, 'Turn spins it a quarter turn about its middle, and it stays picked (' + JSON.stringify([tw0, tw1]) + ')');
  for (let n = 0; n < 3; n++) { await p.click('[data-act="turn"]'); await p.waitForTimeout(60); }
  ok(await p.evaluate(() => !('rot' in window.__avel.EDIT.ports[0].pos[1])), 'four turns bring it back, with no turn saved');
  await p.focus('#pnl .tile[data-pi="0"][data-pk="1"]'); const gx0 = await p.evaluate(() => window.__avel.EDIT.ports[0].pos[1].mx);
  await p.keyboard.press('ArrowRight'); await p.waitForTimeout(60); await p.keyboard.press('r'); await p.waitForTimeout(60);
  ok(await p.evaluate(g => { const m = window.__avel.EDIT.ports[0].pos[1]; return Math.abs(m.mx - g - .5) < .01 && m.rot === 1 && document.activeElement.matches('#pnl .tile[data-pi="0"][data-pk="1"]'); }, gx0), 'on a keyboard the arrow keys move it 0.5 mm and R turns it');
  await p.keyboard.press('r'); await p.keyboard.press('r'); await p.keyboard.press('r'); await p.waitForTimeout(60);
  // the rest go in with one press, never on top of each other; the panel's size can be set, never smaller than what's on it
  const pr0 = await p.evaluate(() => window.__avel.trayOf(window.__avel.EDIT, 'Back').length), on0 = (await tiles()).length;
  await p.click('[data-act="placerest"]'); await p.waitForTimeout(150);
  const pr1 = await p.evaluate(() => ({ tray: window.__avel.trayOf(window.__avel.EDIT, 'Back').length, chips: document.querySelectorAll('.tchip').length })), t2 = await tiles();
  ok(pr0 > 0 && pr1.tray === 0 && t2.length === pr0 + on0 && !pr1.chips && apart(t2), 'Place the rest puts every other port in a free spot, none on top of another (' + pr0 + ' → ' + t2.length + ')');
  const marks = () => p.evaluate(() => JSON.stringify(window.__avel.EDIT.ports.map(x => x.pos)));
  const w0 = await p.evaluate(() => window.__avel.EDIT.panels.Back.w), where = await marks();
  await setW(w0 + 20);
  ok(await p.evaluate(() => window.__avel.EDIT.panels.Back.w) === w0 + 20 && await marks() === where && await p.evaluate(w => Math.abs(document.getElementById('pnl').offsetWidth - w * window.__avel.PNLK) < 1.5, w0 + 20), 'setting the width makes the panel wider (drawn to scale) and nothing moves');
  await setW(10);
  ok(await p.evaluate(() => { const f = document.getElementById('pnl'); return document.getElementById('infodlg').open && /can.t be smaller/.test(document.getElementById('infotext').textContent) && [...f.querySelectorAll('.tile')].every(t => t.offsetLeft + t.offsetWidth <= f.offsetWidth && t.offsetTop + t.offsetHeight <= f.offsetHeight); }) && await marks() === where, 'the panel can be made smaller, but never smaller than what\'s on it');
  await p.click('#infodlg [data-close]').catch(() => {});
  // take one off: it goes back to "Not placed yet"; then tap it and a spot to put it back
  await p.click('#pnl .tile[data-pi="0"][data-pk="1"]'); await p.waitForTimeout(100); await p.click('[data-act="unplace"]'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => !window.__avel.EDIT.ports[0].pos[1] && /1\.2/.test(document.querySelector('.tchip').textContent)), 'Take off puts a socket back under Not placed yet');
  await p.click('.tchip'); await p.waitForTimeout(100);
  await setW(w0 + 80);
  const emptyAt = await p.evaluate(() => { const f = document.getElementById('pnl'), ts = [...f.querySelectorAll('.tile')];
    for (let x = f.offsetWidth - 40; x > 40; x -= 8) for (let y = 30; y < f.offsetHeight - 20; y += 8) if (!ts.some(t => x > t.offsetLeft - 40 && x < t.offsetLeft + t.offsetWidth + 40 && y > t.offsetTop - 30 && y < t.offsetTop + t.offsetHeight + 30)) return { x, y };
    return { x: f.offsetWidth - 30, y: 40 }; });
  await p.click('#pnl', { position: emptyAt }); await p.waitForTimeout(100);
  ok(await p.evaluate(() => !!window.__avel.EDIT.ports[0].pos[1] && !document.querySelector('.tchip')) && apart(await tiles()), 'a socket from Not placed yet goes where the panel is tapped');
  await p.fill('[data-port="0"][data-k="count"]', '1'); await p.waitForTimeout(100);
  ok(await p.evaluate(g => { const x = window.__avel.EDIT.ports[0]; return x.pos && !Array.isArray(x.pos) && Number.isFinite(x.pos.mx); }), 'dropping the count to 1 keeps the first mark');
  await p.fill('[data-port="0"][data-k="count"]', '2'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => { const A = window.__avel, x = A.EDIT.ports[0], m = x.pos[0], t = document.querySelector('#pnl .tile[data-pi="0"][data-pk="0"]'), sp = t.querySelector('.spr').getBoundingClientRect(), f = document.getElementById('pnl').getBoundingClientRect(), lab = t.querySelector('.plab').getBoundingClientRect(), K = A.PNLK, z = A.sockSize(x), F = A.footOf(x, 0);
    return Math.abs(sp.width - z[0] * K) < 1 && Math.abs(sp.height - z[1] * K) < 1 && Math.abs(sp.left + sp.width / 2 - f.left - m.mx * K) < 1 && Math.abs(sp.top + sp.height / 2 - f.top - m.my * K) < 1 && lab.top >= sp.bottom - 1
      && Math.abs(t.offsetWidth - (F.l + F.r) * K) < 1.5 && !document.querySelector('#pnl .tile .ico'); }), 'each socket is drawn at its real size at the panel\'s scale, its mark is the middle of its drawing, its name is under it, and its spot is just round them');
  // marks from earlier versions move over, keeping their order, rows and turns
  ok(await p.evaluate(() => { const A = window.__avel, x = A.norm({ maker: 'a', model: 'b', panels: { Back: { w: 60, h: 16 } }, ports: [
      { label: 'A', connector: 'HDMI', signals: [], count: 1, side: 'Back', pos: { side: 'Back', on: 'panel', cx: 10, cy: 8 } }, { label: 'B', connector: 'RJ45', signals: [], count: 1, side: 'Back', pos: { side: 'Back', on: 'panel', cx: 30, cy: 8, rot: 1 } }] }), m = x.ports.map(o => o.pos);
    return m.every(o => Number.isFinite(o.mx) && !('cx' in o)) && m[0].mx < m[1].mx && m[1].rot === 1 && m[0].my === m[1].my && x.panels.Back.mm; }), 'marks from the last version (in 8 px steps) move over to mm, in the same order, row and turn');
  ok(await p.evaluate(() => { const A = window.__avel, x = A.norm({ maker: 'a', model: 'b', panels: { Back: { w: 60, h: 16 } }, ports: [
      { label: 'A', connector: 'HDMI', signals: [], count: 1, side: 'Back', pos: { side: 'Back', on: 'panel', gx: 2, gy: 2 } }, { label: 'B', connector: 'RJ45', signals: [], count: 1, side: 'Back', pos: { side: 'Back', on: 'panel', gx: 12, gy: 2, rot: 1 } }] }), m = x.ports.map(o => o.pos);
    return m.every(o => Number.isFinite(o.mx) && !('gx' in o)) && m[0].mx < m[1].mx && m[1].rot === 1 && m[0].my === m[1].my; }), 'marks with top-left corners move over too, in the same order and turn');
  ok(await p.evaluate(() => { const A = window.__avel, x = A.norm({ maker: 'a', model: 'b', panels: { Back: { cols: 4, rows: 1 } }, ports: [
      { label: 'B', connector: 'HDMI', signals: [], count: 1, side: 'Back', pos: { side: 'Back', on: 'panel', x: 0.625, y: 0.5 } }, { label: 'A', connector: 'RJ45', signals: [], count: 1, side: 'Back', pos: { side: 'Back', on: 'panel', x: 0.125, y: 0.5 } },
      { label: 'C', connector: 'USB-A', signals: [], count: 1, side: 'Back', pos: { side: 'Back', on: 'panel', x: 0.875, y: 0.5 } }] }), m = x.ports.map(o => o.pos);
    return m.every(o => Number.isFinite(o.mx) && !('x' in o)) && m[1].mx < m[0].mx && m[0].mx < m[2].mx && m[0].my === m[1].my && x.panels.Back.mm && !('cols' in x.panels.Back); }), 'marks on the old grid of columns and rows move over too, in the same order');
  // to scale: the panel is the side's real size, with notes saying so; a big screen's back shows just its ports
  const sc = await p.evaluate(() => { const A = window.__avel, x = A.norm({ maker: 'a', model: 'b', size: { w: 220, h: 43.7, d: 286.5 }, ports: [{ label: 'LAN', connector: 'RJ45', signals: [], count: 1, side: 'Back', pos: { side: 'Back', on: 'panel', mx: 20, my: 20 } }] }),
      big = A.norm({ maker: 'a', model: 'c', size: { w: 1450, h: 830, d: 60 }, ports: [{ label: 'HDMI 1', connector: 'HDMI', signals: [], count: 1, side: 'Back', pos: { side: 'Back', on: 'panel', mx: 20, my: 15 } }] }), s = A.faceMM(x, 'Back'), b = A.layoutSide(big, 'Back').S;
    return { s, kept: !x.panels.Back, side: A.faceMM(x, 'Left'), big: A.faceDims(big, 'Back'), bs: b, bp: big.panels.Back }; });
  ok(sc.s.unit && sc.s.w === 220 && sc.s.h === 43.7 && sc.kept && sc.side.w === 286.5 && sc.side.h === 43.7 && sc.big[0] === 1450 && sc.bs.w < 400 && sc.bp && sc.bp.mm && sc.bp.w === sc.bs.w, 'the panel is the side\'s real size from Size (the back is width × height, a side depth × height); a screen\'s big back is just the part with its ports (' + JSON.stringify(sc) + ')');
  ok(await p.evaluate(() => /just the part with the ports|Add its size|Drawn to scale/.test(document.querySelector('.pnlnote').textContent)), 'a note under the panel says what it\'s drawn to');
  // its real size again: Use its size
  const uz = await p.evaluate(async () => { const A = window.__avel, E = A.EDIT, keep = JSON.stringify([E.size, E.panels]); E.size = Object.assign({}, E.size, { w: 300, h: 60 }); A.redraw();
    const btn = document.querySelector('[data-act="unitface"]'), had = !!btn && /Its back is 300 × 60 mm/.test(document.querySelector('.pnlnote').textContent); if (btn) btn.click(); await new Promise(r => setTimeout(r, 100));
    const out = { had, unit: !E.panels.Back && A.faceMM(E, 'Back').unit, note: document.querySelector('.pnlnote').textContent, w: document.getElementById('pnl').offsetWidth / A.PNLK };
    const k = JSON.parse(keep); E.size = k[0]; E.panels = k[1]; A.redraw(); return out; });
  ok(uz.had && uz.unit && /Drawn to scale: the back is 300 × 60 mm/.test(uz.note) && Math.abs(uz.w - 300) < 1, 'a panel set to another size offers Use its size, which goes back to the side\'s real size (' + JSON.stringify(uz) + ')');
  // zoom: − Fit +, and two fingers
  const z0 = await p.evaluate(() => ({ k: window.__avel.PNLK, w: document.getElementById('pnl').offsetWidth }));
  await p.click('[data-act="zoom"][data-z="in"]'); await p.waitForTimeout(100);
  const z1 = await p.evaluate(() => { const w = document.querySelector('#pnlbox .pnlwrap'); return { k: window.__avel.PNLK, w: document.getElementById('pnl').offsetWidth, scroll: w.scrollWidth > w.clientWidth, lab: parseFloat(document.querySelector('#pnl .plab').style.fontSize) }; });
  await p.click('[data-act="zoom"][data-z="fit"]'); await p.waitForTimeout(100);
  ok(Math.abs(z1.k / z0.k - 1.5) < .02 && Math.abs(z1.w / z0.w - 1.5) < .02 && z1.scroll && Math.abs(z1.lab - 2.3 * z1.k) < .1 && await p.evaluate(k => Math.abs(window.__avel.PNLK - k) < .01, z0.k), '+ zooms in (names and all), the panel scrolls, and Fit puts it back (' + JSON.stringify([z0, z1]) + ')');
  const before = await p.evaluate(() => JSON.stringify(window.__avel.EDIT.ports.map(x => x.pos)));
  const pz = await p.evaluate(async () => { const w = document.querySelector('#pnlbox .pnlwrap'), r = document.getElementById('pnl').getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, t = document.querySelector('#pnl .tile');
    const ev = (type, id, x, el) => (el || w).dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: cy, bubbles: true, cancelable: true, isPrimary: id === 21 }));
    ev('pointerdown', 21, cx - 40, t); ev('pointerdown', 22, cx + 40); ev('pointermove', 22, cx + 80); ev('pointermove', 22, cx + 120); const mid = document.getElementById('pnl').style.transform;
    ev('pointerup', 22, cx + 120); ev('pointerup', 21, cx - 40, t); await new Promise(r => setTimeout(r, 100)); return { z: window.__avel.PNLZ, mid, ghost: !!document.querySelector('.ghost') }; });
  ok(pz.z > 1.8 && pz.z < 2.2 && /scale/.test(pz.mid) && !pz.ghost && await p.evaluate(b => JSON.stringify(window.__avel.EDIT.ports.map(x => x.pos)) === b, before), 'two fingers spread on the panel zoom it (even starting on a socket), and nothing moves (' + JSON.stringify(pz) + ')');
  await p.click('[data-act="zoom"][data-z="fit"]'); await p.waitForTimeout(100);
  // vents go in an empty strip; screws only in free corners
  const vt = await p.evaluate(() => { const A = window.__avel, E = A.EDIT, keep = JSON.stringify(E.panels), S = A.layoutSide(E, 'Back').S; A.setFace(E, 'Back', S.w + 60, S.h); A.redraw();
    const f = document.getElementById('pnl'), v = f.querySelector('.vent'), vr = v && v.getBoundingClientRect(), clear = !!v && [...f.querySelectorAll('.tile')].every(t => { const r = t.getBoundingClientRect(); return r.right <= vr.left || r.left >= vr.right; });
    E.panels = JSON.parse(keep); A.redraw(); return { v: !!v, clear }; });
  ok(vt.v && vt.clear, 'vents go in the widest empty strip across the panel, clear of every socket');
  // a port picture per side: made by ChatGPT from the page's prompt, cropped to the unit, the sockets marked on it
  await p.click('[data-act="picprompt"]'); await p.waitForTimeout(100);
  const pp = await p.evaluate(() => ({ open: document.getElementById('infodlg').open, t: document.getElementById('infocopy').value, maker: window.__avel.EDIT.maker }));
  ok(pp.open && /straight-on/.test(pp.t) && /back of a piece of AV equipment/.test(pp.t) && /Leave out all printed text, logos, brand names/.test(pp.t) && /same number of each/.test(pp.t) && !pp.t.includes(pp.maker) && /It has exactly these: 2 × HDMI sockets, 1 × RJ45 network socket/.test(pp.t) && /Count the pins/.test(pp.t), 'ChatGPT prompt gives a prompt to copy for that side\'s picture: straight-on, every socket kept and listed, no text, logos or maker (' + pp.t.split('It has')[1] + ')');
  ok(await p.evaluate(() => { const A = window.__avel, x = A.norm({ maker: 'a', model: 'b', ports: [{ connector: 'Phoenix (Euroblock)', pins: 12, blockColour: 'Orange', count: 2, side: 'Back', signals: [] }, { connector: 'Phoenix (Euroblock)', pins: 6, blockRows: 2, blockColour: 'Black', count: 1, side: 'Back', signals: [] }, { connector: 'USB-A (USB 3)', count: 2, side: 'Back', signals: [] }, { connector: 'RJ45', count: 1, side: 'Front', signals: [] }] });
    return A.portPicPrompt('Back', x).includes('2 × 12-pin orange terminal blocks, 1 × 6-pin black terminal block (two rows of 3), 2 × blue USB-A sockets.') && !A.portPicPrompt('Back', x).includes('RJ45'); }), 'it counts each kind of socket on that side, with each block\'s pins, colour and rows');
  await p.click('#infodlg [data-close]');
  const pg = await browser.newPage({ viewport: { width: 600, height: 180 } }); await pg.setContent('<body style="margin:0;background:#fff"><div style="position:absolute;left:60px;top:40px;width:480px;height:96px;background:#16181a"></div><div style="position:absolute;left:100px;top:70px;width:60px;height:20px;background:#2a62c4"></div></body>');
  const pic = await pg.screenshot(); await pg.close();
  await p.setInputFiles('#picfile', { name: 'back.png', mimeType: 'image/png', buffer: pic }); await p.waitForTimeout(500);
  const cr = await p.evaluate(() => ({ open: document.getElementById('cropdlg').open, box: !document.getElementById('cropr').hidden, hint: document.getElementById('crophint').textContent, ok: !document.getElementById('cropok').disabled, c: window.__avel.autoCrop(document.getElementById('cropimg')) }));
  ok(cr.open && cr.box && cr.ok && /sit on the unit/.test(cr.hint) && Math.abs(cr.c[0] - .1) < .01 && Math.abs(cr.c[1] - .222) < .015 && Math.abs(cr.c[2] - .9) < .01 && Math.abs(cr.c[3] - .756) < .015, 'Add a port picture finds the unit on its plain background by itself and shows the crop (' + JSON.stringify(cr.c) + ')');
  await p.click('#cropok'); await p.waitForTimeout(400);
  const pv = await p.evaluate(() => { const A = window.__avel, E = A.EDIT, v = E.portViews.Back, f = document.getElementById('pnl'), t = f.querySelector('.tile[data-pi="0"][data-pk="0"]'), F = A.footOf(E.ports[0], (E.ports[0].pos[0].rot | 0), true);
    return { v: v && { crop: v.crop, ar: v.ar, pic: !!(v.pic && (v.pic.data || v.pic.asset)) }, pic: f.classList.contains('pic'), bg: !!f.querySelector('.portpic') && /url/.test(f.querySelector('.portpic').style.backgroundImage), vent: !!f.querySelector('.vent, .scr'),
      drawn: !!f.querySelector('.tile .spr svg, .tile .spr img, .tile .spr .hdrpic'), fit: Math.abs(t.offsetWidth - F.sw * A.PNLK) < 1.5, names: f.classList.contains('names') && getComputedStyle(t.querySelector('.plab')).display !== 'none', files: A.productFiles(E).some(([o, k]) => o === v && k === 'pic'), dlg: document.getElementById('cropdlg').open }; });
  ok(pv.v && pv.v.pic && Math.abs(pv.v.ar - 5) < .2 && pv.pic && pv.bg && !pv.vent && !pv.drawn && !pv.dlg, 'Use this keeps the picture for that side, cropped to the unit, and the panel shows it instead of the drawing (' + JSON.stringify(pv.v) + ')');
  ok(pv.fit && pv.names && pv.files, 'on the picture each socket is just its spot, its name shows on it (Names), and the picture goes with the list when it\'s exported');
  await p.click('[data-pnlnames]'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('#pnl .tile .plab')).display === 'none' && !document.getElementById('pnl').classList.contains('names')), 'untick Names for just the picture');
  await p.click('[data-pnlnames]'); await p.waitForTimeout(100);
  await p.click('[data-act="piccrop"]'); await p.waitForTimeout(400);
  const ci = await p.$eval('#cropimg', i => { const r = i.getBoundingClientRect(); return { w: r.width, h: r.height }; });
  await p.click('#cropimg', { position: { x: ci.w * .2, y: ci.h * .25 } }); await p.waitForTimeout(60);
  ok(await p.evaluate(() => /bottom-right/.test(document.getElementById('crophint').textContent) && document.getElementById('cropok').disabled), 'Crop the picture: tap the unit\'s top-left corner, then its bottom-right');
  await p.click('#cropimg', { position: { x: ci.w * .8, y: ci.h * .75 } }); await p.waitForTimeout(60); await p.click('#cropok'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => { const c = window.__avel.EDIT.portViews.Back.crop; return Math.abs(c[0] - .2) < .01 && Math.abs(c[1] - .25) < .01 && Math.abs(c[2] - .8) < .01 && Math.abs(c[3] - .75) < .01; }), 'and the new crop is kept');
  await p.click('[data-act="picdel"]'); await p.waitForTimeout(100); await p.click('#askyes'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => !window.__avel.EDIT.portViews.Back && !document.getElementById('pnl').classList.contains('pic') && window.__avel.EDIT.ports[0].pos[0].on === 'panel'), 'Remove picture goes back to the drawing, with the ports where they were');
  // moving a port to another side takes it off this side's panel
  await p.selectOption('[data-port="1"][data-k="side"]', 'Front'); await p.waitForTimeout(150);
  ok(await p.evaluate(() => { const x = window.__avel.EDIT.ports[1]; return !x.pos && window.__avel.MARKSIDE === 'Front' && document.querySelector('.tchip[data-pi="1"]') && document.querySelectorAll('[name="markside"]').length >= 2; }), 'a port moved to another side waits on that side\'s panel to be placed again');
  await p.selectOption('[data-port="1"][data-k="side"]', 'Back'); await p.waitForTimeout(150);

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
  const ic = await p.evaluate(() => { const A = window.__avel, i = (purpose, signals, direction) => A.portIcon({ purpose, signals, direction, connector: '' });
    return [i('Content in', [], 'In'), i('Screen out', [], 'Out'), i('', ['Video (HDMI)'], 'In'), i('', ['Video (HDMI)'], 'Out'), i('Network uplink'), i('Power in'), i('Mic in'), i('Speaker out'), i('Control')].join(); });
  ok(ic === 'laptop,screen,laptop,screen,network,power,mic,speaker,control', 'an input shows a laptop and an output a screen, with their own symbols for network, power, mics, speakers and control (' + ic + ')');
  const nm = await p.evaluate(() => window.__avel.panelNums(window.__avel.norm({ maker: 'a', model: 'b', ports: [{ connector: 'HDMI', purpose: 'Content in', count: 2, signals: [] }, { connector: 'USB-C', purpose: 'Content in', count: 1, signals: [] }, { connector: 'HDMI', purpose: 'Screen out', count: 1, signals: [] }, { connector: 'RJ45', purpose: 'Network uplink', count: 1, signals: [] }, { connector: 'RJ45', purpose: 'Network to a device', label: 'RS-232', count: 1, signals: [] }] })));
  ok(JSON.stringify(nm) === '[["1","2"],["3"],[""],["1"],["2"]]', 'inputs are numbered 1, 2, 3 in row order; one on its own has no number (' + JSON.stringify(nm) + ')');
  const old = await p.evaluate(() => window.__avel.norm({ maker: 'a', model: 'b', size: { w: 900, h: 140 }, ports: [
    { connector: 'HDMI', count: 1, side: 'Back', signals: [], pos: { side: 'Back', on: 'view', x: 0.52, y: 0.3 } }, { connector: 'HDMI', count: 1, side: 'Back', signals: [], pos: { side: 'Back', on: 'photo', x: 0.53, y: 0.7 } }] }));
  ok(old.panels.Back && old.panels.Back.w > 0 && old.ports.every(x => x.pos.on === 'panel' && Number.isFinite(x.pos.mx) && !('x' in x.pos)) && old.ports[0].pos.mx !== old.ports[1].pos.mx && Math.abs(old.ports[0].pos.mx / old.panels.Back.w - 0.52) < 0.15, 'old marks on pictures go to the nearest free spot on the panel (' + JSON.stringify(old.ports.map(x => x.pos)) + ')');
  // Phoenix (Euroblock) blocks: pins, size and colour
  const bw = await p.evaluate(() => window.__avel.words());
  ok(bw.blockSizes.join() === '3.5 mm,3.81 mm,5.0 mm,5.08 mm,7.62 mm' && ['Green', 'Black', 'Orange', 'Blue'].every(c => bw.blockColours.includes(c)), 'Phoenix sizes (3.5, 3.81, 5.0, 5.08 and 7.62 mm) and colours (green, black, orange, blue…) are word lists');
  await p.click('[data-act="addport"]'); await p.waitForTimeout(100);
  const bi = await p.evaluate(() => window.__avel.EDIT.ports.length - 1);
  ok(await p.evaluate(i => !document.getElementById('pt' + i + 'pins'), bi), 'a port that isn\'t a terminal block has no pins, size or colour');
  await p.selectOption('#pt' + bi + 'connector', 'Phoenix (Euroblock)'); await p.waitForTimeout(150);
  await p.fill('#pt' + bi + 'pins', '6'); await p.selectOption('#pt' + bi + 'pitch', '5.08 mm'); await p.waitForTimeout(100); await p.selectOption('#pt' + bi + 'blockColour', 'Orange'); await p.waitForTimeout(150);
  await p.selectOption('#pt' + bi + 'side', 'Back'); await p.waitForTimeout(100); await p.click('[data-act="placerest"]'); await p.waitForTimeout(150);
  const bk = await p.evaluate(i => { const A = window.__avel, x = A.EDIT.ports[i], c = document.querySelector('#pnl .tile[data-pi="' + i + '"]'); return { pins: x.pins, pitch: x.pitch, col: x.blockColour, size: A.sockSize(x), fill: c && c.querySelector('svg rect').getAttribute('fill'), title: c && c.title }; }, bi);
  ok(bk.pins === 6 && bk.pitch === '5.08 mm' && bk.col === 'Orange' && Math.abs(bk.size[0] - 31.48) < 0.01 && bk.size[1] === 10.26, 'a Phoenix port records its pins, size and colour, and is drawn that wide (6 × 5.08 mm) (' + JSON.stringify(bk) + ')');
  ok(bk.fill === '#e3761c' && /6-pin 5\.08 mm orange/.test(bk.title), 'it is drawn in its colour on the panel, and says so');
  await p.selectOption('#pt' + bi + 'blockRows', '2'); await p.waitForTimeout(150);
  ok(await p.evaluate(i => { const A = window.__avel, x = A.EDIT.ports[i], z = A.sockSize(x); return x.blockRows === 2 && Math.abs(z[0] - 16.24) < 0.01 && z[1] === 16.96 && /6-pin two-row 5\.08 mm orange/.test(document.querySelector('#pnl .tile[data-pi="' + i + '"]').title); }, bi), 'a block can have its pins in two rows, drawn half as wide, with two rows of holes under one forehead');
  // what each pin is for, written over its pins
  await p.selectOption('#pt' + bi + 'blockRows', '1'); await p.waitForTimeout(150);
  await p.fill('#pt' + bi + 'pinNames', '24V, 0V, +, -, G, '); await p.waitForTimeout(150);
  const pn = await p.evaluate(i => { const A = window.__avel, x = A.EDIT.ports[i], c = document.querySelector('#pnl .tile[data-pi="' + i + '"]'), r = c.querySelector('.pins'), im = c.querySelector('.spr svg, .spr img');
    return { names: x.pinNames, row: r && [...r.querySelectorAll('i')].map(e => e.textContent), rw: r && r.getBoundingClientRect().width, sw: im && im.getBoundingClientRect().width, above: r && im && r.getBoundingClientRect().bottom <= im.getBoundingClientRect().top + 1,
      title: c.title, label: c.getAttribute('aria-label'), screws: !!c.querySelector('.spr svg circle'), cellH: c.getBoundingClientRect().height, inside: [...c.children].every(e => e.getBoundingClientRect().bottom <= c.getBoundingClientRect().bottom + 1) }; }, bi);
  ok(JSON.stringify(pn.names) === '["24V","0V","+","-","G"]' && JSON.stringify(pn.row) === '["24V","0V","+","-","G",""]', 'pin names are typed with commas, kept in order, with no empty one on the end, and one is written over each pin (' + JSON.stringify(pn) + ')');
  ok(pn.above && Math.abs(pn.rw - pn.sw) < 1 && pn.inside, 'they sit just above the block, exactly as wide as it, so each lines up with its pin, and still fit in the spot');
  ok(/Pins: 24V 0V \+ - G/.test(pn.title) && /pins 24V, 0V, \+, -, G/.test(pn.label) && !pn.screws, 'the spot says the pin names too, and the drawn block has no screws');
  ok(await p.evaluate(i => { const A = window.__avel, c = document.querySelector('#pnl .tile[data-pi="' + i + '"]'), im = c.querySelector('.spr svg, .spr img'), w = im.getBoundingClientRect().width, cr = c.getBoundingClientRect();
    return A.sprScale({ connector: 'HDMI', signals: [] }) === 3 && Math.abs(w - A.sockSize(A.EDIT.ports[i])[0] * A.PNLK) < 1 && w <= cr.width; }, bi), 'on the panel a block is drawn at its real width (pins × spacing) at the panel\'s scale, inside its spot (small pictures elsewhere stay 3 px per mm)');
  ok(await p.evaluate(() => { const A = window.__avel, n = A.EDIT.ports.length; A.EDIT.ports.push({ label: 'GPIO', connector: 'Phoenix (Euroblock)', pins: 20, pitch: '3.5 mm', blockColour: 'Black', blockRows: 2, signals: [], side: 'Back', count: 1, pinNames: Array.from({ length: 20 }, (_, i) => (i < 10 ? 'In' : 'Out') + (i % 10 + 1)) });
    A.placeRest(A.EDIT, 'Back'); A.redraw(); const c = document.querySelector('#pnl .tile[data-pi="' + n + '"]'), cr = c.getBoundingClientRect(), all = [...c.querySelectorAll('*')].every(e => { const r = e.getBoundingClientRect(); return !(r.width || r.height) || r.top >= cr.top - 1 && r.bottom <= cr.bottom + 1 && r.left >= cr.left - 1 && r.right <= cr.right + 1; });
    const per = c.querySelector('.spr svg, .spr img').getBoundingClientRect().width / 10; A.EDIT.ports.pop(); A.redraw(); return all && Math.abs(per - 3.5 * A.PNLK) < 1; }), 'a big two-row block with names over and under it is drawn at its real pin spacing, and its spot holds it all');
  ok(await p.evaluate(() => { const A = window.__avel, x = { connector: 'Phoenix (Euroblock)', pins: 3, pitch: '3.5 mm', blockColour: 'Green', signals: [] }, d = document.createElement('div'); d.innerHTML = A.sprite(x, 320, 42, true);
    const vb = d.querySelector('svg').getAttribute('viewBox').split(' ').map(Number), holes = [...d.querySelectorAll('rect')].filter(r => r.getAttribute('fill') === '#06090c'), top = Math.min(...holes.map(r => +r.getAttribute('y')));
    return holes.length === 3 && top > vb[1] + 2.45 && !d.querySelector('circle'); }), 'a drawn plug has a short plain forehead over its row of holes, and no screws');
  ok(await p.evaluate(() => { const A = window.__avel, x = { connector: 'Phoenix (Euroblock)', pins: 4, pitch: '3.5 mm', blockColour: 'Orange', signals: [] }, d = document.createElement('div'); d.innerHTML = A.sprite(x, 320, 42);
    const r = [...d.querySelectorAll('rect')], pins = r.filter(e => /url\(#hd\d+m\)/.test(e.getAttribute('fill'))), body = r[0];
    return pins.length === 4 && body.getAttribute('fill') === '#e3761c' && !/<img/.test(d.innerHTML) && d.querySelectorAll('linearGradient[id^="hd"]').length === 3; }), 'on the port panel a block is drawn as the header on the device: a surround in its colour with a pin showing for each');
  // a header picture per colour: a 3-pin picture cut into a left end, a middle pin and a right end, joined up for any number of pins
  const hdr = await p.evaluate(async () => { const A = window.__avel, mk = async n => { const d = document.createElement('div'); d.innerHTML = A.sprite({ connector: 'Phoenix (Euroblock)', pins: n, pitch: '3.5 mm', blockColour: 'Green', signals: [] }, 900, 600);
      const svg = d.querySelector('svg'), W = 1200, H = Math.round(W * svg.getAttribute('height') / svg.getAttribute('width')); svg.setAttribute('width', W); svg.setAttribute('height', H); svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      const img = new Image(); img.src = 'data:image/svg+xml,' + encodeURIComponent(svg.outerHTML); await img.decode();
      const c = document.createElement('canvas'); c.width = W + 200; c.height = H + 200; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 100, 100, W, H);
      return c.toDataURL('image/png'); };
    const three = await mk(3), four = await mk(4), blob = await (await fetch(three)).blob(), cut = await A.headerCuts(blob);
    let bad = ''; try { await A.headerCuts(await (await fetch(four)).blob()); } catch (e) { bad = e.message; }
    const ok3 = cut.cuts[0] > .3 && cut.cuts[0] < .42 && cut.cuts[1] > .58 && cut.cuts[1] < .7 && cut.iw === 1400;
    return { ok3, cut, bad, b64: three.split(',')[1], prompt: A.headerPrompt('Orange') }; });
  ok(hdr.ok3 && /3 pins/.test(hdr.bad), 'a 3-pin header picture is cut halfway between its pins, and one without 3 pins is turned away (' + JSON.stringify(hdr.cut) + ')');
  ok(/HEADER/.test(hdr.prompt) && /bright orange/.test(hdr.prompt) && /three small square silver pins/.test(hdr.prompt) && /left end, the middle pin and a right end/.test(hdr.prompt) && /plain white background/.test(hdr.prompt) && !/Phoenix/.test(hdr.prompt), 'each colour has a prompt for a 3-pin header, lit evenly so it can be cut and joined, on plain white');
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
  ok(await p.evaluate(() => { const A = window.__avel, n = A.EDIT.ports.length; A.EDIT.ports.push({ label: 'Logic', connector: 'Phoenix (Euroblock)', pins: 6, pitch: '3.5 mm', blockColour: 'Green', signals: [], side: 'Back', count: 1, pinNames: ['+5V', '4', '3', '2', '1', 'G'] });
    A.placeRest(A.EDIT, 'Back'); A.turnTile(A.EDIT, 'Back', n, 0); A.redraw();
    const t = document.querySelector('#pnl .tile[data-pi="' + n + '"]'), blk = t.querySelector('.spr svg, .spr .hdrpic').getBoundingClientRect(), lab = [...t.querySelectorAll('.pins i')].map(e => e.getBoundingClientRect()), tr = t.getBoundingClientRect();
    const level = lab[0].width > lab[0].height, beside = lab.every(r => r.left >= blk.right - 1 && r.right <= tr.right + 1), down = lab.every((r, j) => !j || r.top > lab[j - 1].top);
    A.EDIT.ports.pop(); A.redraw(); return level && beside && down; }), 'a block turned on its side keeps its pin names level, each beside its pin, inside its spot');
  ok(await p.evaluate(() => { const A = window.__avel, l = A.pinList; return JSON.stringify(l('Tx Rx G')) === '["Tx","Rx","G"]' && JSON.stringify(l('12V,,G')) === '["12V","","G"]' && l('').length === 0 && JSON.stringify(l(['+', null, ' G '])) === '["+","","G"]'; }), 'pin names can be typed with spaces or commas, and a pin can be left blank between commas');
  ok(await p.evaluate(() => { const A = window.__avel, x = { connector: 'Phoenix (Euroblock)', pins: 10, pitch: '3.5 mm', signals: [], pinNames: ['Tx1', 'Rx1', 'GND', 'Tx2', 'Rx2', 'GND', 'IR1', 'IR2', 'GND', '12V'] }; const d = document.createElement('div'); d.innerHTML = A.pinNamesHtml(x, 0); return d.firstChild.classList.contains('up'); }), 'names too long to fit across a narrow pin are written up the page');
  ok(await p.evaluate(() => { const A = window.__avel, d = document.createElement('div'); d.style.cssText = 'position:absolute;left:0;top:0'; document.body.appendChild(d);
    d.innerHTML = A.pinNamesHtml({ connector: 'Phoenix (Euroblock)', pins: 6, blockRows: 2, pitch: '3.5 mm', signals: [], pinNames: ['TX', 'RX', '⏚', 'TX', 'RX', '⏚'] }, 0);
    const box = d.firstChild, r = [...box.querySelectorAll('i')].map(e => { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect(); }); d.remove();
    return !box.classList.contains('up') && r.every((b, j) => !j || b.left >= r[j - 1].right + 1); }), 'short names like TX and RX on a small 3.5 mm block sit across, with a gap between them');
  await p.selectOption('#pt' + bi + 'blockRows', '2'); await p.waitForTimeout(150);
  ok(await p.evaluate(i => { const c = document.querySelector('#pnl .tile[data-pi="' + i + '"]'), r = c.querySelectorAll('.pins'); return r.length === 2 && [...r[0].querySelectorAll('i')].map(e => e.textContent).join() === '24V,0V,+' && r[1].classList.contains('low') && [...r[1].querySelectorAll('i')].map(e => e.textContent).join() === '-,G,'; }, bi), 'on a two-row block the top row\'s names go above it and the bottom row\'s below');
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
  ok(await p.evaluate(() => { const A = window.__avel, m = A.spritePrompt(A.spriteKinds().find(x => x.key === 'micro')); return /Metal shells are thin/.test(A.SPRITE_STYLE) && /6\.9 mm wide and only 1\.8 mm tall/.test(m) && /small, shallow angle/.test(m) && /along the TOP inside edge/.test(m); }), 'the style asks for thin metal shells, and micro USB is described as very flat with small cut corners');
  ok(await p.evaluate(() => { const A = window.__avel, t = A.spritePrompt(A.spriteKinds().find(x => x.key === 'rj45')), sv = A.sprite({ connector: 'RJ45', signals: [] }); return /notch .* cut UP out of the middle of its TOP edge/.test(t) && /along the BOTTOM inside edge/.test(t) && /M-5\.8 4\.4h11\.6v-6\.6h-3v-2/.test(sv); }), 'RJ45 is the right way up: the clip notch at the top and the contacts along the bottom, in the prompt and the drawing');
  ok(/box on the roof/.test(us.b3) && /blue plastic tongue/.test(us.b3) && us.size[1] > us.size[0] && /"USB-A \(USB 3\)" or "USB-B \(USB 3\)" when the maker says/.test(us.pr), 'USB-B 3.0 is drawn and described with its extra section on top, and Claude is told when to use the USB 3 words');
  ok(/HDMI Type A socket/.test(sk.hdmi) && /15\.2 mm wide and 6 mm tall/.test(sk.hdmi) && /transparent background/.test(sk.style) && /No text, no labels, no logos/.test(sk.style) && /one picture per message/.test(sk.style), 'the ChatGPT prompts give the style once, then each connector with its real shape, and no logos');
  await p.click('#sprstyle'); await p.waitForTimeout(150);
  ok(await p.evaluate(() => /Copied the style/.test(document.getElementById('sprmsg').textContent) || document.getElementById('infodlg').open), 'Copy the style copies it (or shows it to copy)');
  if (await p.evaluate(() => document.getElementById('infodlg').open)) { await p.click('#infodlg [data-close]'); await p.waitForTimeout(100); }
  await p.setInputFiles('input[data-sprup="hdmi"]', { name: 'hdmi.png', mimeType: 'image/png', buffer: png });
  await p.waitForFunction(() => window.__avel.SPRITES.hdmi, null, { timeout: 15000 }).catch(() => {});
  const sp1 = await p.evaluate(() => ({ s: window.__avel.SPRITES.hdmi, row: /Made by ChatGPT/.test(document.querySelector('#sprlist .sprrow').textContent),
    img: [...document.querySelectorAll('#pnl .tile')].filter(c => /HDMI/.test(c.title)).every(c => c.querySelector('img.sprimg')), rj: [...document.querySelectorAll('#pnl .tile')].filter(c => /RJ45/.test(c.title)).every(c => c.querySelector('svg')) }));
  ok(sp1.s && /^data:image\/png/.test(sp1.s.data) && sp1.row && sp1.img && sp1.rj, 'an uploaded picture is kept for everyone, and every HDMI on the port panel uses it (others keep their drawing)');
  const cs = await p.evaluate(async () => { const c = document.createElement('canvas'); c.width = 300; c.height = 200; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 300, 200); g.fillStyle = '#333'; g.fillRect(100, 50, 60, 40);
    const b = await new Promise(r => c.toBlob(r, 'image/png')), f = await window.__avel.cleanSprite(new File([b], 'usb.jpg', { type: 'image/png' })), bm = await createImageBitmap(f), d = document.createElement('canvas'); d.width = bm.width; d.height = bm.height; const h = d.getContext('2d'); h.drawImage(bm, 0, 0);
    return { w: bm.width, h: bm.height, name: f.name, type: f.type }; });
  ok(cs.w === 60 && cs.h === 40 && cs.name === 'usb.png' && cs.type === 'image/png', 'an uploaded picture on a white background is made clear and cropped to the connector (' + JSON.stringify(cs) + ')');
  const cs2 = await p.evaluate(async () => { const c = document.createElement('canvas'); c.width = 300; c.height = 200; const g = c.getContext('2d'); g.fillStyle = '#eee'; g.fillRect(90, 40, 80, 60);
    const b = await new Promise(r => c.toBlob(r, 'image/png')), f = await window.__avel.cleanSprite(new File([b], 'x.png', { type: 'image/png' })), bm = await createImageBitmap(f); return { w: bm.width, h: bm.height }; });
  ok(cs2.w === 80 && cs2.h === 60, 'one with a clear background just has its empty edges cropped, keeping its light parts');
  await p.click('#sprlist [data-spr="del"][data-key="hdmi"]'); await p.waitForTimeout(150);
  ok(await p.evaluate(() => !window.__avel.SPRITES.hdmi && !document.querySelector('#pnl img.sprimg')), 'Use the drawing goes back to the built-in drawing');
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
