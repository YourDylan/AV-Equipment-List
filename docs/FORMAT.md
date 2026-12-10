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
| `where` | Screens only: where on the screen the socket is, in the owner's own words, e.g. `"bottom left, facing down"` or `"right side, facing sideways"`. Left and right are **as you look at the front of the screen**, the same way round as the board (not as you look at its back). Typed by people, never by the look-up, and kept when a look-up replaces the ports. Free text on purpose: for routing, a screen's cables run along the bracket's pull-out arms, with slack, to that area, so the rough place and the way the sockets face is all that's needed |
| `pins`, `pitch`, `blockColour`, `blockRows`, `pinNames` | Phoenix (Euroblock), terminal block and speaker terminal sockets only (below): how many pins on one block, the pin spacing (from `blockSizes`, e.g. `3.5 mm`), the plug's colour (from `blockColours`), `blockRows: 2` if its pins are in two rows, and what each pin is for, left to right as you face it (the top row first), short, as printed on the unit, e.g. `["+", "-", "G"]` (`""` for a pin with nothing printed). Left out for other connectors |
| `pos` | Where each socket is on its side's port photo: `{side, on: "pic", x, y}` (and `view`, the photo's key, when it's on another photo of that side, e.g. `"Back 2"`), with `r` (1 to 3, quarter turns clockwise) for one fitted turned, and `s` (`[width, height]` in mm, as its connector picture is drawn, before any turn) for one sized to match its photo rather than the connector's usual size (see Port view). A row with a `count` above 1 has a list, one mark per socket in order (3.1, 3.2…), `null` for one not marked yet. Marks from the old port panels (`on` `panel`, `view`, `drawing` or `photo`) are kept as they were, unused. Changing a port's side drops marks for other sides. |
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

## Schematic block

Each product is drawn as a **schematic block**, made from its ports with nothing to place or draw, so every product
looks the same. Under the ports on the product page:

- **Inputs** (direction In) come in on the left and **outputs** (Out) leave on the right.
- **Two-way** ports (Both, or no direction: network, USB, control, Flex channels) come under a line marked Two-way.
  Each port's sockets stay together, on whichever side is shorter so far, so the block stays balanced.
- **Power** comes last, under its own line: power in on the left, power out on the right. A port is power when it's
  for Power in or out, has a power connector (IEC, DC, GPO, plug lead), or carries only power (PoE doesn't count).
- Each socket is a **pin**: a row with a count gives one per socket, numbered (USB A 1, USB A 2…). An audio Phoenix
  block gives one pin per channel, its pins taken in threes (+ − ⏚), or twos for speakers, when there are at least
  two. Channels are named from a range in the port's name ("Mic in CH5-CH8" gives Mic in 5 to 8), or counted on from
  earlier sockets with the same name.
- A pin's **colour** says what it carries: video, audio, network, USB, control or power (HDBaseT counts as video; GPIO
  with a +12 V pin is control). Its **connector** is written beside it, outside the block (HDMI, RJ45, Phoenix…), and
  an arrow on it points in or out. A key under the block shows the colours used.
- Tap a pin (or press Enter on it) to bring its row into view, lit up. Hovering shows its connector, signals, pin
  names and side.

## Port view

Under the ports there's a tab for each side with ports (a port with no side counts as the back), then **Schematic**.
The schematic shows first until a side has a picture.

**Screens** don't need a photo. A screen's side with no photo is drawn from its ports: a small panel for each place
its ports are (each port's **Where on the screen**, the same words typed in any case are one place), with the place
written over it and its sockets in a row in the port list's order, each its connector's real size and numbered like
the table. Ports that don't say where yet come last, under "Where not given yet". It isn't to scale with the screen.
A tap on a socket shows its row. For % done, a screen's socket counts as placed when its port says where it is (or it's
marked on a photo). A photo can still be added; then that side is drawn from the photo as usual.

A side's tab shows that side **drawn**, the same way for every product: a plain panel the side's size, with each
marked socket's connector picture (see Connector pictures) at its mark, at its real size (rectangular ones stretched to
it exactly; round ones, like jacks and XLRs, keep their shape). Terminal blocks are joined up
from their colour's header picture, one pin at a time, with a thin line between groups of pins, inside the dark
opening only (the header picture's `open`, its top and bottom as fractions): each channel's
`+ - ⏚` on an audio block (`+ -` for speakers), or a pattern its pin names repeat (`TX RX ⏚ TX RX ⏚`). The drawing comes from a **port photo** of that side: your own
straight-on photo, used to mark where each socket is. **Add a photo** takes it, cropped like a document scanner: a
circle on each corner of the unit (found by itself on a plain background), dragged onto the unit's real corners with a
magnifier showing exactly where, or all four moved together by dragging inside. **Use this** straightens the photo
between the four corners into a level rectangle (so a photo that's a bit tilted or taken at a slight angle comes out
square-on) and keeps it, with the photo as taken, so **Crop** can be done again. Over the figure, **Drawing**, **Photo** and **Overlay** (the drawing, faded, over the photo)
switch what's shown, so you can check every socket sits on its real one.

The panel's size is the side's height (from the product's size; its depth for the top and bottom) times the cropped
photo's shape, so a rack unit photographed without its ears comes out right. With no height it uses the width, and with
neither the photo is shown, with a note to add the size. When the front or back drawn from the height comes out more
than about 12% off the product's width (a rack unit without its ears aside), the port view says the photo and the size
don't agree, since every socket then looks the wrong size; when the photo fits the depth instead, it offers **Swap
height and depth** (the old builder's parts often have them swapped).

**Getting the sizes right**, in this order:

1. **The product's size** from the maker's data sheet, as installed: width, height and depth in mm. Everything is
   scaled from it.
2. **The crop** right on the unit's edges (not its feet's shadow, not a box round it). If the size warning shows,
   one of these two is wrong: fix it before touching any socket.
3. **Just the ports?** On a long unit (a video bar) the drawing can be just the port area. Take the photo with the
   whole unit in it and put the green corners on the unit's ends as usual, then press **Ports in a smaller area**: an
   orange box appears, to drag onto the port area's corners (**Move the unit's corners** and **Move the port area**
   switch between them; **Whole side** takes the orange box away). **Use this** keeps just the port area, and works out
   its size from the unit's width over the green box's longer side, the same mm a pixel down as across, so there's
   nothing to measure. Only the green box's ends matter: a bar's ends are rounded, so its bottom corners often sit in
   from its top ones, and that isn't taken as the photo's angle. Take the photo straight on. The port view
   then says "Port area only: W x H mm, from the unit's width", with **Change the boxes**. For a close-up with the
   unit's ends out of the photo, crop to the port area's edges and give it a size instead: **Port area size** (under
   the photo, or offered by the size warning) takes its width across in mm, measured on a real unit or read off the
   maker's drawing, or use **Scale from this** (below). **Whole side** there goes back to the product's size, and
   cropping the same photo again keeps the scale.
   **Ports on a bay's walls?** Some bars (the Yealink A50, Logitech Rally Bar) have their ports on the side walls of a
   bay in the back, facing each other, so no photo of the back shows them straight on. Keep the back's own photo, then
   press **Another photo of the back** under it for each wall: crop it to the wall, give it a **Name** ("bay, left
   wall") and **Set its width** (or Scale from this). Each gets its own tab, "Back (bay, left wall)", and its ports are
   still on the back for everything else. Mark them asks for every socket of the back not marked on any of its photos:
   Skip the ones on another photo. A socket marked on the wrong photo moves with **Move to** in Move ports.
4. **Each socket** is drawn at its connector's real size (an RJ45 with its lights is 16 x 13.2 mm). If the photo shows one bigger (a cut-out or a bezel round it,
   or a maker's drawing that draws small sockets larger than life), drag the dot on its corner in **Move ports** until
   it covers the photo's, then pick the rest of that kind and press **Same size**. **Usual size** goes back.
   **Scale from this** does the opposite: it keeps the socket its real size and rescales the whole panel to fit, so a
   standard socket fitted to the photo (an HDMI is best; two or more are averaged) sets the scale. Any other socket's
   own size on that side scales with it, so nothing moves on screen.

Each port on that side gets a **numbered callout** outside the unit, above it for sockets in the top half and below for
the bottom half, with a thin line to the near edge of its socket. A port's sockets share its number: a stack of them
(one above another) gets one line to the stack's near edge, stacks a few mm apart share a callout with a line to each,
and stacks further apart get a callout each. Tapping a socket, a callout or a table row brings its row into view. Under
it, a **table** of that side's ports, numbered the same: name (with how many), connector, what it's for and the pin
names. All the words come from the port list, so every product looks the same, like a maker's connector-panel page.

**Marking**: each socket's mark is its centre on the photo. **Mark them** shows the photo and asks for each socket not
marked yet, by name ("Tap HDMI in 2"), one tap each (**Skip**, **Done**). **Move ports** lets sockets be dragged
(nowhere else, so scrolling on a phone can't move one), drawn at least 3 px a mm so they're big enough to grab, and a
figure scrolled sideways stays where it is while you work. A drag follows your finger anywhere (past the panel's
edge the socket stops at the edge), scrolls a wide figure when held near its side, and nothing redraws the view until
it's let go: not a save coming back from the shared list, nor a phone's toolbar showing or hiding. Where two sockets'
edges overlap, the one whose centre is nearer your finger is the one picked. A tapped socket can be turned a quarter turn (**Rotate**)
and resized by dragging the dot on its corner (about its centre, to 0.1 mm; a round socket keeps its shape) to match
the photo; **Usual size** goes back to the connector's own size. On a computer the arrow keys nudge it 0.5 mm (2 mm
with Shift). **Pick several** lets taps pick (and unpick) a group: **Same height** levels their centres, **Same
column** puts them one above another, **Space evenly** (three or more) keeps the outer two where they are and makes the
gaps between the sockets' edges equal, across or down, whichever way they're spread, and **Same size** (all one kind of
connector) gives them the size of the first one picked. Rotate, the arrow keys and drags then work on the whole group. Sockets
not marked are tagged in the table, and not drawn. A socket fitted turned (an upright power inlet, the lower of two
stacked network sockets) has `r` in its mark, quarter turns clockwise from the way its connector picture is drawn.
Claude marks a product's sockets from its photo, turns included, when asked. A few mm out is fine: the marks are for
knowing where each socket is (for routing cables), not for measuring. Under the table, **Photo: Replace**, **Crop** and
**Remove** (which keeps the marks, for a new photo of the same side). A new photo cropped to the unit's edges keeps
the marks where they were on the unit, so Overlay shows at once what needs moving. Port photos go with the list
when it's exported.

| Field | What it holds |
|---|---|
| `portViews` | One port photo per side: `{"Back": {"pic": {"name", "asset", "type"}, "crop": [x0, y0, x1, y1], "ar": 4.96, "src": {"pic", "quad": [[x, y] × 4]}, "at", "by"}}`. `pic` is the file (`data` instead of `asset` in a browser-only list): the unit, straightened; `crop` is the unit's edges as fractions of it (`[0, 0, 1, 1]` once straightened; older photos have a box round the unit); `ar` the cropped part's width over its height; `w`, when the photo is cropped to just the port area, its width across in mm (it then sets the scale, not the product's size); `src.area`, when that crop was made with a second box inside the unit's, the port area's four corners on the photo as taken (`w` is then worked out from them and the product's width, and `ar` is the port area's shape in the photo). `src` is the photo as taken and the unit's four corners on it (top-left, top-right, bottom-right, bottom-left, as fractions), to crop again. A side can also have more photos, keyed `"Back 2"`, `"Back 3"`…, for ports that can't be photographed straight on with the rest (the walls of a bay in a video bar's back): each the same shape, with `name` (`"bay, left wall"`) and `w` (its width across in mm; until it's set, it's drawn from the product's height). Their ports are still on that side. |
| `panels` | Kept from the old port panels, unused: a side's panel size. |

A mark on a picture is `{side, on: "pic", x, y}`: fractions across and down the cropped picture, from its top-left.
On another photo of the side, it also has `view`, that photo's key: `{side: "Back", view: "Back 2", on: "pic", x, y}`.
Times the side's size (width × height for the back), that's the socket's centre in mm.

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

The set now on the page is **line drawings**: one ChatGPT sheet of 30 sockets (dark grey outlines, white fills, the
only colour a light blue USB 3 tongue and a block's tinted body), cut into one picture each, with the lines thinned or
thickened so they come out the same weight (about 0.5 mm) at each socket's real size. The style prompt asks for the
same look, so new ones match.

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

A block's picture (under Connector pictures) is the **header** on the device: a surround in its colour, a slot at each
end of the top for the plug's latch, and a pin showing for each in its opening. Its picture is
one per colour (`sprites/hd-<colour>`): a 3-pin header that ChatGPT draws, which the page cuts halfway between its pins
into a left end, the middle pin and a right end when it's uploaded (`cuts`, as fractions of its width, with its size in
`iw` and `ih`), then joins up again for any number of pins (left, a middle for each pin between, right; a row each for
two rows), stretched to the block's real width. Until a colour has a picture, the page
draws the header itself. The six colours on the list now are one line drawing with its body tinted each colour (only
its white parts take the tint, so the outline stays grey; black is a dark grey body with a darker opening), so they all
share its cuts. Each piece runs a little past its end, under the next one, so no seam shows between pins.
Its **plug** (the part the wires go into) has a picture per pins, size and colour under Connector pictures, kept for
showing a port in use later: seen from the wire side, a short plain forehead where the screws are (blanked out), then
its row of wire holes (or the page's drawing until there is a picture). Both are as wide as the pins times their
spacing, in the block's colour, and 3 px per mm in the pictures dialog. The pin names (`pinNames`) aren't on the
picture, since they differ from product to product: they're on the port's row, and shown on its schematic pin. The
sizes in use in AV:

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
the data sheet, price, warranty, the first coverage figure for each coverage group, and the ports as three: there are
ports; every row has its connector, signals, direction, what it's for and its side; and every socket is marked on a
photo of its side (not for a cable or adapter). The Ports section says what's left ("To finish the ports: a side on
rows 3 and 4; 5 sockets to mark on a photo").

Picking a connector fills in its usual signals, direction and purpose when the row's are empty, and only the obvious
ones (`CON_FILL` in `app/index.html`): DC barrel gives DC power, In, Power in; an RJ45 Network, Both; an HDMI only its
signal, since it could be in or out. Nothing already there is changed.

**Fill with Claude reads the port photos** as well as the data sheet, photos first: they show the unit as it really
is. Claude lists the sockets as they are on them and says where each one is (`at`: one `{view, x, y}` per socket, the
photo's key and its centre as fractions across and down). Sockets nobody has marked yet get those marks (one that's
marked is never moved), and the port is flagged to check. Where a photo and the data sheet disagree, it goes by the
photo, says so in the port's note, and lists it (`photoVsSheet`) in what it reports.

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

## To discuss before building the full software (not rules yet)

Ideas the owner wants to talk through with whoever programs the full software (Fable, or anyone else) before
anything is decided. They're notes, not rules: bring each one up, give your own recommendation, and agree it with the
owner first.

### Cable routing: exact ports only on the board

- **The idea:** only cables between parts on the board (or in a rack) need routing that follows each port's real
  position. Everything out in the room (video bars, screens, cameras, mics, table boxes) gets its cables as one bundle
  from the board to the product's port area, because that's how they're run on site.
- **What the owner has said:** a board always sits behind a screen, and every screen has a board behind it.
- **What the data already has:** each socket's side and position on its port photo (`pos`: `x`, `y` as fractions of
  the cropped photo, `view` for an extra photo of a side), and each photo's size in mm (the product's size, or
  `portViews[side].w` for a port-area crop). A bundle's entry point could be the middle of a side's marked sockets.
- **Gaps to know about:** a port-area crop measures from that area, not the whole side (its place on the unit can be
  worked out from `src.quad` and `src.area`); an extra photo of a side (a bay's wall) doesn't record where on the side
  it is; nothing records how deep a socket sits.
- **Screens:** they have no port photos. Each screen port has `where`, the owner's words for where it is on the
  screen ("bottom left, facing down"). The screen's bundle runs from the board along the bracket's pull-out arms, with
  slack, to that area, then to each socket. Reading those words into a rough spot (a corner or edge of the screen's
  back, and which way the sockets face) is the routing code's job.
- **Meanwhile:** marks on room products only need to be roughly right (the right photo, about the right spot). Exact
  sizes and Scale from this matter most for parts that go on the board.
