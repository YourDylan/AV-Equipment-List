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
| `tools/` | `merge-answer.js` (a look-up done in a chat, merged like the page does), `clean-photo.py` (levels and crops a port photo on white), `check-views.js` (checks every port view), and `from-builder.py`, which made the starting list |
| `tests/test.js` | Browser checks for the page |

## The page

The page is a Claude artifact called **AV Equipment List**. The shared list lives in the page's own database, so everyone
it's shared with sees the same list:

- Share it with people from its Share menu as **Editors**, so they can add products and upload data sheets and guides.
- Everyone needs to be signed in to Claude.
- **Fill with Claude** reads the data sheet PDF and fills in empty fields, then adds what it already knows
  about the product for anything still missing (dashed outline). What it fills shows yellow until someone checks it and
  presses **Mark as checked**. Its list of every port replaces the old one: a
  port it changed shows orange with what it was, and an old port it didn't find gets a red outline.
- **Fill with Claude** also looks the product up online, after asking (it uses Claude usage): Claude can't search the
  web from inside the page, so it starts a Claude task that can. It finds the maker's data sheet and guides,
  certifications and an Australian price, and fills the product in the same way, in a few minutes. Only the Claude
  account that set up that task can start it; anyone else gets the page's own fill.
- **Colour options** (e.g. Carbon or First Light) stay on one product, each with its part number.
- **Add product** asks what it is (the role), so the page opens with the right sections. Splitters, switchers and
  extenders have their own specs (outputs, max resolution, HDCP, HDR, EDID, distance and so on).
- **Port view**: a tab for each side with ports draws it: a plain panel with each socket's line drawing where it is,
  at its real size, a numbered callout for each port and a table of them, all from the port list. Where each socket
  goes comes from a straight-on photo of that side: mark each socket with one tap when the page asks (or ask Claude
  to). **Overlay** puts the drawing over the photo to check them, and **Move ports** drags, rotates or resizes any
  that are off. Nothing on the website is a maker's photo or logo.
- **Schematic block**: each product is also drawn as a block from its ports, the same way every time: inputs on the
  left, outputs on the right, two-way ports (network, USB, control) and power under lines, each pin coloured by what it
  carries with its connector beside it. Connections between products are for the room design, not this list.
- **Connector pictures**: each kind of connector, and each Phoenix block (pins, size and colour), can use a picture made
  by ChatGPT, shared by everyone. The page gives the prompts (the style once, then one per connector) so they can all be
  made in one ChatGPT chat and match, and counts how many are done. The Phoenix blocks AMX, Biamp and Q-SYS gear uses
  are listed, plus any a product uses.
- **Phoenix (Euroblock) ports** have their pins, size (3.5, 3.81, 5.0, 5.08 or 7.62 mm) and colour (green, black,
  orange, blue…), filled in by Fill with Claude and the online look-up, and are drawn to match.

## Saving to GitHub

The page's database is the working copy, and this repo is the backup and hand-over. Ask Claude to "save the equipment
list to GitHub". It reads every product from the page and writes one file per product into `data/products/`, with the
word lists in `data/words.json`, then commits. `CLAUDE.md` has the steps.

The **Export** button in the page gives one `.zip` with everything: every product, the word lists, the connector
pictures and every data sheet, manual and CAD file. **Import** on another copy of the page (another Claude account,
say) puts it all back. `docs/MOVING.md` has the steps for moving the list to another account.

## Testing

```
node tests/test.js
```

It runs the page in a browser without Claude's servers. It uses the browser's own storage instead of the shared list,
and a stand-in answers Fill with Claude.
