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
  // a second fill does not replace ports
  await p.evaluate(() => { window.__avel.EDIT.ports[0].label = 'HDMI 1 (renamed)'; });
  await p.click('[data-act="claude"]'); await p.waitForFunction(() => /weren.t changed/.test(document.getElementById('claudebox').textContent), null, { timeout: 30000 });
  ok(await p.evaluate(() => window.__avel.EDIT.ports.length === 2 && window.__avel.EDIT.ports[0].label === 'HDMI 1 (renamed)' && !!document.querySelector('[data-act="useports"]')), 'filling again leaves ports that are already there, and offers Claude\'s instead');
  await p.click('[data-act="useports"]'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => window.__avel.EDIT.ports[0].label === 'HDMI in' && window.__avel.EDIT.ports.every(x => x._claude) && !document.querySelector('[data-act="useports"]')), '"Use Claude\'s ports instead" swaps them in, marked for checking');

  // with no files at all, Claude uses what it already knows, and those fields get a dashed outline
  await p.click('#addbtn'); await p.fill('#amaker', 'Shure'); await p.fill('#amodel', 'MXA920'); await p.click('#addform button[type=submit]'); await p.waitForTimeout(300);
  await p.click('[data-act="addport"]'); await p.selectOption('[data-port="0"][data-k="purpose"]', 'Network uplink'); await p.waitForTimeout(100);
  await p.click('[data-act="claude"]'); await p.waitForFunction(() => !!document.querySelector('#claudebox .job.ok, #claudebox .job.bad'), null, { timeout: 30000 });
  const kn = await p.evaluate(() => ({ e: window.__avel.EDIT, msg: document.getElementById('claudebox').textContent, dashed: !!document.querySelector('[data-wrap="coverage.micRadiusM"].ck'), prow: !!document.querySelector('#s_ports .prow.ck'), note: /dashed outline/.test(document.querySelector('.flagnote').textContent) }));
  ok(kn.e.coverage.micRadiusM === 4.6 && kn.e.coverage.micAreaM2 === 85 && kn.e.role === 'Microphone', 'with no data sheet, Claude fills the mic\'s pickup radius and area from what it knows');
  ok(kn.e.claudeKnown.includes('coverage.micRadiusM') && kn.dashed && kn.prow && kn.note && /already knows/.test(kn.msg), 'those fields and ports get a dashed outline, and the page says to check them against the maker\'s website');
  ok(kn.e.ports.length === 1 && kn.e.ports[0].connector === 'RJ45' && kn.e.ports[0]._known, 'a placeholder port row with no connector or name is replaced by Claude\'s ports');
  await p.fill('[data-p="coverage.micRadiusM"]', '4.5'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => !window.__avel.EDIT.claudeKnown.includes('coverage.micRadiusM') && !document.querySelector('[data-wrap="coverage.micRadiusM"].ck')), 'changing one of them makes it yours');
  await p.click('[data-act="delete"]'); await p.waitForTimeout(100); await p.click('#askyes'); await p.waitForTimeout(300);
  await p.click('#rows tr[data-id="cisco-room-bar-pro"]'); await p.waitForTimeout(200);

  // Mark with nothing to mark on says what to do
  await p.click('#s_ports [data-act="markport"][data-i="0"]'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => document.getElementById('infodlg').open && /photo or port drawing/.test(document.getElementById('infotext').textContent)), 'Mark with no photo or drawing explains what to add first');
  await p.click('#infodlg [data-close]');
  // a photo the page can't use (iPhone HEIC) is refused with a clear reason
  await p.setInputFiles('input[data-photo="Front"]', { name: 'IMG_0001.HEIC', mimeType: 'image/heic', buffer: Buffer.from('not really a picture') }); await p.waitForTimeout(500);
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

  // a photo of the back, and port 1 marked on it
  const png = await (await browser.newPage()).screenshot({ clip: { x: 0, y: 0, width: 400, height: 200 } });
  await p.setInputFiles('input[data-photo="Back"]', { name: 'back.png', mimeType: 'image/png', buffer: png });
  await p.waitForFunction(() => window.__avel.EDIT.files.photos.some(x => x.side === 'Back') && !!document.getElementById('markimg'), null, { timeout: 15000 }).catch(() => {});
  const ph = await p.evaluate(() => ({ photos: window.__avel.EDIT && window.__avel.EDIT.files.photos.map(x => x.side), img: !!document.getElementById('markimg') }));
  ok(ph.photos && ph.photos.includes('Back') && ph.img, 'a photo of the back is kept, ready to mark ports on');
  await p.click('#s_ports [data-act="markport"][data-i="0"]'); await p.waitForTimeout(100);
  const box = await p.$eval('#markimg', i => { const r = i.getBoundingClientRect(); return { x: r.left + r.width * 0.25, y: r.top + r.height * 0.5 }; });
  await p.mouse.click(box.x, box.y); await p.waitForTimeout(150);
  const pos = await p.evaluate(() => window.__avel.EDIT.ports[0].pos), dot = await p.evaluate(() => !!document.querySelector('#stage .dot'));
  ok(pos && pos.side === 'Back' && Math.abs(pos.x - 0.25) < 0.02 && Math.abs(pos.y - 0.5) < 0.02 && dot, 'tapping the photo marks where port 1 is (' + JSON.stringify(pos) + ')');

  // a prompt for ChatGPT or Gemini to turn the photo into a port drawing
  await p.click('[data-act="drawprompt"][data-side="Back"]'); await p.waitForTimeout(150);
  const dp = await p.evaluate(() => ({ open: document.getElementById('drawdlg').open, t: document.getElementById('drawtext').value, photo: getComputedStyle(document.getElementById('drawphoto')).display !== 'none' }));
  ok(!dp.photo, 'Save the photo is hidden where files can\'t be saved (hidden buttons stay hidden)');
  ok(dp.open && /BACK of the Cisco Room Bar Pro/.test(dp.t) && /961 mm wide and 140 mm tall/.test(dp.t) && /HDMI in \(HDMI ×2\)/.test(dp.t) && /Leave out every brand logo/.test(dp.t) && /dead straight on/.test(dp.t), 'Drawing prompt gives the words for that side: the product, its size and shape, its ports, and the same style every time');
  await p.click('#drawcopy'); await p.waitForTimeout(150);
  ok(await p.evaluate(() => /Copied|copy it yourself/.test(document.getElementById('drawmsg').textContent)), 'Copy prompt copies it, or selects it to copy by hand');
  await p.click('#drawdlg [data-close]');
  // the drawing comes back and is used for marking ports
  await p.setInputFiles('input[data-drawing="Back"]', { name: 'back-drawing.png', mimeType: 'image/png', buffer: png });
  await p.waitForFunction(() => window.__avel.EDIT.files.drawings.some(x => x.side === 'Back'), null, { timeout: 15000 }).catch(() => {});
  ok(await p.evaluate(() => !!document.querySelector('.ph img.drw') && /Back \(drawing\)/.test(document.querySelector('.markbox').textContent) && document.getElementById('markimg').classList.contains('drw')), 'the uploaded port drawing shows on its card and is what ports are marked on');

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
  ok(await p.evaluate(() => { const x = window.__avel.P['cisco-room-bar-pro']; return x && x.size.w === 961 && x.ports.length === 3 && x.checked; }), 'everything is still there after a reload');
  ok(await p.evaluate(() => !!document.getElementById('ehead')), 'the product from the address opens again after a reload');

  // export (no downloads here: the page offers the text to copy)
  await p.click('#exportbtn'); await p.waitForTimeout(150);
  const exp = await p.evaluate(() => { const o = JSON.parse(document.getElementById('infocopy').value); return { f: o.format, n: o.products.length, w: o.words.signals.includes('SDVoE') }; });
  ok(exp.f === 'av-equipment-list' && exp.n === 1 && exp.w, 'Export gives the whole list and the word lists');
  await p.click('#infodlg [data-close]');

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

  ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
  console.log(fails ? fails + ' FAILED' : 'ALL PASS');
  await browser.close(); server.close(); process.exit(fails ? 1 : 0);
})();
