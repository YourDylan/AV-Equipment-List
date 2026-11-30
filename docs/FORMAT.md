# The equipment list format

One JSON document per product. The page saves them in its database under `products/<id>`, and in this repo as
`data/products/<id>.json`.

**Export** saves one `.zip` (stored, not compressed) holding `list.json` and a `files/` folder. `list.json` is
`{format: "av-equipment-list", version: 2, exported, words, products: [...], sprites: {key: {file, at, by}},
files: {id: {name, type, path}}}`. In the products, each data sheet, manual and CAD file is `{name, type, file}`, where
`file` is a key in `files`, and `path` is where its bytes are in the zip (`files/<id>.<ext>`). A file used twice (one
picture for several Phoenix sizes, say) is in the zip once. **Import** keeps every file on the page first (with new ids),
then saves the products, word lists and connector pictures pointing to them. Version 1 files (`.json`, products and word
lists only) still import.

## Why it looks like this

The room design algorithm will be built from **what a product is**, not what it is called. The code knows a fixed set of
words (the word lists in `data/words.json`), and every product is just data written in those words. A new product is new
data, not new code. A new kind of connector, signal or role is one new line in a word list.

The word lists also hold the Phoenix (Euroblock) sizes and colours (`blockSizes`, `blockColours`).

When a word is renamed, the old one goes in `RENAMED` in `app/index.html`, so products and word lists saved with the
old word are brought up to date when they're read. Power connectors use their IEC 60320 names, with the everyday name
after: on the unit it's the inlet (`IEC C14 inlet (standard IEC)`, `IEC C8 inlet (figure 8)`, `IEC C6 inlet
(cloverleaf)`, `IEC C20 inlet (16 A)`), and the lead that plugs into it is one number lower (`IEC C13 lead (standard
IEC)`, `IEC C7 lead (figure 8)`, `IEC C5 lead (cloverleaf)`, `IEC C19 lead (16 A)`).

Each product gives the algorithm five things:

1. **Role**: what it is in the room. A video bar is a `Video bar` that also works as a `Camera`, `Microphone` and `Speaker`.
2. **Ports**: every socket, each described four ways (below).
3. **Limits**: what it can handle that the ports don't show.
4. **Coverage**: how much of a room it covers (cameras, mics, speakers, screens).
5. **System**: the brand family it plugs straight into, and any maker lock-ins.

From those the algorithm will:

- turn a room's needs into roles, and pick products for each role
- connect them: two ports can connect when a signal matches and the directions fit
- add a bridge when nothing matches. For example, a Shure ceiling mic sends Dante and a Cisco codec has no Dante input,
  so it finds a DSP with Dante in and USB out. Distance works the same way: HDMI that runs too far gets an extender.
- check the result against every product's limits, then lay out the board and route the cables

The only "works with" typed by hand is a maker lock-in, such as "Cisco cameras only".

## Fields

| Field | What it is |
| --- | --- |
| `id` | Made from maker and model when the product is added (`cisco-room-bar-pro`). Never changes. |
| `maker`, `model` | As the maker writes them |
| `partNumbers` | List of the maker's part numbers or SKUs |
| `variants` | Colours, sizes |
| `role` | One word from `roles` |
| `alsoRoles` | More words from `roles`, for products that do several jobs |
| `lifecycle` | `Current`, `End of sale` or `End of life` |
| `replacedBy` | The model that replaces it |
| `link` | The maker's product page (https) |
| `size` | `w` side to side, `h` top to bottom, `d` front to back, in mm, as installed; `kg` weight |
| `mounting` | Words from `mounting` |
| `vesa`, `rackU`, `clearance` | VESA pattern (`400 × 400`), rack units, space needed for air or cables |
| `power` | `source` (`Mains`, `PoE`, `DC`, `USB-C`, `Passive (no power)`, `Other`), `poeClass`, `wattsTyp` and `wattsMax` in W, `plug` (from `plugs`), `brick` (external supply), `leadM`: the length of the power lead that comes in the box, in m, so the builder can keep the power point within reach of it. Heat output isn't recorded (an old `heatBtu` is dropped) |
| `ports` | List of ports (below) |
| `limits` | List of limits (below) |
| `coverage` | Camera: `camHFov`, `camVFov` (°), `camZoom` (×, the total zoom the maker quotes: optical, digital and hybrid combined), `camRangeM` (m), `camRes`. Mic: `micRadiusM` (m), `micAreaM2` (m²), `micPattern`. Speaker: `spkAngle` (°), `spkAreaM2` (m²), `spkSpl` (dB SPL), `spkTaps`. Screen: `screenIn` (in), `screenRes`, `screenNits` |
| `system` | One word from `systems` |
| `platforms` | Words from `platforms` (Teams Rooms, Zoom Rooms…) |
| `lockins` | Maker lock-ins, in words |
| `worksNote` | Anything else about what it works with |
| `commercial` | `priceAud` (ex GST), `priceDate`, `supplier`, `warrantyYears`, `availableAu` (`Yes`, `No`, `Not sure`). Claude only fills a price from a seller's page it was given or found (an online look-up), never from memory |
| `files` | `datasheet` and `manual`: `{name, asset}` for an upload or `{name, url}` for a link. No pictures of the product here: its only pictures are its port pictures (`portViews`, below), and older `views`, `photos` and `drawings` lists are dropped when a product is read. `cad`: a list like `datasheet`. An `asset` id only opens inside the page, at `/_blob/<id>`. |
| `notes` | Free text |
| `claude` | Paths of fields filled by Claude (or brought across from the old builder) that nobody has checked yet, e.g. `size.w` |
| `claudeKnown` | The ones of those that Claude filled from what it already knows about the product, not from a file in the page. Shown with a dashed outline: check them against the maker's website |
| `specs` | The role's own specs (`ROLE_SPECS` in `app/index.html`): a splitter's or switcher's `inputs`, `outputs`, `maxRes` (`1080p60`, `4K30`, `4K60 4:2:0`, `4K60 4:4:4`, `8K60`), `hdcp`, `hdr`, `bandwidth` (Gbps), `edid`, `scaling`, `audioOut`, `cascade` or `autoSwitch`; an extender's `maxDistM`, `cable`, `hdbt`, `maxRes`, `hdcp`, `hdr`, `bandwidth`, `poh`, `usbOver`, `irOver`, `rs232Over`. Yes/no ones are `Yes` or `No` |
| `colours` | Colour options it's sold in, each with its own part number: `[{name, part}]`, e.g. `[{"name": "Carbon", "part": "CS-BARPRO-K9"}]`. Empty if it comes in one colour. |
| `est` | Figures that are estimates, not published: `{path: how it was worked out}`, e.g. `{"coverage.camVFov": "Worked out from the 113° horizontal view, for a 4:3 sensor"}`. Shown with a dashed box and the reason. Typing over one makes it a real figure |
| `na` | Paths of figures the maker doesn't publish, or that don't apply (`coverage.spkSpl`, `rackU`). Shown as N/A, and counted as done |
| `checked` | `{by, at}` once someone has checked the product, or `null` |
| `lookup` | `{by, at}` once Fill with Claude starts an online look-up (the page also writes `lookups/<id>` with the same `{by, at}`, the queue the look-up task reads); Claude in a chat adds `doneAt`, `note` (what it couldn't find) and `source` (where the facts came from) when it has done it. `null` if nobody has asked |
| `createdBy`, `updatedBy`, `createdAt`, `updatedAt` | Who and when. `by` values are Claude user ids, only comparable inside the page; `claude` means Claude in a chat. |

### A port

| Key | What it is |
| --- | --- |
| `label` | The name printed by the socket |
| `connector` | One word from `connectors` |
| `signals` | Words from `signals`. One socket can carry several: an RJ45 with `Network` and `PoE power` |
| `direction` | `In`, `Out` or `Both` |
| `purpose` | One word from `purposes` |
| `count` | Identical sockets can share one entry |
| `side` | `Front`, `Back`, `Left`, `Right`, `Top` or `Bottom` |
| `pins`, `pitch`, `blockColour`, `blockRows`, `pinNames` | Phoenix (Euroblock), terminal block and speaker terminal sockets only (below): how many pins on one block, the pin spacing (from `blockSizes`, e.g. `3.5 mm`), the plug's colour (from `blockColours`), `blockRows: 2` if its pins are in two rows, and what each pin is for, left to right as you face it (the top row first), short, as printed on the unit, e.g. `["+", "-", "G"]` (`""` for a pin with nothing printed). Left out for other connectors |
| `pos` | Where it is on that side's port panel: `{side, on, mx, my, rot}`, with `on` `panel`, `mx`, `my` the middle of its drawing in mm from the panel's top-left (so `mx` runs left to right along that side), to 0.1 mm, and `rot` how many quarter turns clockwise it's turned (left out when it isn't). Older marks (`cx`, `cy` in 8 px steps; `gx`, `gy` top-left corners; `x`, `y` as fractions of a grid of columns and rows; or `on` `view`, `drawing` or `photo`, made on pictures) move over to mm when the product is read, keeping their order and rows, each in the nearest free spot. A row with a `count` above 1 has a list instead, one mark per socket in order (shown as 3.1, 3.2…), with `null` for one not marked yet |
| `note` | Free text |
| `_claude` | `true` until someone checks it |
| `_known` | `true` if Claude added it from what it already knows (see `claudeKnown`) |
| `_changed`, `_was` | Claude changed a port someone had entered: `_was` holds what the changed facts were (e.g. `{"label": "LAN"}`), so it can be put back. Shown orange |
| `_missing` | A port someone had entered that Claude didn't find on the product. Shown with a red outline, to keep or delete |

When Claude fills a product, its list of ports replaces the old one. A port that matches an old one (same name, or same
connector and direction) keeps the old one's mark on the picture, its note, and its name if that's more exact ("HDMI Out
1" for "HDMI out"). One of Claude's rows with a count can match several old rows, one per socket. Only facts Claude
contradicts count as a change; filling a gap or adding a signal just shows yellow. Rows with nothing in them are dropped.

### A limit

| Key | What it is |
| --- | --- |
| `what` | A role or signal word, or plain words (`Camera`, `PoE power`, `AEC channels`) |
| `max` | The number |
| `unit` | One word from `units` |
| `via` | The signal it goes through, if it matters (`Camera` up to 3 `via` `Network`) |
| `note` | Free text |
| `_claude` | `true` until someone checks it |

## Port panels

Each side with ports is drawn **to scale**, in mm, as that side of the unit: rough black powder-coat, a screw in each
corner that's free and vents in the widest empty strip. Its size is the product's **Size**: the front and back are
width × height, the left and right depth × height, the top and bottom width × depth. A side over 500 mm (a screen's
back) shows just the part with the ports, sized to fit them, and a product with no size gets a size that fits its ports.

Every socket is drawn at its real size (from its connector word, so a new word finds the nearest drawing; a Phoenix
block is its pins times their spacing), with its name printed small under it (2.3 mm capitals, like the printing on a
real panel) and, on a Phoenix block, what each pin is for over its pins. **Numbers** shows each socket's row number
(1, 2, 3.1…); a picked socket always shows its own. Text too small to read at the size it's drawn is hidden until you
zoom in. It has no logos.

Drag a port from **Not placed yet** onto the panel, or press **Mark** (or tap it) and tap a spot. Drag a placed one
anywhere (it's held where it was grabbed), or tap it and tap somewhere else. A socket's room is its drawing, pin names
and printed name; rooms keep a 1 mm gap and never overlap: one dropped on another goes to the nearest free spot. While
dragging, it **lines up** with the sockets round it when it's close (about 9 px on screen): their middles, top, bottom
or side edges, or the 1 mm gap beside them, and the panel's 2.5 mm edge, with a line showing what it lined up with.
Otherwise it goes to the nearest 0.5 mm. **Turn** spins one a quarter turn clockwise about its middle (for sockets on
their side, like USB ports standing up); the drawing turns, its name stays level. On a keyboard the arrow keys move a
picked one 0.5 mm (2.5 mm with shift) and R turns it. **Place the rest** puts the others in the first free spots, left
to right and top to bottom, each row lined up along its top.

**−**, **Fit** and **+** zoom (so do two fingers, or ctrl and the scroll wheel); the panel scrolls when it's bigger than
the space.

### Port pictures

A side can have a **port picture** instead of the drawing: your own photo of it, redrawn by ChatGPT so they all match
(**ChatGPT prompt** gives the prompt: straight-on, flat light, plain white background, every socket, vent and screw
kept where it is, no printed text, logos, brand names or model names; it never names the maker). It also lists what's
on that side from its ports ("2 × 12-pin orange terminal blocks, 4 × RJ45 network sockets…") and asks ChatGPT to keep
exactly that many pins on every block, since it tends to drop one or two. **Add a port
picture** takes what ChatGPT made: the page finds the unit on its plain background and shows the crop, or tap the
unit's top-left and bottom-right corners; **Use this** keeps it. It's shown at the side's real size from Size (however
big; with no size, as wide as its ports need and as tall as the picture's shape), and a note says if the picture's
shape doesn't match the size. The marks are the same mm marks, so a side can go from drawing to picture and back.

On a picture each socket is just its spot (its drawing's size, and they can sit tight together): **Names** (on unless
you untick it) shows each one's name on it (under a Phoenix block) and the pin names over a block's pins (hidden when
the picture is too small to read them: zoom in), and
**Numbers** outlines each spot with its row number. **Crop the picture** crops it again, **New picture** replaces it
and **Remove picture** goes back to the drawing. The picture is a file like a data sheet: it's exported and imported
with the list.

| Field | What it holds |
|---|---|
| `portViews` | One port picture per side: `{"Back": {"pic": {"name", "asset", "type"}, "crop": [x0, y0, x1, y1], "ar": 4.96, "at", "by"}}`. `pic` is the file (`data` instead of `asset` in a browser-only list); `crop` is the unit's edges as fractions of the picture; `ar` the cropped part's width over its height. |

| Field | What it holds |
|---|---|
| `panels` | A side's panel size when it isn't the product's own: `{"Back": {"w": 142, "h": 27, "mm": true}}` in mm. Typed under the panel (never smaller than what's on it, and nothing on it moves), or set by the page for a side with no size or a big one, or when a socket doesn't fit (then **Use its size** goes back to the real size once there's room). Older sizes without `mm` (8 px steps, or `cols` and `rows`) are only used to move old marks over, then dropped. |

### Connector pictures

Each kind of connector can use a picture made by ChatGPT in place of the built-in drawing, shared by everyone: one
document per kind in the `sprites` collection, `{asset, name, type, at, by}`, with the kind as its id (`hdmi`, `rj45`,
`xlr`, `xlrm` for a male XLR, `c8`, … or `w-<word>` for a connector word with no drawing of its own). A Phoenix block
has one per pins, size and colour: `tb-<size>-<pins>-<colour>`, with `_` for the point and `-2r` for two rows, e.g.
`tb-3_5-3-orange` or `tb-3_5-20-black-2r`. **Connector pictures** (at the top of the page) gives the style prompt once
and a prompt per connector with its real shape, so they can all be made in one ChatGPT chat and match. The prompts
never name a maker, and spell out each connector's shape (which corners are cut, where the tongue sits: a USB-A tongue
fills the top half, a USB-C one is in the middle). `USB-A` and `USB-B` mean USB 2.0 (black tongue); `USB-A (USB 3)` and
`USB-B (USB 3)` have the blue tongue, and USB-B 3.0 its extra section on top. Shapes are spelt
out because ChatGPT gets them wrong when it isn't told. On upload the page
makes a plain white background clear and crops off the empty edges. The picture is shown at the connector's real
proportions; until there is one, the page draws it.

The Phoenix blocks listed are the ones AMX, Biamp and Q-SYS gear uses, the usual power and speaker ones, any block a
product on the list uses, and any added by hand (or every listed size in every colour, with the box ticked):

- **AMX** NetLinx controllers: 3.5 mm green, with 2 pins (power, IR/serial), 4 (AxLink), 5 (RS-232), 6 (I/O), 8 (relays)
  and 10 (RS-232/422/485).
- **Q-SYS** Core 110f: 3-pin 3.5 mm in orange (mic/line in with phantom power), blue (Flex channels) and green (outputs),
  a black 3.5 mm GPIO block in two rows of 10, and 2-pin power and 3-pin RS-232 at 5 mm. Q-SYS uses grey for AES3
  and black for GPIO. Its amplifiers have 3-pin inputs, 8-pin speaker outputs (green) and a 16-pin 3.5 mm GPIO.
- **Biamp**: most products use 5.08 mm for audio in and out; TesiraFORTÉ X uses 3-pin 3.81 mm for audio and 6-pin
  3.81 mm for GPIO. Its expanders' connector colours differ by model.

### Phoenix (Euroblock) blocks

On the port panel a block is shown as the **header** on the device: a surround in its colour, a slot at each end of
the top for the plug's latch, and a pin showing for each in its opening, since the plug may not be there. Its picture is
one per colour (`sprites/hd-<colour>`): a 3-pin header that ChatGPT draws, which the page cuts halfway between its pins
into a left end, the middle pin and a right end when it's uploaded (`cuts`, as fractions of its width, with its size in
`iw` and `ih`), then joins up again for any number of pins (left, a middle for each pin between, right; a row each for
two rows), stretched to the block's real width, with each pin name over its pin. Until a colour has a picture, the page
draws the header itself. The six colours on the list now were made from one green picture, recoloured, so they all
share its cuts.
Its **plug** (the part the wires go into) has a picture per pins, size and colour under Connector pictures, kept for
showing a port in use later: seen from the wire side, a short plain forehead where the screws are (blanked out), then
its row of wire holes (or the page's drawing until there is a picture). Both are as wide as the pins times their
spacing, in the block's colour. The pin names (`pinNames`) are
written over the pins by the page, not on the picture, since they differ from product to product: across when they fit,
otherwise up the page, and under the bottom row of a two-row block. A block turned on its side (like the cards in a
rack processor) keeps its names level, each beside its pin; one turned upside down has them level underneath. On the port panel everything is drawn to scale,
so a block is exactly as wide as its pins; the small pictures under Not placed yet and in the pictures dialog are 3 px
per mm. The sizes in use in AV:

- **3.5 mm**: the usual one for audio and control (mic and line, RS-232, IR, GPIO).
- **3.81 mm**: the inch size (0.15"), common on North American gear. It looks almost the same as 3.5 mm, but they don't
  mate past a few pins, so check the data sheet.
- **5.0 or 5.08 mm**: power (e.g. 24 V or 48 V in) and speaker outputs, including 100 V line. 5.0 and 5.08 mm mate up to
  about 6 pins.
- **7.62 mm**: big amplifier outputs.

Green is the usual colour. Some makers colour-code: Atlona, for one, uses green for signals and orange for power. Black is
common for control, and blue, grey and red exist too. With no size recorded, a block is drawn at 5.08 mm for speakers
and power and 3.5 mm otherwise; with no colour, orange for power, black for control and green otherwise.

## Status

The page works out a status for each product. It isn't stored.

- **Needs checking**: something filled by Claude (or brought across) hasn't been checked
- **Checked**: someone pressed Mark as checked, and nothing is waiting
- **Complete**: every key fact is there, but nobody has checked it
- **Needs ports**: most facts are there, but no ports yet (only for roles that have ports)
- **Draft**: anything else

"Done %" counts the key facts: maker, model, role, system, the four sizes, power source (and PoE class for PoE gear),
the data sheet, price, warranty, the first coverage figure for each coverage group, and ports with all four descriptions.

## Estimates

When the maker doesn't give a figure the room design needs, the page works it out (`ESTIMATES` in `app/index.html`)
and records how in `est`. The builder can use these, knowing they're estimates:

- **Vertical field of view** from the horizontal one, for a 4:3 sensor: `2 × atan(tan(H ÷ 2) × 3 ÷ 4)`. 113° gives 97°.
- **Pickup area** from the pickup radius: a half circle in front of a video bar, camera or wall-mounted unit
  (`π r² ÷ 2`, so 10 m gives 157 m²), and a full circle for anything else, like a ceiling mic.
- **Speaker coverage** of a video bar or anything with its own mics or camera: the same reach as its mics (or camera),
  as the same half or full circle, and 180° for one that faces the room.

Estimates are filled by Fill with Claude, the online look-ups, or **Work out estimates** under Coverage, and kept up to
date when the figure they come from changes. Claude never estimates: it lists what isn't published in `notPublished`,
and the page marks those N/A.

## What each role has

The role decides which parts a product has (`ROLE_PARTS` in `app/index.html`):

| Role | Ports | Power |
| --- | --- | --- |
| Bracket or mount | none | none |
| Patch panel | yes | none |
| Cable or adapter | yes (its ends) | optional |
| Everything else | yes | yes |

A part a role doesn't have is hidden on the page, left out of "Done %" and Needs ports, and Claude isn't asked for it.
Coverage only shows for cameras, mics, speakers and screens. With several roles, the one that needs the most wins.
A bracket's load and the screen sizes it takes go in its limits.
