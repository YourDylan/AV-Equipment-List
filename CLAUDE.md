# Working on the AV Equipment List

Read `README.md` for what this is and `docs/FORMAT.md` for the data format and why it looks that way. Before building
the full software, read "To discuss before building" at the end of `docs/FORMAT.md` and talk each idea through with
the owner: they're notes, not rules.

## The people

The owner is an AV technician, not a software developer, who works with a friend (and sometimes the friend's wife, who
is less technical). Keep replies short, lead with the answer, and use plain lists. Explain any git or GitHub step one tap
at a time.

## The page

- `app/index.html` is the whole page: plain HTML, CSS and JavaScript in one file, no framework, no build step.
- It's published as a Claude artifact: **AV Equipment List**, slug `c0478373-38ef-4a0d-8d29-aad2218829c3`, files
  `index.html`, `vendor/pdf.min.js`, `vendor/pdf.worker.min.js` and `seed/builder-parts.json`. It declares the
  capabilities `db`, `user` (scopes: profile), `assets`, `sample` (images: true), `downloads` and `mcp` (the
  `Claude Code Remote` connector's `list_triggers` and `fire_trigger`, so Fill with Claude can start the online look-up).
- To publish: run the tests, read the artifact's current version, then publish the changed files over it.
- Shared data lives in the page's database: `products/<id>` (one document per product), `settings/words` (the word
  lists, once anyone has edited them; until then the page uses its built-in lists, the same as `data/words.json`) and
  `lookups/<id>` (products being looked up online). `settings/lookups` names the task that does the look-ups
  (`triggerId`).
- The online look-up is a scheduled task with no schedule, "AV Equipment List online look-up". **Fill with Claude**
  asks first, reads the files on the page, then adds the product to `lookups` and starts the task (only the Claude
  account that owns the task can start it). Its steps are the ones below, so change them here.
- Without a database (opened as a file, or signed out) the page keeps the list in that browser only, and says so.
- **Export** saves one `.zip` with everything (products, word lists, connector pictures, every file); **Import** on a
  fresh copy of the page puts it all back. `docs/MOVING.md` has the steps for moving to another account, and
  `docs/LOOKUP-TASK.md` the look-up task's prompt.
- `window.__avel` is the hook the tests use.

## Saving the list to GitHub

When asked to save the list:

1. Read every document in `products` with `db_list` (slug above), page by page.
2. Write each one to `data/products/<id>.json` (two-space JSON), and delete files for products that are gone. Rename
   any old words on the way, using `RENAMED` in `app/index.html` (the page does the same when it reads them).
3. Read `settings/words`. If it exists, write it to `data/words.json`.
4. Commit on a branch ("Save the equipment list: N products, M checked") and open a pull request, or as the owner asks.

Data sheets and guides stay in the page: their `asset` ids only open there.

## Pictures

A product's only pictures are its **port photos** (`portViews`, one per side, plus `"Back 2"`… for ports a side's own
photo can't show straight on, like the walls of a video bar's bay): the owner's own straight-on photo of
that side (or ChatGPT's clean redraw of it, with no printed text, logos or brand names). They're for marking: the port
view **draws** each side from its marks, with each socket's connector picture at its real size, and shows the photo
only on request. Each product is also drawn as a **schematic block** from its ports. Never add a maker's photo, logo or
marketing image to a product, and don't make port photos yourself; people do.

Connector pictures (`sprites`, one per kind of socket, and a header per block colour with its `cuts`) are line drawings
cut from one ChatGPT sheet: same line weight at real size, no text or logos. New ones come from the page's prompts, by
people, in the same style.

When asked to **mark the new pictures** (or a product's photo):

1. Find products with a port photo and sockets on that side with no `{on: "pic"}` mark (`db_list` products).
2. **Clean the photo** first: read it (`read_asset` saves it to a file), then run
   `python3 tools/clean-photo.py photo.jpg cleaned.jpg`. It levels it, crops it to the unit with a little white space,
   makes the background plain white, and warns if it was taken at an angle, cut off or too small (say so to the
   owner). Copy it into the working folder (`upload_asset` won't take `/tmp`), upload it, and set that side's
   `portViews` to it with the `crop` and `ar` the tool prints, so the marks are on the cleaned photo. Never repaint
   anything on the unit: odd details in a ChatGPT render (pins on black blocks, a dropped pin) don't show, because
   the page draws the side from the connector pictures; only where each socket is matters.
3. Check it against the ports: every socket there, each block's pin count, the order. Say what doesn't match (a
   dropped pin, a socket that isn't there) rather than guessing.
4. Mark each socket's centre as `{side, on: "pic", x, y}`, fractions across and down the cropped photo (`crop`), with
   `view: "Back 2"` (its key) when it's on another photo of that side; such a photo needs its own `w`. A
   few mm out is fine. Add `r` (quarter turns clockwise, 1 to 3) to any socket fitted turned from how its connector
   picture is drawn: an upright power inlet, the lower of two stacked network sockets (often upside down). Then check
   the drawing over the photo (Overlay): where a socket's drawn size is clearly off from the photo (more than about a
   mm), measure it on the photo (the panel's mm: its height times the photo's shape) and add `s: [width, height]` in
   mm, as its connector picture is drawn (before any turn). Check the
   product has its size (the drawing needs its height). A photo cropped to just the port area (a video bar's recess)
   needs its own width instead (`portViews[side].w`, mm across the crop): the page works it out when the photo shows
   the whole unit and the crop has a second box for the port area (`src.area`); otherwise from the maker's drawing, or
   from a standard socket on it (an HDMI is 15.2 mm across, an RJ45 with lights 16 mm). Keep the rest of the product as it is, and write it back with
   `ifVersion`.
5. **Check every port view together**: save all the products (`db_list`) to a file and run
   `node tools/check-views.js products.json`. It uses the page's own code to find sizes that don't match the photo,
   sockets not marked, sockets drawn on top of each other or past the edge (a wrong mark or a missing turn), and the
   same port named the same on a maker's other products but with a different connector, pins, spacing or colour. Fix
   what's yours to fix; ask about the rest.
6. Tell the owner, per product, what was cleaned and marked, and anything that didn't match.

Panel sizes (`panels`) and marks from the old port panels (`on` other than `pic`) are kept as they were, unused.

## Filling in products

When asked to fill in products from data sheets, or to **do the online look-ups**:

1. Find the products. For the look-ups, `db_list` the `lookups` collection: one small document per product waiting
   (its id is the product's id). If it's empty, stop: there's nothing to do. Otherwise, the ones asked for. To fill in
   the whole list, queue every product with `{"bulk": true}` and start the task: it skips products that are checked
   or were looked up before, does 10 a run, and starts its own next run until the queue is empty.
2. For each one, look at its **port photos** first, if it has any (`portViews`: `read_asset` each `pic.asset`). They
   show the unit as it really is. Then find the maker's own data sheet or product page. Only record what it says, and
   never guess.
3. Write what you found as an answer in the page's own shape (see `prompt()` in `app/index.html`), using the exact
   words from the word lists (if none fits, `Other`, with why in a note):
   `{"fromSources": {...what the maker's own sheet or page says...}, "fromKnowledge": {...anything from elsewhere...}}`.
   List **every** socket in `ports`, as the page asks: your list replaces the product's ports. Also:
   - **Port photos**: list the sockets as they are on the photos, and give each port `at`: one
     `{"view": "Back", "x": 0.42, "y": 0.6}` per socket (the photo's key, and the socket's centre as fractions across
     and down the photo). Where a photo and the data sheet disagree (a socket in one but not the other, a different
     count or connector), go by the photo, say what differs in that port's note, and add a line to `photoVsSheet`. The
     merge tool marks only sockets nobody has marked yet, and flags them to check.
   - **Coverage**: look in the maker's design or room guides too (mic pickup range, camera reach, speaker coverage).
   - **Certified for**: check Zoom's, Microsoft's and Google's own certified-device lists. Any you find are added to
     the ones already there.
   - **Price**: an Australian seller's current price for that exact part number, ex GST, in `fromKnowledge` with
     `priceDate` (month and year) and `supplier`. Prefer the maker's Australian distributor, then a big seller.
   - **Colours**: if it's sold in more than one colour, each one with its part number (`colours`).
   - **Phoenix (Euroblock) and other terminal blocks**: `pins`, `pitch` (from `blockSizes`), `blockColour` (from
     `blockColours`) and `blockRows: 2` if its pins are in two rows, for each, from the data sheet or the maker's drawings. Don't guess the size: 3.5 mm and 3.81 mm
     look almost the same, so leave it out if the maker doesn't say. Also `pinNames`: what each pin is for, short, left to
     right as you face it (top row first), as printed on the unit or in the data sheet's pinout, e.g. `["+","-","G"]`.
   - **Specs**: the role's own specs (`specs`, e.g. a splitter's outputs, max resolution and HDCP; see `ROLE_SPECS`).
   - **Not published**: list the keys of figures the maker doesn't publish in `notPublished` (e.g. `coverage.spkSpl`),
     so they're marked N/A. Don't estimate anything yourself: the page works out estimates (see FORMAT.md).
4. Run `node tools/merge-answer.js product.json answer.json --source <url> [--datasheet <pdf url>] --note "<what
   couldn't be found>"` with the product as `db_get` gave it. It uses the page's own code, so it works the same as Fill
   with Claude: empty fields are filled and flagged, Claude's ports replace the old ones (keeping any old marks), a
   port it changed keeps what it was (`_changed`, `_was`), and an old port Claude didn't list stays,
   flagged (`_missing`). It marks the look-up done.
5. Write the printed product back with `db_write` (`set`, `ifVersion` from your read), and in the same call delete
   its `lookups/<id>` document (with that document's version), so both happen or neither does. One product per call.
   If a product can't be found at all, still mark it done with a note saying so, so it isn't tried every hour.
6. Tell the owner, per product, what was added, what changed, and what couldn't be found.

Sizes in mm as installed, weight in kg, power in W.

## Rules that are easy to break

- Never draw or recreate a maker's logo.
- Don't put personal details (emails, phone numbers) in the repo or the page.
- Keep on-screen wording plain, in Australian spelling.
- A new kind of connector, signal or role is a word-list change, not a code change.
- Run `node tests/test.js` before publishing, and add a check for each new feature.
