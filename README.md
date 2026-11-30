# AV Equipment List

Every piece of AV equipment we could use in a meeting room, described in a way a room design algorithm can work from.

This is the first piece of the restarted Board Kit project. The list comes first because the algorithm is built from
what each product *is*: its role, its ports, its limits and its coverage. Once a product is on the list, the algorithm
can use it without any new code.

## What's here

| Folder | What it holds |
| --- | --- |
| `app/` | The equipment list page: `index.html`, the PDF reader it uses (`vendor/`, pdf.js 3.11.174, Apache 2.0) and the starting list (`seed/`) |
| `data/products/` | One file per product, saved from the page |
| `data/words.json` | The word lists: roles, connectors, signals, purposes, systems and the rest |
| `data/seed/` | The 90 parts brought across from the old Board Kit Builder, all marked for checking |
| `docs/FORMAT.md` | What every field means, and how the algorithm will use it |
| `tools/` | `from-builder.py`, which made the starting list |
| `tests/test.js` | Browser checks for the page |

## The page

The page is a Claude artifact called **AV Equipment List**. The shared list lives in the page's own database, so everyone
it's shared with sees the same list:

- Share it with people from its Share menu as **Editors**, so they can add products and upload port views and data sheets.
- Everyone needs to be signed in to Claude.
- **Fill with Claude** reads the data sheet PDF and port views and fills in empty fields, then adds what it already knows
  about the product for anything still missing (dashed outline). What it fills shows yellow until someone checks it and
  presses **Mark as checked**. Its list of every port replaces the old one: ports keep their spots on the port panel, a
  port it changed shows orange with what it was, and an old port it didn't find gets a red outline.
- **Fill with Claude** also looks the product up online, after asking (it uses Claude usage): Claude can't search the
  web from inside the page, so it starts a Claude task that can. It finds the maker's data sheet and guides,
  certifications and an Australian price, and fills the product in the same way, in a few minutes. Only the Claude
  account that set up that task can start it; anyone else gets the page's own fill.
- **Colour options** (e.g. Carbon or First Light) stay on one product, each with its part number and its own port view of
  each side.
- **Add product** asks what it is (the role), so the page opens with the right sections. Splitters, switchers and
  extenders have their own specs (outputs, max resolution, HDCP, HDR, EDID, distance and so on).
- **Port panels**: each side with ports is drawn as a tidy block, with a little drawing of each connector, a symbol for
  what it's for (laptop for inputs, screen for outputs…) and its number. Press **Mark** on a port and tap its spot (or
  drag it); spots snap to a grid. No pictures needed.
- **Port views** (optional) are the only pictures: a clean render of each side, made from your own photo with ChatGPT or
  Gemini (**Port view prompt**), with no logos or brand names, in the style of one example (the Neat Bar Pro's back).
  Fill with Claude reads them to find the ports.

## Saving to GitHub

The page's database is the working copy, and this repo is the backup and hand-over. Ask Claude to "save the equipment
list to GitHub". It reads every product from the page and writes one file per product into `data/products/`, with the
word lists in `data/words.json`, then commits. `CLAUDE.md` has the steps.

The **Export** button in the page also gives one file with everything.

## Testing

```
node tests/test.js
```

It runs the page in a browser without Claude's servers. It uses the browser's own storage instead of the shared list,
and a stand-in answers Fill with Claude.
