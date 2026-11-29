// Puts an answer about one product into it the same way the page's "Fill with Claude" does, using the page's own code,
// so a look-up done in a chat flags ports and fields exactly like one done on the page.
//
//   node tools/merge-answer.js product.json answer.json [--source URL] [--datasheet URL] [--note "what couldn't be found"] > merged.json
//
// product.json  the product as stored (the data from db_get products/<id>)
// answer.json   {"fromSources": {...}, "fromKnowledge": {...}} in the shape the page's prompt asks for:
//               fromSources = what the maker's own data sheet or product page says,
//               fromKnowledge = anything else (a seller's listing, what Claude knows), shown with a dashed outline
// --source      the page the facts came from (shown on the product as "Where it came from")
// --datasheet   a link to the maker's data sheet, filled in if the product has none
// --note        what couldn't be found or confirmed, shown on the product
//
// It marks the look-up done (lookup.doneAt), and prints the whole product to write back with db_write (set, ifVersion).
// A summary of what changed goes to stderr.
const path = require('path'), http = require('http'), fs = require('fs');
let playwright; try { playwright = require('playwright'); } catch (e) { playwright = require('/opt/npm-tools/node_modules/playwright'); }

const args = process.argv.slice(2), opt = {}, files = [];
for (let i = 0; i < args.length; i++) { if (args[i].startsWith('--')) opt[args[i].slice(2)] = args[++i]; else files.push(args[i]); }
if (files.length !== 2) { console.error('Usage: node tools/merge-answer.js product.json answer.json [--source URL] [--datasheet URL] [--note TEXT]'); process.exit(2); }
const product = JSON.parse(fs.readFileSync(files[0], 'utf8')), answer = JSON.parse(fs.readFileSync(files[1], 'utf8'));
for (const k of ['source', 'datasheet']) if (opt[k] && !/^https:\/\//.test(opt[k])) { console.error('--' + k + ' must start with https://'); process.exit(2); }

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
    const res = await page.evaluate(({ product, answer, opt }) => {
      const A = window.__avel, p = A.norm(product), n = A.merge(p, answer), now = new Date().toISOString();
      if (opt.datasheet && !p.files.datasheet) { p.files.datasheet = { name: decodeURIComponent(opt.datasheet.split('/').pop().split('?')[0]) || 'Data sheet', url: opt.datasheet }; if (!p.claude.includes('files.datasheet')) p.claude.push('files.datasheet'); n.fields++; }
      if (opt.source && !p.link) { p.link = opt.source; if (!p.claude.includes('link')) p.claude.push('link'); n.fields++; }
      p.lookup = Object.assign({ by: null, at: now }, p.lookup || {}, { doneAt: now, note: opt.note || '', source: opt.source || '' });
      p.updatedAt = now; p.updatedBy = 'claude';
      return { p, n };
    }, { product, answer, opt });
    process.stdout.write(JSON.stringify(res.p, null, 2) + '\n');
    const n = res.n;
    console.error('Fields filled: ' + n.fields + ', ports added: ' + n.ports + ', ports with gaps filled: ' + n.filled + ', ports changed: ' + n.changed + ', yours not found: ' + n.missing + ', limits: ' + n.limits + ', from knowledge: ' + n.known);
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
