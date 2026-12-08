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

It does three things that are more than copying cells across, each reported
when it fires:

* **Columns with nowhere to go are written into the holding's notes**, labelled
  — the year group a book was bought for, the series it belongs to. A holding
  has no column for either and adding one is a migration, an API change and a
  form field. See `EXTRA_HEADERS`.
* **A genre cell naming several** — `Hekayə, Uşaq ədəbiyyatı` — is split: the
  first is the genre, the second the topic, the rest are noted. They are
  different columns in the catalogue and one cell means both.
* **An ISBN two rows share is removed from both.** `catalog.Resolve` matches on
  ISBN before anything else, so leaving it files those rows as one book with
  several copies. The first real spreadsheet had three volumes of an
  illustrated Dədə Qorqud carrying one code between them.

| flag | |
|---|---|
| `--sheet` | which sheet; the first one by default |
| `--copies` | copies to assume for a row that does not say; default 2 |
| `--call-no PREFIX` | build call numbers for rows that have none, as `PREFIX-<grade>-<nnn>`. Off by default: a call number is the library's own shelving decision, not a fact about the book. |
| `--keep-duplicate-isbns` | leave a shared ISBN alone, when the rows really are one book |

`tools/demo-books.json` is checked in as a worked example and a fallback: 20
titles, Azerbaijani and world literature, with authors, publishers, ISBNs,
CEFR levels and genres. `tools/ayin-kitablari.json` is the real one: 120 books
from XAN Nəşriyyatı, twelve for each year group from the 2nd to the 11th.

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
11-A), a librarian and a school head to run the staff side from, eight
teachers wired to the classes they take, the register, the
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

### The two staff accounts

`kitabxanaci@hedef.edu.az` and `mudir@hedef.edu.az`, on the same shared
password as everyone else. They exist because without them a demo cannot reach
the staff side at all: Kataloq, issuing and returns are gated to a librarian
and the school screens to a manager, so the only way in was a real account the
school was handed — whose password the seeder does not know and must not
change.

Their addresses are their jobs rather than their names, unlike a teacher's.
These are the two typed into a login box in front of a room.

If either address is already taken by an account with a different role, the
seeder leaves it alone and says so rather than attaching a profile for a role
the account does not hold — which would put a screen in the rail that the API
then refuses.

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

Stop that backend before dropping the database to restore it again. Postgres
refuses to drop a database something is connected to, and a `DROP` whose output
you did not read looks exactly like a rehearsal that found nothing to do.

### What the rehearsal is actually for

It is not a formality. Importing 120 books on top of a catalogue of 20 turned
up three faults in `cmd/seeddemo` that a catalogue of 20 had hidden, all of
them the same shape — a step that shares a factor with the thing it is
stepping through, so the walk visits a fraction of it over and over:

* a step of 5 over a register of 180 gave 36 children every book in the
  school, three and four apiece, and the other 144 nothing;
* walking the shelf in order lent out one unbroken run of it, so the
  catalogue showed the first 45 titles with every copy gone and the last 95
  untouched;
* an issue-date spread of three weeks against a fortnight's loan put a third
  of the shelf overdue by accident, in a band the design does not colour.

None of these is visible at seventeen loans. All three are the first thing you
see at a hundred. `coprimeStride` in `circulation.go` is the answer to the
first two and carries the explanation.

## Afterwards

Every account it created shares one password, which is the point and is also
why it must not survive contact with a real school. `cmd/resetpassword` changes
one account; there is no bulk form, deliberately.

`notes/demo-veraqi.md` is the presentation sheet that comes out of all this:
the accounts, which screen each one lands on, and a running order, in
Azerbaijani because it is read aloud rather than read by us. It is **not
checked in** — see .gitignore. It is a list of working logins for a live
deployment, and that is not a thing to keep in a repository, where it would
outlive the demo it was made for.
