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

- Share it with people from its Share menu as **Editors**, so they can add products and upload photos and data sheets.
- Everyone needs to be signed in to Claude.
- **Fill with Claude** reads the data sheet PDF and photos and fills in empty fields, then adds what it already knows
  about the product for anything still missing (dashed outline). What it fills shows yellow until someone checks it and
  presses **Mark as checked**. Its list of every port replaces the old one: ports keep their marks on the pictures, a
  port it changed shows orange with what it was, and an old port it didn't find gets a red outline.
- **Ask for an online look-up** marks a product for Claude to look up on the web, since Claude can't search the web
  from inside the page. A scheduled task does these about every hour from 7 am to 10 pm: it finds each maker's data
  sheet and fills the products in the same way. The list says how many are waiting and when the next check is, and
  **Look up now** starts one straight away (for the account that owns the task). Or say "Do the online look-ups in
  the AV Equipment List" in a chat.
- **Drawing prompt** gives the words to turn a photo of each side into a port drawing with ChatGPT or Gemini.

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
