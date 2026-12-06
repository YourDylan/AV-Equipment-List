// Checks the port views of every product for things that don't add up, using the page's own code, so it sees each
// side the way the page draws it. Run it after marking new photos.
//
//   node tools/check-views.js products.json
//
// products.json  a list of products as stored (each document's data from db_list products), {"<id>": product}, or one product
//
// For each side with a photo it reports: no size to draw it from, the photo's shape not matching the product's size,
// sockets not marked, marks off the photo, sockets that would be drawn on top of each other or past the panel's edge,
// and connectors with no picture of their own. Across products of the same maker it reports ports with the same name
// but a different connector, pin count, pin spacing or block colour. Nothing is changed.
const path = require('path'), http = require('http'), fs = require('fs');
let playwright; try { playwright = require('playwright'); } catch (e) { playwright = require('/opt/npm-tools/node_modules/playwright'); }

const file = process.argv[2];
if (!file) { console.error('Usage: node tools/check-views.js products.json'); process.exit(2); }
let products = JSON.parse(fs.readFileSync(file, 'utf8'));
if (!Array.isArray(products)) products = products && Array.isArray(products.ports) ? [products] : Object.values(products);   /* one product, a list, or {id: product} */
products = products.map(p => p && p.data && p.id ? Object.assign({ id: p.id }, p.data) : p);

const root = path.resolve(__dirname, '../app');
const server = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'text/javascript' }); fs.createReadStream(f).pipe(r); });

(async () => {
  await new Promise(r => server.listen(0, r));
  const chrome = fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined;
  const browser = await playwright.chromium.launch({ executablePath: chrome, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.goto('http://localhost:' + server.address().port + '/'); await page.waitForFunction(() => !!window.__avel);
    const report = await page.evaluate(list => {
      const A = window.__avel, out = [], seen = {};
      const name = p => (p.maker + ' ' + p.model).trim() || p.id;
      const tbKey = x => [x.connector || 'no connector'].concat(A.isBlock(x) ? [A.tbPins(x) + '-pin' + (A.tbRows(x) === 2 ? ' in 2 rows' : ''), x.pitch || 'spacing not given', (x.blockColour || 'colour not given').toLowerCase()] : []).join(', ');
      list.forEach(raw => { const p = A.norm(raw), lines = [], told = {};
        A.viewSides(p).forEach(vk => { const V = A.portView(p, vk); if (!V) return;   /* each photo: a side's own, and its others ("Back (bay, left wall)") */
          const sd = A.viewName(p, vk), D = A.panelMm(p, vk, V), s = p.size || {};
          if (!D) lines.push(sd + ': no size to draw it from (add its height)');
          else if (A.isMore(vk) && !(+V.w > 0)) lines.push(sd + ': its width isn\'t set, so its sockets may be drawn the wrong size');
          else if (/^(Front|Back)$/.test(sd) && +s.w > 0 && !(+V.w > 0)) {   /* a crop of just the port area has its own width */ const rack = s.w > 470 && s.w < 495 && D[0] > 395 && D[0] < 455;
            if (!rack && Math.abs(D[0] - s.w) / s.w > .12) lines.push(sd + ': the photo makes it ' + Math.round(D[0]) + ' mm wide but its size says ' + s.w + ' mm: check the crop or the size'); }
          const left = A.unmarked(p, vk), sw = A.sideOf(vk); if (left.length && !told[sw]) { told[sw] = 1; lines.push(sw + ': ' + left.length + ' socket' + (left.length > 1 ? 's' : '') + ' not marked on any photo'); }
          const boxes = [];
          A.sidePorts(p, vk).forEach(o => A.marksOf(o.x).forEach((m, k) => { if (!A.picMark(m, vk)) return; const nm = A.sockName(o.x, k);
            if (m.x < 0 || m.x > 1 || m.y < 0 || m.y > 1) lines.push(sd + ': ' + nm + ' is marked off the photo');
            if (A.sockKind(o.x) === 'gen') lines.push(sd + ': ' + nm + ' (' + (o.x.connector || 'no connector') + ') has no connector picture, so the page draws a plain box');
            if (!D) return; const sz = A.markSize(o.x, m), r = A.turnOf(m), w = r % 2 ? sz[1] : sz[0], h = r % 2 ? sz[0] : sz[1], cx = m.x * D[0], cy = m.y * D[1];
            const b = { nm, x0: cx - w / 2, x1: cx + w / 2, y0: cy - h / 2, y1: cy + h / 2 };
            if (b.x0 < -1 || b.y0 < -1 || b.x1 > D[0] + 1 || b.y1 > D[1] + 1) lines.push(sd + ': ' + nm + ' would be drawn past the edge of the panel (check its mark, its turn or the size)');
            boxes.push(b); }));
          for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) { const a = boxes[i], b = boxes[j];
            const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
            const small = Math.min((a.x1 - a.x0) * (a.y1 - a.y0), (b.x1 - b.x0) * (b.y1 - b.y0));
            if (ox > 0 && oy > 0 && ox * oy > small * .2) lines.push(sd + ': ' + a.nm + ' and ' + b.nm + ' would be drawn on top of each other (a mark on the wrong socket, a missing turn, or a size that\'s off)'); } });
        p.ports.forEach(x => { const lab = String(x.label || '').trim().toLowerCase(); if (!lab || !p.maker) return;
          const k = p.maker.toLowerCase() + ' / ' + lab; (seen[k] = seen[k] || []).push({ who: name(p), what: tbKey(x), x }); });
        if (lines.length) out.push(name(p) + ':\n  - ' + lines.join('\n  - ')); });
      const across = Object.entries(seen).filter(([, l]) => new Set(l.map(e => e.what)).size > 1)
        .map(([k, l]) => k.replace(/^[^/]+\/ /, '') + ': ' + l.map(e => e.who + ' (' + e.what + ')').join(' vs '));
      if (across.length) out.push('Same port name, different details (check they really differ):\n  - ' + across.join('\n  - '));
      return out.length ? out.join('\n') : 'Nothing to report: every port view adds up.'; }, products);
    console.log(report);
  } finally { await browser.close(); server.close(); }
})();
