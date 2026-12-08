# The logo as drawn

`fatalli-logo.webp` is the artwork itself: the mark above the word, on a
transparent ground, 1125 x 840.

Everything in `library-frontend/public/brand/` is cut from this file by
`tools/make_brand_assets.py` and should not be edited by hand — hand-editing
one of them means the next run of the script silently throws the edit away.

To change the logo, replace this file and run:

    python tools/make_brand_assets.py tools/brand-source/fatalli-logo.webp

The script finds the two halves by looking for the run of transparent rows
between them, so a redraw with the mark and the word at different heights
needs MARK_BOX and WORD_BOX in the script adjusting. It will tell you the size
of everything it writes.

One known blemish in the current file: a 2x2px speck of green at (874, 675),
just below the "i", left over from the export. It falls outside every crop the
script takes, so it reaches nothing — but it is there if the file is ever used
whole.
