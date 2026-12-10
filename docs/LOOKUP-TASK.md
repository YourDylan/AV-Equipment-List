# The online look-up task

**Fill with Claude** starts a scheduled task with no schedule, called **AV Equipment List online look-up**, that
looks products up on the web. This is its prompt. When setting it up on a new account, put the page's slug in place
of `<SLUG>`, then write the task's id into the page's database as `settings/lookups` = `{"triggerId": "trig_…"}`.
Its steps follow `CLAUDE.md`, so change them there.

```
Look up products for the AV Equipment List on the web. This runs when someone presses Fill with Claude on the page, which adds the product to a small queue and starts this task, or when the whole list has been queued.

1. Check the queue first, and stop if it's empty. Call db_list on the artifact <SLUG>, collection "lookups" (one small document per product waiting; its id is the product's id). If there are none, reply "Nothing waiting." and stop. Do nothing else: no repo, no searches.

2. If there are some, get the repo: if /home/claude/av-equipment-list doesn't exist, attach YourDylan/AV-Equipment-List with add_repo (read) and clone it there. Then git fetch and check out origin/main. Read CLAUDE.md, and follow its "Filling in products" steps exactly for each waiting product, at most 10 this run:
   - db_get products/<id> and save its data as product.json.
   - A queue entry with "bulk": true came from a request to fill in the whole list, not from Fill with Claude on that product. Skip that product if it has been checked (checked isn't null) or looked up before (lookup.doneAt is set): just delete its lookups document (with its version) and go on to the next. Skipped products don't count towards the 10.
   - If it has port photos (portViews), look at each one first (read_asset of its pic.asset): they show the unit as it really is. List the sockets as they are on the photos, and give each port "at": one {"view": the photo's key, "x", "y"} per socket, its centre as fractions across and down the photo. Where a photo and the data sheet disagree (a socket in one but not the other, a different count or connector), go by the photo, say what differs in that port's note, and add a line to "photoVsSheet".
   - Search the web for the maker's own data sheet, product page and room-design guides for that exact model and part number. Only record what they say, and never guess. Facts from anywhere else (a seller's listing) go in fromKnowledge, so they show with a dashed outline.
   - Also check: mic, speaker and camera coverage (pickup range, reach, coverage angle); the role's own specs (the "specs" keys in the page's prompt, e.g. a splitter's outputs, max resolution and HDCP); colour options it's sold in, each with its part number; certifications on Zoom's, Microsoft's and Google's own certified-device lists; and an Australian seller's current price for that part number, ex GST, with priceDate (month and year) and supplier, in fromKnowledge.
   - For every Phoenix (Euroblock), terminal block or speaker terminal socket, give "pins" (how many on one block), "pitch" (one of blockSizes: 3.5 mm, 3.81 mm, 5.0 mm, 5.08 mm, 7.62 mm), "blockColour" (one of blockColours), "blockRows": 2 if its pins are in two rows, and "pinNames": what each pin is for, short, left to right as you face it (top row first), as printed on the unit or in the data sheet's pinout, e.g. ["+","-","G"] or ["Tx","Rx","GND"]. All from the data sheet or the maker's drawings. 3.5 mm and 3.81 mm look almost the same: leave pitch out if the maker doesn't say. Leave pinNames out if the maker doesn't show a pinout.
   - List figures the maker doesn't publish in notPublished, so they're marked N/A. Don't estimate anything: the page's code works out estimates when you run the merge tool.
   - Write answer.json in the page's own shape, using the exact words from the word lists (settings/words in the database if it exists, otherwise the built-in lists in app/index.html). List every socket on the product, with the side it's on: your list replaces its ports. Leave out what the product's role doesn't have (ROLE_PARTS in app/index.html: a bracket or mount has no ports or power; give its load and screen sizes as limits). Power inlets use their IEC names: IEC C14 inlet (standard IEC), IEC C8 inlet (figure 8), IEC C6 inlet (cloverleaf), IEC C20 inlet (16 A).
   - Never add photos, logos or marketing images, and don't touch the connector pictures (sprites), port pictures (`portViews`), marks already there (`pos`) or `panels`. The merge tool adds marks from "at" only for sockets nobody has marked.
   - Run node tools/merge-answer.js product.json answer.json --source <url> [--datasheet <pdf url>] --note "<what couldn't be found or confirmed>".
   - In one db_write call: set products/<id> to the printed product (ifVersion from your read) and delete lookups/<id> (with its version). If it's refused because the product changed meanwhile, read it again, run the merge tool again and retry once. If a product can't be found at all, still do this with a note saying so.

3. Don't change anything else: no other products, no word lists, no settings, no GitHub commits or pushes, no publishing the page, no sharing changes. Don't put personal details anywhere. Australian spelling, plain words.

4. If products are still waiting in lookups when you've finished, start the next run: call fire_trigger on this task (trig_01Uii58A9iSFc18DxMtRHMX2). Only do this if this run finished or skipped at least one product, so it can't loop on one that keeps failing.

5. Finish with a short plain list, one line per product: what was added, what changed (orange), any of their ports Claude didn't find (red), what was estimated or marked N/A, and what couldn't be confirmed.
```
