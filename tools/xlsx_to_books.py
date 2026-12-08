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
"""
import argparse
import io
import json
import re
import sys

try:
    import openpyxl
except ImportError:
    sys.exit("openpyxl is not installed:  pip install openpyxl")

# Azerbaijani and Turkish letters folded to ASCII, so a header only has to be
# recognised in one spelling.
FOLD = str.maketrans({
    "ə": "e", "ğ": "g", "ı": "i", "i̇": "i", "ö": "o", "ş": "s",
    "ü": "u", "ç": "c", "â": "a", "î": "i", "û": "u",
})


def norm(text):
    """A header reduced to the form the table below is keyed by."""
    if text is None:
        return ""
    s = str(text).strip().lower().translate(FOLD)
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
    "physical_description": ["fiziki tesvir", "physical description", "fiziki"],
    "additional_notes": ["qeyd", "qeydler", "notes", "note", "elave qeyd", "not"],
}

LOOKUP = {}
for field, spellings in HEADERS.items():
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
    for n, row in enumerate(rows[header_row + 1:], start=header_row + 2):
        if not any(as_text(c) for c in row):
            blank += 1
            continue

        book = {}
        for col, field in mapping.items():
            if col >= len(row):
                continue
            book[field] = as_int(row[col]) if field in INT_FIELDS else as_text(row[col])

        if not book.get("title"):
            untitled.append(n)
            continue

        # Fill the fields the spreadsheet did not carry, so every row in the
        # output has the same keys and the Go side never sees a missing one.
        for field in ALL_FIELDS:
            book.setdefault(field, 0 if field in INT_FIELDS else "")
        if book["copies"] < 1:
            book["copies"] = args.copies

        books.append(book)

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

    filled = {f: sum(1 for b in books if b.get(f)) for f in ALL_FIELDS}
    print("\n  how much of each column was actually filled in:")
    for field in ALL_FIELDS:
        if field in placed:
            print(f"    {field:22} {filled[field]}/{len(books)}")


if __name__ == "__main__":
    main()
