"""Cut the Fatalli logo into the pieces the app actually needs.

The logo as drawn is one vertical lockup: the mark (an open book with a bird
rising out of it) above the word "Fatalli". A web app needs it in several
other shapes — a 36px mark beside a horizontal wordmark in a header, a white
version for the navy staff sidebar, a square icon for a browser tab — and
every one of those is a crop or a recolour of the same artwork rather than a
redraw.

Keeping it as a script rather than doing it once by hand means a new logo is
one command, not an afternoon of re-cropping.

    python tools/make_brand_assets.py path/to/logo.webp

Writes into library-frontend/public/brand/.
"""

import argparse
import os
import sys

try:
    from PIL import Image
except ImportError:
    sys.exit("needs Pillow:  pip install Pillow")


# Where the two halves sit in the artwork. Found by looking for a run of fully
# transparent rows between them rather than by eye: there is a clean 14px gap
# at y=444..457, and anything measured from a screenshot would be a pixel or
# two out and show as a wobble when the mark and the word are set side by side.
MARK_BOX = (333, 103, 792, 444)
WORD_BOX = (250, 458, 901, 620)
FULL_BOX = (250, 103, 901, 620)

# The palette, sampled from the artwork itself.
NAVY = (0x0E, 0x31, 0x59)
TEAL = (0x39, 0x7D, 0x7D)
BLUE = (0x1B, 0x4D, 0x6A)
LEAF = (0x77, 0xA6, 0x59)
MOSS = (0x44, 0x77, 0x38)
AMBER = (0xF4, 0x91, 0x35)

# What each becomes on the navy sidebar. The word is not simply turned white:
# the navy half becomes white and the teal half a pale teal, so the two-tone
# split that the logo is built around survives on a dark background instead of
# flattening into one slab of white.
ON_DARK = {
    NAVY: (0xFF, 0xFF, 0xFF),
    TEAL: (0x8F, 0xCF, 0xCF),
    BLUE: (0xBF, 0xD9, 0xE6),
    LEAF: (0xA8, 0xD1, 0x8B),
    MOSS: (0x86, 0xB8, 0x70),
    AMBER: (0xF9, 0xA8, 0x57),
}


def recolour(img, mapping):
    """Map every pixel to the nearest key colour's replacement.

    Nearest-colour rather than exact-match because the artwork is anti-aliased:
    the edge of a letter is a blend, and an exact match would recolour the
    solid middle of each stroke and leave a fringe of the old colour around it.
    Alpha is carried through untouched, which is what keeps the edges smooth.
    """
    img = img.convert("RGBA")
    keys = list(mapping)
    out = img.copy()
    px = out.load()
    w, h = out.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            best = min(keys, key=lambda k: (k[0] - r) ** 2 + (k[1] - g) ** 2 + (k[2] - b) ** 2)
            nr, ng, nb = mapping[best]
            px[x, y] = (nr, ng, nb, a)
    return out


def square(img, size, pad=0.06, tile=None, radius=0.22):
    """Centre a landscape mark in a square, optionally on a rounded tile.

    The mark is wider than it is tall, so a square icon needs it centred with
    air around it; dropped straight into a square it would touch two edges and
    float away from the other two.
    """
    from PIL import ImageDraw

    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    if tile:
        mask = Image.new("L", (size * 4, size * 4), 0)
        ImageDraw.Draw(mask).rounded_rectangle(
            (0, 0, size * 4 - 1, size * 4 - 1), radius=int(size * 4 * radius), fill=255
        )
        plate = Image.new("RGBA", (size, size), tile)
        plate.putalpha(mask.resize((size, size), Image.LANCZOS))
        canvas = Image.alpha_composite(canvas, plate)

    inner = int(size * (1 - 2 * pad))
    w, h = img.size
    scale = min(inner / w, inner / h)
    art = img.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.LANCZOS)
    canvas.alpha_composite(art, ((size - art.width) // 2, (size - art.height) // 2))
    return canvas


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("source", help="the logo as drawn, with a transparent background")
    ap.add_argument("--out", default="library-frontend/public/brand")
    args = ap.parse_args()

    logo = Image.open(args.source).convert("RGBA")
    if logo.getchannel("A").getextrema()[0] == 255:
        sys.exit("that logo has no transparency — it would show as a white box on the sidebar")

    os.makedirs(args.out, exist_ok=True)
    mark = logo.crop(MARK_BOX)
    word = logo.crop(WORD_BOX)
    full = logo.crop(FULL_BOX)

    written = []

    def save(img, name):
        path = os.path.join(args.out, name)
        if name.endswith(".webp"):
            img.save(path, quality=92, method=6)
        else:
            img.save(path, optimize=True)
        written.append((name, img.size, os.path.getsize(path)))

    # WebP for the artwork: flat colour with a soft alpha edge is the case it
    # is best at, and these come out around a third of the PNG for no visible
    # difference. The icons below stay PNG — a browser tab will not take a
    # WebP favicon.
    save(mark, "mark.webp")
    save(word, "wordmark.webp")
    save(full, "lockup.webp")
    save(recolour(mark, ON_DARK), "mark-light.webp")
    save(recolour(word, ON_DARK), "wordmark-light.webp")

    # Tab and home-screen icons. On a white tile, because the mark is navy and
    # dark green: on a transparent ground it disappears into a dark tab strip.
    for size in (32, 180, 192, 512):
        save(square(mark, size, tile=(255, 255, 255, 255)), "icon-%d.png" % size)

    width = max(len(n) for n, _, _ in written)
    for name, (w, h) in [(n, s) for n, s, _ in written]:
        size = dict((n, b) for n, _, b in written)[name]
        print("  %-*s  %4d x %-4d  %5.1f KB" % (width, name, w, h, size / 1024))
    print("\n%d files in %s" % (len(written), args.out))


if __name__ == "__main__":
    main()
