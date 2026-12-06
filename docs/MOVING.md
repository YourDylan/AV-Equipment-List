# Moving the list to another Claude account

The page and its data belong to the Claude account that published it. To run it from another account (one with a
bigger plan, say), make a new copy of the page there and fill it from an export. The old page keeps working until
you delete it.

## On the old page (the owner)

1. Merge any open pull requests on GitHub, so `main` has the latest page.
2. Open the page and press **Export**. Save the `.zip`. It has every product, the word lists, the connector
   pictures and every data sheet, manual and CAD file.

## On the new account (ask Claude there to do this)

Give Claude this file and the `.zip`, and ask it to "set up the AV Equipment List from this export".

1. Attach the repo `YourDylan/AV-Equipment-List` (GitHub needs to be connected on that account) and clone it.
2. Publish a new artifact called **AV Equipment List** from `app/`, with these files:
   `index.html`, `vendor/pdf.min.js`, `vendor/pdf.worker.min.js` and `seed/builder-parts.json`.
3. Declare its capabilities, all of them in one call:
   ```json
   {"assets": {}, "db": {}, "downloads": {}, "sample": {"images": true}, "user": {"scopes": ["profile"]},
    "mcp": {"servers": [{"server": "Claude Code Remote", "tools": ["list_triggers", "fire_trigger"]}]}}
   ```
   The database uses the default rules (none of its own).
4. Open the page, press **Import** and pick the `.zip`. Wait for "Imported N products, N connector pictures and
   N files". Products already there with the same name are replaced.
5. Set up the online look-up (what **Fill with Claude** starts): create a scheduled task with no schedule, called
   **AV Equipment List online look-up**, with the prompt in `docs/LOOKUP-TASK.md` (put the new page's slug in it).
   Then write its id into the page's database: `settings/lookups` = `{"triggerId": "trig_…"}`. Only that account
   can start it, so whoever presses Fill with Claude needs to be signed in to it.
6. In `CLAUDE.md`, change the slug (`c0478373-38ef-4a0d-8d29-aad2218829c3`) to the new one, in a pull request.
7. The owner shares the new page with the people who edit it (as Editors), from the page's share button.

## What doesn't move

- Who last changed or checked each product stays as it was, but those are people on the old account, so the new
  page shows them as someone else.
- Products waiting for an online look-up (`lookups`) don't move: press Fill with Claude again on the new page.
- The old page's files aren't deleted. Delete the old page when you're happy with the new one.
