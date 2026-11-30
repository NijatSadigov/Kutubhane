# Redesign brief — fatalli

**Paste this whole file to Claude Code as the task.** Attach the new logo file
and say where you put it. Everything below is written for the agent, not for
you — it is deliberately specific about what exists, because the failure mode
of a redesign in a codebase this size is not ugliness, it is a button that
quietly stops existing.

---

## 0. The task in one paragraph

This is a working school library system, in production at `https://fatalli.com`
with real data. The visual design is tired and the brand has changed. Redesign
the look and motion of both front ends — **without removing or relocating a
single piece of functionality**, and without touching the Go backend. Every
screen, every button, every dialog, every empty state and every one of the
three languages must still be there when you are done. If you think a control
is in the wrong place, say so in your reply and leave it where it is; moving
things is a separate decision that is mine to make.

---

## 1. What the thing is

An Azerbaijani school library platform. Two completely separate front ends in
one React app:

| | path | who | what it is |
|---|---|---|---|
| **Reader app** (`mrb`) | `/app/*` | pupils, and staff who want to read | A social reading app: catalogue, book pages, reviews, reading diary, competitions, badges, an in-browser PDF reader |
| **Staff console** | `/staff/*` | librarian, teacher, müdir, platform admin | A dense desk tool: circulation, inventory, members, textbooks, analytics, school administration |

Plus a **public marketing landing page** at `/`, a **public catalogue** at
`/catalogue` and `/book/:id` for people with no account, and **auth pages** at
`/login` and `/register`.

Five roles: `student`, `teacher`, `librarian`, `manager` (müdir — school
administrator), `admin` (platform admin). What each role sees is decided by
one table — see §4.

Three languages: **Azerbaijani (default)**, Turkish, English. Azerbaijani and
Turkish strings run **35–50% longer than English**, and the alphabet includes
`ə ğ ı İ ö ş ü ç`. This is not a detail you can leave to the end.

---

## 2. How the front end is actually built

Read these before you touch anything:

```
library-frontend/src/
  staff/
    nav.js                      ← THE nav table. Rail, top bar, routes, titles.
    theme.js                    ← staff design tokens
    StaffApp.jsx                ← staff routes
    components/StaffShell.jsx   ← shell + ALL shared staff primitives
    components/StaffTable.jsx
    pages/*.jsx                 ← 20 screens
  mrb/
    theme.js                    ← reader design tokens
    MrbApp.jsx                  ← reader routes
    components/AppShell.jsx, SiteHeader.jsx, primitives.jsx
    pages/*.jsx                 ← 8 screens
    responsive.css              ← the only stylesheet that matters
  i18n/
    translations.js             ← ~1,580 keys × 3 languages, one flat map each
    LanguageContext.jsx         ← useTranslation() → { t, lang, setLang }
  personName.js                 ← how a person's display name is read
  pages/ProfileModal.jsx        ← shared profile dialog (Tailwind, see below)
  pages/student/StudentDashboard.jsx  ← legacy, Tailwind, still routed at /student
```

### Styling — read this twice

**There are two styling systems in this codebase and they do not mix.**

1. **Inline style objects, driven by token modules.** This is the real system.
   `staff/theme.js` and `mrb/theme.js` export colour/radius/font objects and
   every screen writes `style={{ ... }}`. There is **no CSS-in-JS library, no
   styled-components, no CSS modules.**
2. **Tailwind**, which is installed and compiled (`src/index.css` has the three
   `@tailwind` directives) but is used by **only three files**: `ProfileModal.jsx`,
   `components/Modal.jsx` and the legacy `StudentDashboard.jsx`.

Pick **one** and say which in your reply. My preference, unless you can argue
otherwise: keep the token-module approach for the two main apps — it is what
1,500 lines of screens already speak — and extend it, rather than a Tailwind
rewrite that touches every file and risks exactly the kind of silent loss this
brief exists to prevent. Converting the three Tailwind stragglers *to* the
token system is welcome.

Hover, focus and active states are **almost entirely missing**, because inline
styles cannot express `:hover`. That is a large part of why the thing feels
dead. Solving this properly is part of the job — a small `styles.css` with real
pseudo-class rules hooked by class name (the pattern `responsive.css` already
uses) is the obvious answer.

### Responsive

`mrb/responsive.css` (154 lines) is the only media-query file. It works by
class-name hooks that the JSX opts into. **These class names are load-bearing —
if you rename an element's class, its phone layout silently breaks:**

```
mrb-banner-body  mrb-h-book  mrb-h-hero  mrb-h-name  mrb-h-page  mrb-h-panel
mrb-h-section  mrb-header-inner  mrb-header-lang  mrb-header-search
mrb-header-tail  mrb-hero  mrb-hero-visual  mrb-long  mrb-nav
mrb-quickfilters  mrb-school-pill  mrb-short  mrb-stat-cell  mrb-tap
mrb-wordmark  staff-main  staff-search  staff-shell  staff-sidebar
staff-sidebar-foot  staff-sidebar-label  staff-sidebar-nav
staff-sidebar-school  staff-sidebar-user  staff-topbar
```

Breakpoints in use: 620, 720, 860, 900, 1000 px, plus `@media (pointer: coarse)`.
The gutter is a custom property, `--mrb-gutter`: 40px desktop, 24px tablet,
16px phone.

### Stack

React 19, React Router 7, Vite (rolldown), axios, `lucide-react` for icons,
`pdfjs-dist` for the e-reader. **No animation library is installed.** If you
want one, propose it and justify the bundle cost — the main chunk is already
995 kB (261 kB gzipped) and that is not good.

Fonts, loaded in `index.html` from Google Fonts:
**Noto Sans** (UI, 400–800) and **Source Serif 4** (display and book titles).
Noto Sans was chosen for full Azerbaijani coverage. If you change typefaces,
the replacement **must** render `ə ğ ı İ ö ş ü ç` correctly in every weight you
use — check it, do not assume it.

---

## 3. The brand, and what is wrong now

### The new logo

I have a new logo. It is attached / at the path I gave you. The current mark is
**built from CSS boxes, not an image** — three book spines on a shelf, the
rightmost tilted and red — in two places:

- `mrb/components/primitives.jsx` → `LogoMark()` (light) and `Wordmark()`
- `staff/components/StaffShell.jsx` → `InvertedMark()` (for the dark rail)

The wordmark is currently rendered as text: `fat` + `alli` in red + `.com` in
grey, Source Serif 4 700. Replace both with the new logo, keeping a light and a
dark variant, and keep them as components so there is still one place to change.

Also update, because they still say the old thing:
- `index.html` → `<title>` is `Hədəf STEAM Liseyi — Kitabxana`
- `index.html` → `<link rel="icon" href="/vite.svg">` is still **the Vite logo**
- `index.html` → `<meta name="theme-color" content="#1B9DD9">`

### Current palette

Both apps share a blue/slate system:

```
primary   #1B9DD9    hover #1580B5    deep #075985
tints     #F0F9FF #E0F2FE #BAE6FD #7DD3FC
red       #F2545B (mark)   #DC3B42 (wordmark)
slate     #0F172A #334155 #475569 #64748B #94A3B8 #CBD5E1 #E2E8F0 #F1F5F9 #F8FAFC
staff rail #082F49, active #0C4A6E, rail text #BAE6FD, canvas #F1F5F9
danger    #D93A41 / #B4232A on #FFF1EE, border #FFD6CF
role accents  librarian #0D9488 · teacher #D97706 · admin/manager #7C3AED
radius    5 check · 8 control · 10 alert · 12 card · 16 modal · 999 pill
```

### My honest read on why it looks bad

Take these as findings, not instructions — fix them your own way.

1. **No depth and no motion.** Everything is a 1px `#E2E8F0` border on white on
   `#F1F5F9`. There is one box-shadow in the whole staff console. Nothing moves
   on hover, nothing transitions between states, pages swap instantly. It reads
   as a wireframe someone forgot to finish.
2. **Default-Tailwind-slate everywhere.** The palette is the stock Tailwind
   slate ramp with one blue. It has no point of view and no relationship to the
   logo.
3. **The staff console is a wall of grey tables.** Dense is right for a desk
   tool — this is used all day — but there is no hierarchy inside the density.
   Every table looks identical, so nothing tells you where to look first.
4. **Two levels of navigation that look like three.** A dark rail of dot +
   label, then a row of outlined pill tabs, then a page title that repeats the
   tab you just clicked. The crumb line above the title repeats the rail.
5. **The 24px/800 KPI cards are the only visual event on most screens**, and
   they appear on nearly every screen, so they have stopped being an event.
6. **Status pills carry most of the meaning and are visually weak** — 11px text
   in a pale tint. On the circulation desk, "overdue" and "returned" differ only
   by a wash you have to look at twice.
7. **Empty states are a line of grey text in the middle of an empty card.** This
   is a new product; most screens are empty most of the time for the first
   month, and right now that looks like a bug.
8. **The reader app and the staff console share tokens but no personality.**
   One is a social reading app for teenagers; the other is a library desk. They
   should feel related and not identical.
9. **Forms are label-above-input with no grouping, no focus ring and no
   validation styling.** The only feedback on a bad save is an `alert()`.
10. **Phone layout survives rather than works.** The staff rail becomes a
    horizontal scroller with the school name, the role and the user block all
    hidden; the reader header drops the wordmark, the school pill and the quick
    filters. Nothing is broken, but nothing was designed for it either.

---

## 4. Navigation — the one file that must not be bypassed

`src/staff/nav.js` exports `DOMAINS`, and the **left rail, the top-bar tabs,
the page title and the route guard are all generated from it.** If you need to
change navigation, change that table. Do not hardcode a path, a label or a
title anywhere else — four things will disagree the moment you do.

Key functions: `visibleDomains(role)`, `visibleScreens(domain, role)`,
`domainPath(domain, role)`, `screenPath(domain, screen)`,
`locate(pathname, role)`, `domainBadge(domain, role, badges)`.

- `badge` on a screen names a field of `GET /desk/summary`; a domain shows the
  sum of its screens'. Counts must survive the redesign — they are how an
  unattended queue is noticed.
- `roles` is who can actually *reach* a thing. A screen a role cannot reach is
  **not rendered greyed out — it is absent.** Keep that. `OnlyIfVisible` in
  `StaffApp.jsx` enforces the same rule on the route.
- `LEGACY_REDIRECTS` keeps old flat paths (`/staff/holds`, `/staff/inventory`,
  …) working. Keep it.
- Where `/staff` itself lands depends on the role — `StaffLanding` asks the nav
  table for the first domain that role can reach. Do not hardcode the desk.

---

## 5. Animation brief

I want the product to feel alive. I do **not** want a website that fights the
person using it — this is a tool a librarian is in for six hours a day.

**Do:**
- Hover, focus-visible and active states on every interactive element. There is
  currently almost nothing. This alone will transform how it feels.
- 150–200 ms ease-out transitions on colour, border, shadow and small
  transforms. Nothing over 300 ms in the console.
- Staggered fade-and-rise for list and table rows on first paint (~20 ms apart,
  capped at ~12 rows so a 200-row table does not ripple for four seconds).
- Count-up on the KPI numbers, once, on mount.
- Dialogs: scale-and-fade in, backdrop fade. Currently they appear instantly.
- Skeleton shapes instead of the word "Yüklənir…" while data loads.
- Toasts that slide in and out rather than appearing and vanishing.
- Page transitions between routes — short, 120–180 ms, a cross-fade with a few
  pixels of travel. Not a slide the width of the screen.
- The reader app can be more expressive than the console: book covers that lift
  on hover, a progress ring that draws itself, badges that pop when earned, a
  satisfying confirmation when a reading log is saved. This is the part
  teenagers use.
- The landing page at `/` can be properly animated — reveal on scroll, a hero
  with real movement. It is marketing; it is allowed to show off.

**Do not:**
- Animate anything on the circulation desk that delays a barcode scan. That
  screen is used at speed with a scanner and a queue of children.
- Animate layout-affecting properties. Transform and opacity only.
- Animate on every re-render — list entrance animations must fire on mount, not
  on every filter keystroke.
- Ship without `@media (prefers-reduced-motion: reduce)` disabling all of it.
  Non-negotiable.
- Add a 50 kB animation library for six fades. CSS transitions and a couple of
  keyframes cover most of this. If you genuinely need a library, say which and
  why before adding it.

---

## 6. Complete functional inventory

**Nothing in this list may disappear.** Open each file before you restyle it —
this is an index, not a full specification, and several screens have dialogs
and sub-tabs not listed.

### Public, logged out

| route | file | must keep |
|---|---|---|
| `/` | `mrb/pages/Landing.jsx` | Hero, language switcher, live open-challenge card, fresh-reviews strip, "for schools" section, partner/places sections, footer, `Join with code`, `Log in`, `Staff access`, `Browse all`, `Book a demo`, terms + minors-privacy links |
| `/catalogue` | `mrb/pages/Catalogue.jsx` via `PublicShell` | Full catalogue browse with filters; every action prompts sign-in |
| `/book/:editionId` | `mrb/pages/BookDetail.jsx` via `PublicShell` | Book page with reviews, read-only |
| `/login` | `mrb/pages/AuthPages.jsx` | E-mail, password, errors incl. rate-limit, link to join |
| `/register` | `mrb/pages/AuthPages.jsx` | **Two steps**: invite code → account. Step 2 shows which branch *and class* the link is for. Fields: Ad, Soyad, e-mail, password, confirm. |

### Reader app — `/app/*`

Header (`SiteHeader.jsx`): wordmark, school pill, 4 nav items, catalogue search
with live suggestions and Title/Author/Genre/CEFR quick filters, **AZ/TR/EN
switcher**, notification bell, account menu.

| route | file | must keep |
|---|---|---|
| `/app` | `Discover.jsx` | Time-of-day greeting, your-contribution card, bookworm/top-reviewer of the period, trending titles, branch & school leagues with period toggle (week/month/all-time), activity feed, latest reviews, spoiler handling, report-a-review |
| `/app/catalogue` | `Catalogue.jsx` | Search; filters for genre, language, CEFR, length; sort; clear-all; per-card actions: favourite, add to shelf, request loan; availability states (available here / all on loan / not held / you have it / ready) |
| `/app/book/:editionId` | `BookDetail.jsx` | Cover, specs (genre, language, pages, published), availability, favourite, add to shelf, want-to-read, request loan, reserve dialog, **log reading progress with a diary note**, open e-book, write/edit review, review list with votes, replies, spoiler tags, report |
| `/app/challenges` | `Challenges.jsx` | Running/past competitions, join, three-step explainer, book list, mark-read, standings (reader / branch / school alliance), prizes, champion, **timed one-attempt quiz**, pass/fail, suggest-a-question flow |
| `/app/shelf` | `MyShelf.jsx` | Reading now, owned, want-to-read, favourites (pin/unpin, limited), reading diary with private notes, log pages, badges, genre mix, streak, average speed, books completed, annual goal + change goal, next-up, **my reservations and my book requests with cancel**, edit bio |
| `/app/read/:id` | `Reader.jsx` | PDF reader, full window (no shell), zoom in/out, back, page position saved |

Also: `ReserveDialog` (pickup window + loan period, branch rules enforced),
`BookingTabs` (reservations / requests, cancel, free-text request for a title
the library does not hold), `AccountMenu` (edit profile, change password,
my shelf, staff console link, log out), `NotificationBell`.

### Staff console — `/staff/*`

Shell: dark rail (logo, school card, domains with count badges, user block,
**Profil / Back to reader / Log out / AZ·TR·EN**), sticky top bar (crumb, page
title, catalogue search, notification bell, role chip), screen tabs.

| domain (AZ) | screen (AZ) | path | roles | must keep |
|---|---|---|---|---|
| **Analitika** | Məktəb üzrə | `analytics` | müdir, admin | Readers, active readers, loans, pages, quizzes; 30/90/365-day toggle; by branch; by class; top titles; textbook issued/returned/written-off/outstanding; trend |
| **Məktəb** | Filial iş sahəsi | `school/branch` | müdir | Read-only circulation view of any branch: KPIs, titles, availability, due dates |
| | Oxucular | `school/readers` | müdir | School-wide reader search, loans, books read, favourite genre, class, without-class |
| | Kitab istəkləri | `school/requests` | müdir | School-wide book-request queue: fulfil, reject, open-only filter |
| | Kitabxanaçılar | `school/librarians` | müdir | Per-librarian activity: copies, active loans, pending reservations and requests |
| **Kitabxana** | Kitab verilişi | `library/desk` | librarian, admin | **The barcode desk.** Two-step check-out (scan student → scan books → basket → confirm, with period and limit/overdue blocks), check-in with condition, today's activity, 6 KPIs |
| | Kataloq və inventar | `library/catalogue` | librarian, admin | Search, KPIs, per-title copies, add copy, edit copy, delete copy/title (blocked when on loan), barcode, call number, condition, status, cover upload, e-book upload, **add a new title via catalogue lookup or typed by hand**, bulk upload |
| | Rezerv edilən kitablar | `library/reservations` *(badge)* | librarian, admin | Queue position, approve with pickup window, mark ready, mark collected, issue, reject, cancel, deadline |
| | Verilən kitablar | `library/loans` | librarian, admin | All loans, overdue severity colouring, change due date, select and remind |
| | Kitab sorğuları | `library/requests` *(badge)* | librarian, admin | Branch book-request queue |
| **Sinif oxusu** | Sinif üzrə | `class-reading` | teacher, librarian, admin | One class: roster, readers, books finished, on loan, pages, quizzes, streak, trend |
| **Dərslik sistemi** | Siniflərim | `textbooks/classes` | teacher | Classes you take and what they hold |
| | Yeni sorğu | `textbooks/new` | teacher | Two-step textbook request: class → titles and quantities, pickup date, return-by, note |
| | Dərslik sorğuları | `textbooks/requests` *(badge)* | all staff | Queue: prepare, mark ready, hand over, reject, withdraw, desk note, per-line approved quantities |
| | Dərsliklər | `textbooks/catalogue` | librarian, müdir, admin | Textbook catalogue by grade and subject, stock, out, lost, written-off, add/edit/delete |
| | Sinif dərslikləri | `textbooks/classrooms` | librarian, müdir, admin | What each class holds; record returned / lost / damaged / written-off per student with a note |
| **Layihələr** | Layihələr *(badge)* | `projects` | all staff + teacher | List with open/all filter and 4 KPIs; detail panel: description, dates, **audience (school-wide / schools / branches / classes)**, book list with catalogue search, reading goal + unit, **quiz questions with correct answers**, quiz rules (seconds per question, draw count, one-try, open submissions), pupil-suggested questions with approve/reject, standings, update log |
| | Yeni layihə | `projects/new` | all staff + teacher | Create |
| **Moderasiya** | Şikayətlər | `moderation` | all staff + teacher | Reported reviews; resolutions **KEEP / HIDE / HIDE_WARN / SPOILER_TAG**; restore; open/all filter |
| **Üzvlər** | Üzvlər | `members` | librarian, admin | List and class views; search; books read; favourite genre; current loans; overdue; **per-reader borrow limit override**; set class |
| | Dəvət linkləri | `members/invites` | librarian, admin | Create invite (label, grade, class group, days), copy link, revoke, active/expired |
| **Kitabxana ayarları** | Kataloq siyahıları | `settings/lists` | librarian, admin | Genres, languages, publishers, authors, topics… |
| | Status və vəziyyətlər | `settings/statuses` | librarian, admin | Copy conditions, copy/loan/reservation statuses |
| | Borc qaydaları | `settings/limits` | librarian, admin | Loan limit, loan days, max loan days, pickup days, with per-reader override note |
| **Məktəb ayarları** | Filiallar | `school-settings/branches` | müdir, admin | Create, rename, delete (only when empty), reader and librarian counts |
| | İşçilər | `school-settings/staff` | müdir, admin | Create librarian / **teacher** / müdir (Ad, Soyad, e-mail, password **with reveal toggle**, branch or school, subject); three tables with Edit / **Rolu dəyiş** / Sil; the role-change panel with its two warnings |
| | Məktəblər | `school-settings/schools` | müdir, admin | Admin: all schools, create, delete when empty. Müdir: their own row, name and address |
| **Dərslik sistemi ayarları** | Siniflər | `textbook-settings/classrooms` | all staff | Classes, branch, grade, letter, student count, add/edit, **year rollover with preview and final-grade handling** |
| | Müəllimlər | `textbook-settings/teachers` | all staff | Teacher list with the classes each takes; add teacher; the pointer to İşçilər |
| | Fənlər | `textbook-settings/subjects` | all staff | Subject list, add, delete |
| | Dərs illəri | `textbook-settings/years` | all staff | Academic years, start/end, make current |
| **Texniki dəstək** | Müraciətlərim | `support` *(badge)* | librarian | Own tickets, unread, withdraw |
| | Yeni müraciət | `support/new` | librarian | Kind, subject, body, send |
| | Gələn müraciətlər | `support/inbox` | müdir, admin | Queue, reply, mark resolved, reopen, open/all filter |

### Shared

`ProfileModal` (Ad, Soyad, e-mail, new password, current password, **both
password fields have reveal toggles**), `NotificationBell`,
`BookRequestsQueue`, `BookRequestModal`, `LanguageSwitcher`.

`/student` still routes to the legacy `StudentDashboard.jsx` (Tailwind). It is
superseded by `/app`. Ask me before you spend time on it.

---

## 7. Hard constraints

1. **Do not touch `school-library-system/`.** Backend, API shapes and JSON field
   names stay exactly as they are. This is a front-end job.
2. **Every user-visible string goes through `t('key')`** and exists in all three
   languages. No literal Azerbaijani, Turkish or English text in JSX. New keys
   are added to all three blocks of `translations.js` — which is `tr`, then `az`,
   then `en`, in that order.
3. **Write Azerbaijani and Turkish strings with the Write or Edit tool, into a
   file.** Never through `psql -c`, a bash heredoc or `python -c` — the encoding
   gets mangled and it is miserable to find afterwards.
4. **Change navigation only in `staff/nav.js`.**
5. **Keep the responsive class names in §2.** Add new hooks freely; do not rename
   existing ones without updating `responsive.css` in the same edit.
6. **No fixed widths on anything holding a label.** AZ and TR run 35–50% longer
   than EN; `whiteSpace: 'nowrap'` plus a fixed width truncates a real word.
   Check every new component in all three languages at 375 px.
7. **Status must never be colour alone** — always colour *and* the word. Several
   of these screens are read by people who will not distinguish the amber pill
   from the orange one.
8. **Role-based visibility is absence, not greying out.**
9. **`prefers-reduced-motion: reduce` disables all motion.**
10. **Keep the bundle honest.** It is 995 kB / 261 kB gzipped today. If your work
    adds more than ~40 kB gzipped, say so and justify it.
11. **Never run `gofmt -w .`** and do not reformat files you did not otherwise
    change. The repo is CRLF, so `gofmt -l` flags every file and is not a
    signal.
12. Keep `library-frontend/.env.local` **deleted**. If you create one to test,
    remove it — a stale one makes the dev server serve itself `/api` and the
    login page goes blank.

---

## 8. How to verify — do this, do not skip it

A dev Postgres with demo data is on `localhost:5432`
(`school_library`, user `postgres`). Demo logins, password `Test1234`:

```
admin@school.com     platform admin
mgr@hadaf.com        müdir
fatma@lib.com        librarian
sevda@teach.com      teacher
nicat@stu.com        pupil
```

Start both servers with the preview tooling — `.claude/launch.json` already has
`school-library-backend` (port 8000) and `library-frontend` (port 5180) — and
then **actually walk the screens**:

1. Sign in as **each of the five roles** and open every screen the rail offers
   that role. A screen you did not open is a screen you did not check.
2. On each: switch **AZ → TR → EN** and confirm nothing truncates, overlaps or
   shows a raw `some.key` string.
3. Check **375 px** (mobile preset) on the reader app, the landing page and at
   least the staff desk and one staff table.
4. Read the browser console. The **only** acceptable error is a `401` on
   `/api/desk/summary` when signed in as the platform admin — that one is
   known and expected (an admin has no librarian profile).
5. `npx eslint src/` must be clean for every file you touched. There are
   pre-existing errors in `StudentDashboard.jsx` and a few legacy files; do not
   add to them.
6. `npm run build` must succeed.
7. Screenshot the before and after of each major screen and show them to me.

Also run, from the repo root with the backend up:

```bash
bash tools/check_role_gates.sh
```

It prints a matrix that must match the table in its own header comment. It is a
backend check, but if your work accidentally changes how the client
authenticates you will see it here.

---

## 9. How I would like you to work

Do not do it all in one pass and show me the result. Work in this order, and
**stop after each stage and show me screenshots**:

1. **Propose the system first — no code.** New palette derived from the logo,
   type scale, spacing, radii, elevation, motion tokens, and the hover/focus
   states that are missing. Show it as one page I can look at. Tell me which
   styling approach you chose and why.
2. **The shells.** `StaffShell.jsx` and `mrb/AppShell.jsx` + `SiteHeader.jsx`,
   plus the new logo components. This is most of the felt difference.
3. **The shared primitives.** `StaffShell.jsx`'s exports (`Card`, `Kpi`, `Pill`,
   `Alert`, `Input`, `PasswordInput`, `Btn`, `Table`, `Row`, `Chip`, `Spine`,
   `Avatar`, `Mono`, `SectionTitle`, `PageIntro`, `Label`) and
   `mrb/primitives.jsx` (`Wordmark`, `LogoMark`, `CefrBadge`, `GenreChip`,
   `Stars`, `RatingLine`, `BookCover`, `AvailabilityPill`, `Button`, `Card`,
   `SectionTitle`, `Toast`). Most screens will improve for free.
4. **Motion**, once the primitives are settled.
5. **Screen by screen**, biggest first: the circulation desk, the catalogue, the
   reader's Discover and MyShelf, Projects. Commit each one separately with a
   message saying what you changed and what you deliberately left alone.
6. **The landing page** last, where you can be most expressive.

If a screen has a layout you think is genuinely wrong rather than merely ugly,
**write it down and leave it**. I will decide. The one thing I do not want is to
discover in March that a button I use twice a week is gone.
