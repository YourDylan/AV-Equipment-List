# Working on the AV Equipment List

Read `README.md` for what this is and `docs/FORMAT.md` for the data format and why it looks that way.

## The people

The owner is an AV technician, not a software developer, who works with a friend (and sometimes the friend's wife, who
is less technical). Keep replies short, lead with the answer, and use plain lists. Explain any git or GitHub step one tap
at a time.

## The page

- `app/index.html` is the whole page: plain HTML, CSS and JavaScript in one file, no framework, no build step.
- It's published as a Claude artifact: **AV Equipment List**, slug `c0478373-38ef-4a0d-8d29-aad2218829c3`, files
  `index.html`, `vendor/pdf.min.js`, `vendor/pdf.worker.min.js` and `seed/builder-parts.json`. It declares the
  capabilities `db`, `user` (scopes: profile), `assets`, `sample` (images: true) and `downloads`.
- To publish: run the tests, read the artifact's current version, then publish the changed files over it.
- Shared data lives in the page's database: `products/<id>` (one document per product) and `settings/words` (the word
  lists, once anyone has edited them; until then the page uses its built-in lists, the same as `data/words.json`).
- Without a database (opened as a file, or signed out) the page keeps the list in that browser only, and says so.
- `window.__avel` is the hook the tests use.

## Saving the list to GitHub

When asked to save the list:

1. Read every document in `products` with `db_list` (slug above), page by page.
2. Write each one to `data/products/<id>.json` (two-space JSON), and delete files for products that are gone.
3. Read `settings/words`. If it exists, write it to `data/words.json`.
4. Commit on a branch ("Save the equipment list: N products, M checked") and open a pull request, or as the owner asks.

Photos and data sheets stay in the page: their `asset` ids only open there.

## Filling in products

When asked to fill in products from data sheets:

- Find the maker's own data sheet or product page. Only record what it says, and never guess.
- Fill **empty fields only**. Add each field you fill to the product's `claude` list, and set `_claude: true` on each
  port or limit you add, so it shows yellow until someone checks it.
- Use the exact words from the word lists. If none fits, use `Other` and say why in a note.
- Sizes in mm as installed, weight in kg, power in W.
- Write with `db_write` (`merge` with `ifVersion` from your read), one product per op, and say what couldn't be found.

## Rules that are easy to break

- Never draw or recreate a maker's logo.
- Don't put personal details (emails, phone numbers) in the repo or the page.
- Keep on-screen wording plain, in Australian spelling.
- A new kind of connector, signal or role is a word-list change, not a code change.
- Run `node tests/test.js` before publishing, and add a check for each new feature.
