"""Turn a librarian's spreadsheet into the books file cmd/seeddemo reads.

    python tools/xlsx_to_books.py kitablar.xlsx tools/demo-books.json
    python tools/xlsx_to_books.py kitablar.xlsx tools/demo-books.json --sheet "Kataloq"

It does not care what the columns are called. Nobody keeps a catalogue in the
column order a program would like, and asking a librarian to rename their
headers before an import is how an import gets done by hand instead. So the
headers are matched against the spellings below — Azerbaijani, Turkish and
English, with the Azerbaijani letters folded, so "Səhifə sayı", "Sayfa Sayısı"
and "Pages" all land on page_count.

It also finds the header row rather than assuming it is the first one, because
a real spreadsheet starts with a merged title cell and a blank line.

Anything it could not place is printed, with a sample of what was in it, so a
column that matters is noticed now rather than after the seeding.

Only `title` is required. A row without one cannot be catalogued — see the
comment at catalog.ErrNoTitle — and is reported by row number and left out.

Three things it does that are more than copying cells across, each because a
real catalogue turned up needing it, and each reported when it fires:

  * Columns a librarian keeps but the database has no field for — the year
    group a book is bought for, the series it belongs to — are written into
    the holding's notes rather than dropped. See EXTRA_HEADERS.

  * A genre cell holding several ("Hekayə, Uşaq ədəbiyyatı") is split: the
    first is the genre, the second the topic. They are different columns in
    the catalogue and a librarian filling one cell means both.

  * An ISBN that two rows share is removed from both. The catalogue treats an
    ISBN as a hard identifier, so leaving it would quietly file three
    different books as three copies of one — which is the kind of thing that
    is only noticed from the stage.
"""
import argparse
import collections
import io
import json
import re
import sys
import unicodedata

try:
    import openpyxl
except ImportError:
    sys.exit("openpyxl is not installed:  pip install openpyxl")

# Azerbaijani and Turkish letters folded to ASCII, so a header only has to be
# recognised in one spelling. Every key is one character: a capital İ lowercases
# to "i" followed by a combining dot above, which is two, and str.maketrans
# refuses it — so the dot is stripped by the NFD pass in norm() instead of
# being listed here.
FOLD = str.maketrans({
    "ə": "e", "ğ": "g", "ı": "i", "ö": "o", "ş": "s",
    "ü": "u", "ç": "c", "â": "a", "î": "i", "û": "u",
})


def norm(text):
    """A header reduced to the form the table below is keyed by."""
    if text is None:
        return ""
    s = str(text).strip().lower().translate(FOLD)
    # Decompose, then drop the combining marks. This is what catches the dot
    # left behind by lowercasing İ, and any other accent not in the table.
    s = "".join(c for c in unicodedata.normalize("NFD", s) if not unicodedata.combining(c))
    s = re.sub(r"[^a-z0-9]+", " ", s)
    return " ".join(s.split())


# field -> the header spellings that mean it. Order matters only in that a
# longer, more specific phrase should come before the word it contains.
HEADERS = {
    "title": [
        "kitabin adi", "kitab adi", "kitabin basligi", "basliq", "baslik",
        "ad", "adi", "title", "book title", "book name", "name", "kitap adi",
    ],
    "author": ["muellif", "muellifi", "author", "authors", "yazar", "yazari", "muellif adi"],
    "publisher": ["nesriyyat", "nesriyyati", "nasir", "publisher", "yayinevi", "yayin evi"],
    "isbn": ["isbn", "isbn 13", "isbn13", "isbn 10", "isbn10"],
    "call_no": [
        "sifr", "sifri", "call no", "call number", "callno", "kod", "kodu",
        "ref kodu", "yer", "yeri", "inventar", "inventar nomresi", "shelf mark",
    ],
    "language": ["dil", "dili", "language", "lang"],
    "cefr_level": ["cefr", "cefr seviyyesi", "seviyye", "seviyyesi", "level", "cefr level", "seviye"],
    "publication_year": [
        "nesr ili", "cap ili", "il", "ili", "year", "publication year",
        "published", "yil", "basim yili", "tarix",
    ],
    "edition": ["nesr", "nesri", "edition", "basim", "nese"],
    "page_count": [
        "sehife sayi", "sehife", "sehifesi", "sehife say", "pages", "page count",
        "page", "sayfa sayisi", "sayfa", "hecm",
    ],
    "genre": ["janr", "janri", "genre", "nov", "novu", "kateqoriya", "kategori", "tur"],
    "topic": ["movzu", "movzusu", "topic", "subject", "konu", "mevzu"],
    "copies": [
        "nusxe sayi", "nusxe", "nusxesi", "say", "sayi", "copies", "copy count",
        "quantity", "qty", "miqdar", "eded", "adet", "stok", "nusxe say",
    ],
    "description": [
        "tesvir", "haqqinda", "annotasiya", "description", "summary",
        "aciqlama", "aciklama", "ozet",
    ],
    "cover_url": ["qapaq", "qapaq sekli", "cover", "cover url", "cover image", "sekil", "resim", "kapak"],
    "physical_description": [
        "fiziki tesvir", "physical description", "fiziki", "olcu", "olcusu",
        "olculeri", "boyut", "boyutu", "ebat", "ebati", "size", "dimensions",
    ],
    "additional_notes": ["qeyd", "qeydler", "notes", "note", "elave qeyd", "not"],
}

# Columns worth keeping that have nowhere of their own to go. A holding has no
# column for the year group it was bought for or the series it belongs to, and
# adding one is a migration, an API change and a form field — so for now they
# are written into the notes, labelled, in the order below. Losing a librarian's
# column silently is the one outcome worth any amount of trouble to avoid.
#
# The label is what a reader sees on the book, so it is Azerbaijani, and it
# lives in this file rather than being passed in on a command line.
EXTRA_HEADERS = {
    "grade": ("Sinif", ["sinif", "sinfi", "sinif seviyyesi", "grade", "class", "year group"]),
    "series": ("Seriya", ["seriya", "seriyasi", "series", "seri", "kitab seriyasi"]),
    "char_count": ("İşarə sayı", ["metnin isare sayi", "isare sayi", "character count", "karakter sayisi"]),
}

# A genre cell can name more than two; the catalogue holds a genre and a topic,
# so the rest are noted under this label rather than lost.
EXTRA_HEADERS_GENRE_LABEL = "Digər janrlar"

# Spelling variants of one genre, so the catalogue does not end up with a row
# for each. The catalogue's own matching folds a hyphen to a space and would
# collide these anyway; the branch's list matches on the name as typed and
# would not, which is what showed them up.
GENRE_FIXUPS = {
    "sexsi inkisaf": "Şəxsi inkişaf",
    "qeyri bedii": "Qeyri-bədii",
    "elmi kutlevi": "Elmi-kütləvi",
}

LOOKUP = {}
for field, spellings in HEADERS.items():
    for spelling in spellings:
        LOOKUP.setdefault(spelling, field)
for field, (_, spellings) in EXTRA_HEADERS.items():
    for spelling in spellings:
        LOOKUP.setdefault(spelling, field)

INT_FIELDS = {"publication_year", "page_count", "copies"}
# Everything cmd/seeddemo's bookRow understands, so the output has a stable
# shape whatever the spreadsheet happened to carry.
ALL_FIELDS = list(HEADERS)


def as_int(value):
    """A number out of a cell that may hold a number, "1998", "1998 il" or junk."""
    if value is None:
        return 0
    if isinstance(value, (int, float)):
        return int(value)
    digits = re.search(r"-?\d+", str(value))
    return int(digits.group()) if digits else 0


def as_text(value):
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return " ".join(str(value).split())


def canon_genre(name):
    """One genre's agreed spelling, so near-misses do not become two rows."""
    return GENRE_FIXUPS.get(norm(name), name)


def split_genre(cell):
    """A genre cell into (genre, topic, leftovers).

    "Hekayə, Uşaq ədəbiyyatı, Macəra" is a librarian saying three things in one
    column. The catalogue holds a genre and a topic, so the first two go there
    and anything further is returned to be noted rather than thrown away.
    """
    parts = []
    for part in re.split(r"[,;/]", cell):
        part = canon_genre(" ".join(part.split()))
        if part and part not in parts:
            parts.append(part)
    return (
        parts[0] if parts else "",
        parts[1] if len(parts) > 1 else "",
        parts[2:],
    )


def clean_isbn(raw):
    """An ISBN with the spaces and dashes taken out of the middle.

    These arrive as "900000060009 6" — the check digit printed apart from the
    rest, as it is on the back of the book. catalog.NormalizeISBN keeps only
    the digits anyway, so this is for what a librarian reads on the screen.
    """
    digits = re.sub(r"[^0-9Xx]", "", raw)
    return digits.upper() if len(digits) in (10, 13) else raw


def find_header_row(rows, limit=12):
    """The row that looks most like headers: the one placing the most columns.

    Ties go to the earlier row. A spreadsheet whose first rows are a merged
    title and a blank line is the normal case, not the exception.
    """
    best, best_score, best_map = None, 0, {}
    for index, row in enumerate(rows[:limit]):
        mapping = {}
        for col, cell in enumerate(row):
            field = LOOKUP.get(norm(cell))
            if field and field not in mapping.values():
                mapping[col] = field
        if len(mapping) > best_score:
            best, best_score, best_map = index, len(mapping), mapping
    return best, best_map


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("xlsx", help="the spreadsheet to read")
    ap.add_argument("out", help="where to write the JSON")
    ap.add_argument("--sheet", help="which sheet; the first one by default")
    ap.add_argument("--copies", type=int, default=2,
                    help="copies to assume for a row that does not say (default 2)")
    ap.add_argument("--call-no", metavar="PREFIX",
                    help="build a call number for rows that have none, as "
                         "PREFIX-<grade>-<nnn>, or PREFIX-<nnnn> with no grade "
                         "column. A call number is the library's own shelving "
                         "decision, so this is off unless asked for.")
    ap.add_argument("--keep-duplicate-isbns", action="store_true",
                    help="leave an ISBN that two rows share. The catalogue "
                         "treats it as a hard identifier and will file those "
                         "rows as one book; only pass this if that is right.")
    args = ap.parse_args()

    wb = openpyxl.load_workbook(args.xlsx, data_only=True, read_only=True)
    ws = wb[args.sheet] if args.sheet else wb[wb.sheetnames[0]]
    print(f"sheet {ws.title!r}")

    rows = [list(r) for r in ws.iter_rows(values_only=True)]
    if not rows:
        sys.exit("that sheet is empty")

    header_row, mapping = find_header_row(rows)
    if not mapping or "title" not in mapping.values():
        sys.exit(
            "could not find a header row with a title column in the first 12 rows.\n"
            f"Row 1 reads: {[as_text(c) for c in rows[0][:12]]}\n"
            "Rename the title column to one of: " + ", ".join(HEADERS["title"])
        )

    placed = {v: k for k, v in mapping.items()}
    print(f"header row {header_row + 1}")
    for field in ALL_FIELDS:
        if field in placed:
            print(f"  {field:22} <- column {placed[field] + 1} "
                  f"{as_text(rows[header_row][placed[field]])!r}")
    for field, (label, _) in EXTRA_HEADERS.items():
        if field in placed:
            print(f"  {field:22} <- column {placed[field] + 1} "
                  f"{as_text(rows[header_row][placed[field]])!r}"
                  f"  → notes, as {label!r}")

    unplaced = [
        (col, as_text(cell))
        for col, cell in enumerate(rows[header_row])
        if col not in mapping and as_text(cell)
    ]
    if unplaced:
        print("\n  columns left out (nothing in the catalogue matches them):")
        for col, name in unplaced:
            sample = next(
                (as_text(r[col]) for r in rows[header_row + 1:header_row + 40]
                 if col < len(r) and as_text(r[col])),
                "",
            )
            print(f"    column {col + 1} {name!r}" + (f" — e.g. {sample!r}" if sample else ""))

    books, untitled, blank = [], [], 0
    grades, split_genres = [], 0
    for n, row in enumerate(rows[header_row + 1:], start=header_row + 2):
        if not any(as_text(c) for c in row):
            blank += 1
            continue

        book, extra = {}, {}
        for col, field in mapping.items():
            if col >= len(row):
                continue
            value = as_int(row[col]) if field in INT_FIELDS else as_text(row[col])
            if field in EXTRA_HEADERS:
                extra[field] = value
            else:
                book[field] = value

        if not book.get("title"):
            untitled.append(n)
            continue

        # Fill the fields the spreadsheet did not carry, so every row in the
        # output has the same keys and the Go side never sees a missing one.
        for field in ALL_FIELDS:
            book.setdefault(field, 0 if field in INT_FIELDS else "")
        if book["copies"] < 1:
            book["copies"] = args.copies

        book["isbn"] = clean_isbn(book["isbn"])

        genre, topic, leftover = split_genre(book["genre"])
        if topic:
            split_genres += 1
        book["genre"] = genre
        # A topic column of its own wins: the librarian meant that one.
        book["topic"] = book["topic"] or topic

        # The labelled notes, then whatever the row already had in its own
        # notes column, so nothing overwrites a librarian's own words.
        notes = [f"{EXTRA_HEADERS[f][0]}: {extra[f]}" for f in EXTRA_HEADERS if extra.get(f)]
        if leftover:
            notes.append(f"{EXTRA_HEADERS_GENRE_LABEL}: {', '.join(leftover)}")
        if book["additional_notes"]:
            notes.append(book["additional_notes"])
        book["additional_notes"] = " · ".join(notes)

        books.append(book)
        grades.append(extra.get("grade", ""))

    # An ISBN is a hard identifier in the catalogue: catalog.Resolve matches on
    # it before it looks at anything else, so two rows carrying the same one
    # become one edition with two holdings of it. Here that would have filed
    # three different books as one. Dropping it from every row that shares it
    # is the only safe answer — keeping the first would be a guess — and the
    # rows then match on title and author like any row with no ISBN at all.
    shared = {}
    for book in books:
        if book["isbn"]:
            shared.setdefault(re.sub(r"[^0-9X]", "", book["isbn"]), []).append(book)
    shared = {k: v for k, v in shared.items() if len(v) > 1}
    if shared and not args.keep_duplicate_isbns:
        for group in shared.values():
            for book in group:
                book["isbn"] = ""

    # Call numbers, for a catalogue that carries none. Grade-first, because a
    # school library that records a year group per book shelves it that way.
    if args.call_no:
        nth = collections.Counter()
        for book, grade in zip(books, grades):
            if book["call_no"]:
                continue
            if grade:
                nth[grade] += 1
                book["call_no"] = f"{args.call_no}-{as_int(grade):02d}-{nth[grade]:03d}"
            else:
                nth[""] += 1
                book["call_no"] = f"{args.call_no}-{nth['']:04d}"

    with io.open(args.out, "w", encoding="utf-8", newline="\n") as f:
        json.dump(books, f, ensure_ascii=False, indent=1)
        f.write("\n")

    print(f"\n{len(books)} books -> {args.out}")
    if blank:
        print(f"  {blank} blank row(s) ignored")
    if untitled:
        shown = untitled[:20]
        more = "" if len(untitled) == len(shown) else f" (and {len(untitled) - len(shown)} more)"
        print(f"  {len(untitled)} row(s) had no title and were left out: {shown}{more}")
    if split_genres:
        print(f"  {split_genres} row(s) listed more than one genre; the first became "
              f"the genre and the second the topic")
    if shared:
        verb = "left in place" if args.keep_duplicate_isbns else "removed from every row that shared it"
        print(f"  {len(shared)} ISBN(s) appeared on more than one book and were {verb}:")
        for code, group in shared.items():
            print(f"    {code!r} on {len(group)}: " + ", ".join(repr(b["title"]) for b in group))
    if args.call_no:
        print(f"  call numbers built from {args.call_no!r}, "
              f"e.g. {books[0]['call_no']!r} … {books[-1]['call_no']!r}")

    # Every field that ended up with something in it, not only the ones a
    # column was found for: the notes and the call numbers are built here and
    # are worth seeing counted too.
    print("\n  how much of each field was actually filled in:")
    for field in ALL_FIELDS:
        filled = sum(1 for b in books if b.get(field))
        if filled or field in placed:
            print(f"    {field:22} {filled}/{len(books)}")


if __name__ == "__main__":
    main()
