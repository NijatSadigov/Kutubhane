"""Inline the screenshots into the design reference so it travels as one file.

docs/design/current-design.html is meant to be attached to a design
conversation. A file with six <img src="screens/..."> relative paths arrives
there as a file with six broken images, so the build step replaces each
IMG:<name> placeholder with a base64 data URI.

    python -P tools/design/build-reference.py

Run from the repo root. Writes docs/design/current-design.html from
docs/design/current-design.src.html; edit the .src.html, never the output.
"""
import base64
import io
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, 'docs', 'design', 'current-design.src.html')
OUT = os.path.join(ROOT, 'docs', 'design', 'current-design.html')
SHOTS = os.path.join(ROOT, 'docs', 'design', 'screens')

MIME = {'.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp'}


def main():
    source = io.open(SRC, encoding='utf-8', newline='').read()
    missing = []

    def inline(match):
        name = match.group(1)
        path = os.path.join(SHOTS, name)
        if not os.path.exists(path):
            missing.append(name)
            return match.group(0)
        mime = MIME.get(os.path.splitext(name)[1].lower(), 'application/octet-stream')
        with open(path, 'rb') as fh:
            return f'data:{mime};base64,' + base64.b64encode(fh.read()).decode()

    built, count = re.subn(r'IMG:([0-9A-Za-z._\-]+)', inline, source)

    if missing:
        # Refuse rather than ship an attachment with broken images in it, which
        # is exactly the failure this script exists to prevent.
        print('missing from docs/design/screens: ' + ', '.join(sorted(set(missing))), file=sys.stderr)
        return 1

    io.open(OUT, 'w', encoding='utf-8', newline='\n').write(built)
    print(f'{count} image(s) inlined -> {os.path.relpath(OUT, ROOT)}, '
          f'{os.path.getsize(OUT) / 1024:.0f} KB')
    return 0


if __name__ == '__main__':
    sys.exit(main())
