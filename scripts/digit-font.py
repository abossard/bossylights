# Makes the digits of the display font, each in a cell of the same width (ui/src/kit/fonts/README.md).
# Run from the root of the repository: python3 scripts/digit-font.py   (needs fontTools)
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.iup import iup_delta

FONTS = "ui/src/kit/fonts"
DIGITS = range(ord("0"), ord("9") + 1)
CELL = 0.96  # the width of each digit, as a part of the width of the 0 at the same weight

font = TTFont(f"{FONTS}/BigShouldersDisplay-wght.ttf", recalcTimestamp=False)
# With no GPOS there is no kerning between the digits. With no HVAR the widths come from hmtx and gvar only.
options = subset.Options(layout_features=[], name_IDs=["*"], notdef_outline=True, recalc_timestamp=False)
options.drop_tables += ["GPOS", "GSUB", "GDEF", "HVAR"]
subsetter = subset.Subsetter(options)
subsetter.populate(unicodes=DIGITS)
subsetter.subset(font)
glyf, gvar, hmtx, cmap = font["glyf"], font["gvar"], font["hmtx"], font.getBestCmap()
zero = cmap[DIGITS[0]]


def masters(name):
    """The points of a glyph with its 4 phantom points, at the default and at the peak of each variation (the other variations are 0 there)."""
    base, control = glyf._getCoordinatesAndControls(name, hmtx.metrics)
    deltas = [iup_delta(v.coordinates, base, control[1]) for v in gvar.variations[name]]
    return [list(base)] + [[(x + dx, y + dy) for (x, y), (dx, dy) in zip(base, delta)] for delta in deltas]


cells = [round(CELL * (points[-3][0] - points[-4][0])) for points in masters(zero)]


def centred(points, cell):
    """The outline in the middle of a cell that starts at 0."""
    xs = [x for x, _ in points[:-4]]
    shift = round((cell - min(xs) - max(xs)) / 2)
    (_, left_y), (_, right_y), top, bottom = points[-4:]
    return [(x + shift, y) for x, y in points[:-4]] + [(0, left_y), (cell, right_y), top, bottom]


for name in (cmap[code] for code in DIGITS):
    default, *peaks = [centred(points, cell) for points, cell in zip(masters(name), cells)]
    glyph = glyf[name]
    for i, point in enumerate(default[:-4]):
        glyph.coordinates[i] = point
    glyph.recalcBounds(glyf)
    hmtx[name] = (cells[0], glyph.xMin)
    for variation, peak in zip(gvar.variations[name], peaks):
        variation.coordinates = [(round(x - x0), round(y - y0)) for (x, y), (x0, y0) in zip(peak, default)]

# A name of its own, so that a person and a browser can tell it from the font it is made of.
for record in font["name"].names:
    if record.nameID in (1, 3, 4, 6, 16):
        record.string = record.toUnicode().replace("Big Shoulders", "Big Shoulders Digits").replace("BigShoulders", "BigShouldersDigits")

font.save(f"{FONTS}/BigShouldersDisplay-digits-wght.ttf")
