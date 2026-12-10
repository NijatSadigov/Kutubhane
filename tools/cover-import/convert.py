"""Turn a folder of downloaded book covers into web-sized WebP files.

Covers arrive as whatever the source site served — jpg, jfif, png, webp, avif,
and in at least one case a .jpg that is really a PNG. Pillow sniffs the real
format, so the extension is ignored. Output is uniform: RGB WebP, no bigger
than the catalogue can use.

Run it from outside the image folder and pass that folder as an argument. The
images were downloaded from the internet, so nothing here imports from their
directory and no filename from it is used as a path to write to.

    python tools/cover-import/convert.py <src-dir> <out-dir> [manifest.csv]

The manifest, if given, maps filename -> call_no and is used only to name the
output; conversion does not depend on it.
"""
import csv
import io
import os
import sys

from PIL import Image, ImageChops, ImageOps

# The catalogue card draws a cover at roughly 200px wide and the book page at
# about twice that, so 400 wide is the largest size anything actually renders.
# A school's connection has to carry 140 of these.
TARGET_W = 400
TARGET_H = 600
QUALITY = 82

# Only trim a border if it is worth trimming. A cover that is genuinely a
# picture on a white field (Qaraca qız) must not be shaved; one that is a small
# JPEG floating in a white canvas (the second Delfin) must be.
TRIM_IF_SMALLER_THAN = 0.92


def trim_border(im):
    """Crop a uniform border, if there is a real one. Returns (image, trimmed)."""
    rgb = im.convert('RGB')
    # The border colour is whatever sits in the corners; sampling one pixel is
    # enough because a border that is not uniform is not a border.
    bg = Image.new('RGB', rgb.size, rgb.getpixel((0, 0)))
    diff = ImageChops.difference(rgb, bg)
    # A little slack, so JPEG ringing along the edge does not read as content.
    bbox = ImageChops.add(diff, diff, 2.0, -24).getbbox()
    if not bbox:
        return im, False
    area = (bbox[2] - bbox[0]) * (bbox[3] - bbox[1])
    if area >= rgb.width * rgb.height * TRIM_IF_SMALLER_THAN:
        return im, False
    return im.crop(bbox), True


def convert_one(path):
    with Image.open(path) as im:
        im.load()
        # Phone and scanner images carry rotation in EXIF rather than pixels.
        im = ImageOps.exif_transpose(im)
        im, trimmed = trim_border(im)
        before = im.size
        # Flatten any transparency onto white before dropping the alpha, so a
        # transparent PNG does not come out with a black background.
        if im.mode in ('RGBA', 'LA', 'P'):
            im = im.convert('RGBA')
            flat = Image.new('RGB', im.size, (255, 255, 255))
            flat.paste(im, mask=im.split()[-1])
            im = flat
        else:
            im = im.convert('RGB')
        # Never upscale: two of these are only 180px wide and blowing them up
        # just makes the blur bigger.
        if im.width > TARGET_W or im.height > TARGET_H:
            im.thumbnail((TARGET_W, TARGET_H), Image.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, 'WEBP', quality=QUALITY, method=6)
        return buf.getvalue(), before, im.size, trimmed


def main():
    src, out = sys.argv[1], sys.argv[2]
    manifest = sys.argv[3] if len(sys.argv) > 3 else None

    by_file = {}
    if manifest:
        for row in csv.DictReader(io.open(manifest, encoding='utf-8')):
            by_file[row['filename']] = row

    os.makedirs(out, exist_ok=True)
    rows = []
    for name in sorted(os.listdir(src)):
        path = os.path.join(src, name)
        if not os.path.isfile(path):
            continue
        try:
            data, before, after, trimmed = convert_one(path)
        except Exception as exc:                              # noqa: BLE001
            print(f'FAILED {name}: {exc}')
            continue
        # The output name is ours, not the source's: ASCII, lowercase, no
        # spaces, so it survives a URL and a shell without quoting. The call
        # number is the best name there is — it says which book this belongs to
        # without anyone having to read Azerbaijani, and a source name like
        # "Ağ_Zanbaqlar_Ölkəsində.jpg" otherwise mangles down to "a-_zanbaqlar_-lk-sind".
        stem = by_file.get(name, {}).get('call_no') or os.path.splitext(name)[0]
        safe = ''.join(c if (c.isascii() and (c.isalnum() or c in '-_')) else '-'
                       for c in stem).strip('-').lower() or 'cover'
        dest = os.path.join(out, safe + '.webp')
        with open(dest, 'wb') as fh:
            fh.write(data)
        rows.append({
            'source': name, 'output': safe + '.webp',
            'from': f'{before[0]}x{before[1]}', 'to': f'{after[0]}x{after[1]}',
            'kb': round(len(data) / 1024, 1), 'trimmed': 'yes' if trimmed else '',
            'call_no': by_file.get(name, {}).get('call_no', ''),
        })

    w = max(len(r['source']) for r in rows)
    total = 0.0
    for r in rows:
        total += r['kb']
        print(f"{r['source']:<{w}}  {r['from']:>9} -> {r['to']:<9} "
              f"{r['kb']:>6.1f}K {r['trimmed']}")
    print(f'\n{len(rows)} files, {total / 1024:.2f} MB total')


if __name__ == '__main__':
    main()
