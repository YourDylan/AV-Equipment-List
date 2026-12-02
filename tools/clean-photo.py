#!/usr/bin/env python3
"""Clean a port photo before it's marked: level it, crop it to the unit with a little white space round it, and make
the background plain white. Prints what it did as JSON, with the unit's crop (fractions of the cleaned picture) and its
shape, ready for the product's portViews, and any warnings (taken at an angle, cut off, too small, not a plain
background).

    python3 tools/clean-photo.py photo.jpg cleaned.jpg [--margin 0.03]

Needs Pillow and numpy (pip install pillow numpy). It only straightens, crops and whitens the background: it never
redraws or changes anything on the unit.
"""
import json
import sys

import numpy as np
from PIL import Image, ImageDraw


def background(a):
    """The background colour: the median of a thin frame round the picture."""
    h, w, _ = a.shape
    t = max(2, int(min(h, w) * .02))
    frame = np.concatenate([a[:t].reshape(-1, 3), a[-t:].reshape(-1, 3), a[:, :t].reshape(-1, 3), a[:, -t:].reshape(-1, 3)])
    return np.median(frame, 0), float(np.mean(np.abs(frame - np.median(frame, 0)).sum(1)))


def unit_mask(a, bg):
    return np.abs(a - bg).sum(2) > 60


def box(m):
    """The unit's box: rows and columns where enough of the picture isn't background."""
    h, w = m.shape
    rows = np.where(m.sum(1) > w * .08)[0]
    cols = np.where(m.sum(0) > h * .05)[0]
    if not len(rows) or not len(cols):
        return None
    return int(cols[0]), int(rows[0]), int(cols[-1]) + 1, int(rows[-1]) + 1


def edge_slope(m, x0, x1, top):
    """The slope of the unit's top (or bottom) edge, from where it starts in each column across the middle."""
    xs, ys = [], []
    for x in range(x0 + (x1 - x0) // 10, x1 - (x1 - x0) // 10, max(1, (x1 - x0) // 200)):
        c = np.where(m[:, x])[0]
        if len(c):
            xs.append(x)
            ys.append(c[0] if top else c[-1])
    if len(xs) < 10:
        return 0.0
    xs, ys = np.array(xs, float), np.array(ys, float)
    for _ in range(3):   # fit, drop the columns furthest off (sockets and screws near the edge), fit again
        k, b = np.polyfit(xs, ys, 1)
        r = np.abs(ys - (k * xs + b))
        keep = r <= max(1.5, np.percentile(r, 70))
        xs, ys = xs[keep], ys[keep]
    return float(np.polyfit(xs, ys, 1)[0])


def side_slope(m, y0, y1, left):
    ys, xs = [], []
    for y in range(y0 + (y1 - y0) // 5, y1 - (y1 - y0) // 5, max(1, (y1 - y0) // 60)):
        r = np.where(m[y])[0]
        if len(r):
            ys.append(y)
            xs.append(r[0] if left else r[-1])
    if len(ys) < 6:
        return 0.0
    return float(np.polyfit(np.array(ys, float), np.array(xs, float), 1)[0])


def clean(src, dst, margin=.03):
    im = Image.open(src).convert('RGB')
    a = np.asarray(im).astype(float)
    bg, noise = background(a)
    warn = []
    if noise > 45:
        warn.append('the background isn\'t plain: take it on a plain sheet or wall, or the crop may be off')
    m = unit_mask(a, bg)
    b = box(m)
    if not b:
        return {'ok': False, 'warnings': ['couldn\'t find the unit on its background']}
    x0, y0, x1, y1 = b
    h, w = m.shape
    if x0 <= 1 or y0 <= 1 or x1 >= w - 1 or y1 >= h - 1:
        warn.append('the unit runs off the edge of the photo: some of it may be cut off')
    k = (edge_slope(m, x0, x1, True) + edge_slope(m, x0, x1, False)) / 2
    angle = float(np.degrees(np.arctan(k)))
    if abs(angle) > .15:
        im = im.rotate(angle, resample=Image.BICUBIC, expand=True, fillcolor=tuple(int(v) for v in bg))
        a = np.asarray(im).astype(float)
        m = unit_mask(a, bg)
        x0, y0, x1, y1 = box(m)
    # taken at an angle: the top and bottom edges, or the two ends, aren't parallel
    top, bot = edge_slope(m, x0, x1, True), edge_slope(m, x0, x1, False)
    lft, rgt = side_slope(m, y0, y1, True), side_slope(m, y0, y1, False)
    if abs(np.degrees(np.arctan(top) - np.arctan(bot))) > .6 or abs(np.degrees(np.arctan(lft) - np.arctan(rgt))) > 2:
        warn.append('it looks taken at an angle (its edges aren\'t parallel): marks will be a little out; a straight-on photo is better')
    uw, uh = x1 - x0, y1 - y0
    if uw < 1000:
        warn.append(f'the unit is only {uw} pixels across: small sockets may be hard to make out')
    mg = int(round(uw * margin))
    out = Image.new('RGB', (uw + 2 * mg, uh + 2 * mg), tuple(int(v) for v in bg))
    out.paste(im.crop((x0, y0, x1, y1)), (mg, mg))
    W, H = out.size
    # the background to plain white: flood in from the edges, as far as it stays near the background colour
    for xy in [(0, 0), (W - 1, 0), (0, H - 1), (W - 1, H - 1), (W // 2, 0), (W // 2, H - 1), (0, H // 2), (W - 1, H // 2)]:
        if np.abs(np.asarray(out.getpixel(xy), float) - bg).sum() < 60:
            ImageDraw.floodfill(out, xy, (255, 255, 255), thresh=40)
    out.save(dst, quality=92)
    crop = [round(mg / W, 4), round(mg / H, 4), round((mg + uw) / W, 4), round((mg + uh) / H, 4)]
    return {'ok': True, 'out': dst, 'size': [W, H], 'levelled': round(angle, 2) if abs(angle) > .15 else 0,
            'crop': crop, 'ar': round(uw / uh, 3), 'warnings': warn}


if __name__ == '__main__':
    args = sys.argv[1:]
    mg = .03
    if '--margin' in args:
        i = args.index('--margin')
        mg = float(args[i + 1])
        del args[i:i + 2]
    if len(args) != 2:
        sys.exit(__doc__)
    print(json.dumps(clean(args[0], args[1], mg)))
