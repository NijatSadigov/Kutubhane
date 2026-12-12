# Prompt 3 — Teacher assignments

> Attach `current-design.html` (and optionally the JPGs in `screens/`) to the same message, then paste everything below the line.

---

I need a design for an **assignments module** in Fatalli, a school library platform that is already built, deployed and used by real secondary-school pupils (ages ~10–18) and their teachers in Azerbaijan.

**I have attached `current-design.html`. Open it first.** It is the real design system transcribed from the running code — exact colour tokens, type, radii, shadows, live component markup, and screenshots of today's screens. Your design must look like it belongs to that product. Use those tokens literally.

## What exists today

Teachers already have a limited view of the staff console. The closest existing screen is **Sinif oxusu** (class reading) — there is a screenshot of it in the attachment. A teacher picks one of their classes and a period, and sees: how many pupils are active, books finished, pages read in the period, and a roster **sorted least-reading first**, because the point of the screen is to show who needs attention. Beside it is a weekly bar chart.

It is a monitoring screen. A teacher can see that a child has read nothing, and has no way to do anything about it inside the product.

## What I want

A teacher should be able to set reading work for a class and track who has done it.

## The trap to avoid

The product **already has reading challenges**: a named reading list, quiz questions, pupils who join, and standings. It also has **projects** — school campaigns, book drives, author visits, class-against-class pushes.

An assignment is not a third copy of those. The honest difference is:

- A **challenge** is optional, collective and competitive — you opt in, you appear in a ranking.
- An **assignment** is obligatory, individual and owed — it is set *to* you, it has a due date, and either you have done it or you have not.

Design from that difference. If some of your assignment screens start looking like the challenge screens, that is a signal you are rebuilding challenges and should stop and tell me. It is entirely legitimate for your answer to be "assignments should reuse this part of challenges" — just say so explicitly rather than drawing it twice.

## Questions I want your design to answer

- **What can be assigned?** A specific book, a choice from a list, a page target, a number of minutes, a written response, a quiz? Pick a deliberate set and justify it. More kinds is not better; a teacher with thirty pupils and four classes will use the one that takes ten seconds to set.
- **What does a pupil owe, and where do they see it?** Today the reader app opens on a cheerful discovery page. An obligation with a deadline has to surface somewhere without turning the app into homework. The pupil is a child; the tone matters.
- **How does a teacher see completion** across a class, at a glance, in a way that survives thirty pupils and does not require scrolling to answer "who hasn't started?"
- **How is an assignment completed?** Tracked automatically from the reading diary (where a pupil logs pages read), or claimed by the pupil, or marked by the teacher? Each has a failure mode: automatic tracking trusts self-reported page numbers, pupil-claimed invites inflation, teacher-marked is thirty manual actions. Choose, and design around the weakness of your choice.
- **Overdue.** The product has a strong existing visual language for lateness — amber 1–6 days, orange 7–13, coral 14+. An overdue *loan* is a library matter. An overdue *assignment* is between a child and their teacher. Decide how loud it should be and who sees it.
- **Does the librarian need to know?** If a teacher assigns a book to thirty pupils and the branch holds three copies, the library has a problem. Decide whether your design warns anyone, and whose screen it appears on.

## Hard constraints

- **Three languages: Azerbaijani (default), Turkish, English.** Azerbaijani labels run 15–30% longer. Nothing may truncate. Design with the Azerbaijani strings from the attachment.
- **Two shells.** Teacher screens use the staff console — dark 236px rail, 13px base type, 44px table rows, status pills. Pupil screens use the light reader app. The attachment shows both. Do not blend them.
- **These are children.** A pupil-facing assignment screen must not shame. A teacher-facing roster may rank; the class-reading screen already does.
- **It must work at 390px** on the pupil side. Teachers are mostly on laptops, but a teacher checking a class from a phone at the start of a lesson is a real case.
- Teachers are busy and not technical. Setting an assignment for a class should take well under a minute.

## What already exists — do not reinvent

Challenges (reading lists, quizzes, standings); projects and campaigns; the class-reading dashboard; a physical textbook request-and-issue system called **Dərslik sistemi**; badges and streaks; the reading diary where a pupil logs a page number and a note per sitting; a notification bell.

## Deliverable

A single self-contained HTML artifact, using the exact tokens from the attachment, showing:

1. **Teacher: creating an assignment** — the whole flow, kept short
2. **Teacher: tracking one assignment** across a class
3. **Teacher: where assignments sit** relative to the existing Sinif oxusu screen
4. **Pupil: what I owe**, wherever you decide that lives
5. **Pupil: one assignment**, and how it is completed
6. **Pupil at 390px**
7. **An overdue state**, both sides

Make it navigable so I can click through it.

Then, in prose below the artifact: state the line you drew between assignments and the existing challenges, what completion mechanism you chose and what it costs, and where a pupil first learns they owe something. Short and direct. If you think this module overlaps challenges more than I have allowed for, say so — I would rather hear it now.
