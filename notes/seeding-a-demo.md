# Filling a school out for a demo

Two tools, one of which you only need if the books come from a spreadsheet.

| | |
|---|---|
| `tools/xlsx_to_books.py` | a librarian's `.xlsx` → the JSON the seeder reads |
| `cmd/seeddemo` | grows an existing school into one worth showing |

`seeddemo` **grows a school that already exists**; it does not create one. A
freshly deployed instance has whatever accounts were made by hand with
`createadmin` and nothing else, and this is what turns that into a demo.

---

## 1. The books

```
python tools/xlsx_to_books.py kitablar.xlsx tools/demo-books.json
```

It does not care what the columns are called. Headers are matched against
Azerbaijani, Turkish and English spellings with the Azerbaijani letters folded,
so `Səhifə sayı`, `Sayfa Sayısı` and `Pages` all land on the same field. It
finds the header row rather than assuming row 1, and it prints:

* which column it read each field from,
* which columns it could not place, with a sample value from each, and
* how much of each column was actually filled in.

Read that output. A column it could not place is a column that will not be in
the catalogue, and the sample value tells you in one glance whether that
matters.

Only the title is required. Rows without one are listed by row number and left
out — see the comment at `catalog.ErrNoTitle` for why an untitled book must not
be created.

`tools/demo-books.json` is checked in as a worked example and a fallback: 21
real titles, Azerbaijani and world literature, with authors, publishers, ISBNs,
CEFR levels and genres.

## 2. The school

It is a dry run unless you pass `-apply`, and the dry run is not a second code
path that could drift: the same work happens inside a transaction that is then
rolled back, so what it reports is exactly what would have been written.

```
go run ./cmd/seeddemo                                  # report, change nothing
go run ./cmd/seeddemo -books tools/demo-books.json -apply
```

| flag | |
|---|---|
| `-school` | which school, matched on its name. Default `Hədəf`. Refuses if the name matches two. |
| `-branch` | branch id; 0 picks the school's lowest-numbered one |
| `-books` | the JSON from step 1. Omitted, the catalogue is skipped and everything else still runs. |
| `-students` | per classroom, default 18 |
| `-password` | what every account it creates signs in with, default `Demo2026!` |
| `-domain` | e-mail domain for those accounts, default `hedef.edu.az` |
| `-apply` | actually write |

What it makes: the dərs ili and the ten subjects, ten classrooms (5-A through
11-A), eight teachers wired to the classes they take, the register, the
catalogue with copies and conditions, a year of circulation, reviews with
replies and votes, shelves and reading goals, three projects — one of them the
reading campaign readers see under Müsabiqələr — and the dərslik system with
requests in every state and a movement ledger behind them.

**It is safe to run twice.** Everything is matched before it is made: a
classroom by grade and letter, a person by e-mail, a book through the same
catalogue resolver the book form uses. A second run reports all zeros. That
matters more than it sounds — the run before a presentation is never the first
one.

Two consequences of being re-runnable worth knowing:

* It never rewrites what is already there. Re-running with a corrected
  spreadsheet adds the new books; it does not fix the rows it made last time.
  To re-import a title properly, delete the holding first.
* It never touches an account that already exists — not the password, not the
  role, not the name. The accounts a school was handed are not the seeder's.

### Quizzes are deliberately left empty

The campaign it creates has its books, its participants and its standings, but
no quiz questions, so every book shows *Test yoxdur*. A quiz asks about a
particular book and the catalogue comes from whichever spreadsheet was
imported, so anything generated here would be a plausible-looking question with
an invented answer about a real novel. Building one live is a better demo than
showing a wrong one.

## 3. On the deployment

```
git pull && docker compose up -d --build
docker compose cp kitablar.json app:/app/books.json
docker compose exec app ./seeddemo -books books.json             # dry run
docker compose exec app ./seeddemo -books books.json -apply
```

**Take a backup first.** There is nothing scheduled on that box:

```
docker compose exec -T db pg_dump -U kutubhane --format=custom --no-owner \
  --no-privileges kutubhane > ~/kutubhane-backups/pre-seed-$(date -u +%Y%m%dT%H%M%SZ).dump
```

### Rehearsing it first

The honest way to find out what a seed will do to the deployment is to do it to
a copy. Restore the backup into a scratch database, point the app at it and
look at the screens:

```
createdb kutubhane_rehearsal
pg_restore -d kutubhane_rehearsal --no-owner --no-privileges the-backup.dump
```

`.claude/launch.json` has a `rehearsal-backend` entry that runs the API against
exactly that database, so the dev front end at :5180 shows the rehearsal rather
than your own dev data. `cmd/resetpassword` against the same DSN gets you into
an account whose password you do not know — in the copy only.

## Afterwards

Every account it created shares one password, which is the point and is also
why it must not survive contact with a real school. `cmd/resetpassword` changes
one account; there is no bulk form, deliberately.
