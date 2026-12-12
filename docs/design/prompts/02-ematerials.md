# Prompt 2 — E-materials and the reading surface

> Attach `current-design.html` (and optionally the JPGs in `screens/`) to the same message, then paste everything below the line.

---

I need a design for an **e-materials module** in Fatalli, a school library platform that is already built, deployed and used by real secondary-school pupils (ages ~10–18) in Azerbaijan.

**I have attached `current-design.html`. Open it first.** It is the real design system transcribed from the running code — exact colour tokens, type, radii, shadows, live component markup, and screenshots of today's screens. Your design must look like it belongs to that product. Use those tokens literally.

## What exists today

The library is physical. A book has copies; a pupil reserves one, a librarian issues it, the pupil reads it and logs progress by hand — a page number and a note per sitting — in a screen called **Gündəlik** (the reading diary). Those logged pages drive almost everything a pupil sees: the progress bar on their shelf, pages-read totals, average pace, streaks, badges, class standings, the branch league.

A book record can already hold a file (`ebook_url`), and the system accepts PDF uploads. **There is no reader.** Nothing opens the file. That is the gap.

## What I want

Pupils should be able to read e-materials inside the platform — and the reading they do there should count exactly like the reading they do on paper.

## The design problem that matters most

**Progress must flow into the existing reading diary, not alongside it.**

If the e-reader keeps its own notion of progress, the product ends up with two parallel systems: a pupil has "pages read" on paper and "pages read" on screen, their streak counts one and not the other, and the class dashboard shows a child as idle while they are reading every night. That would be a serious design failure.

So: a pupil reading on screen produces the same kind of record a pupil reading on paper produces — a page reached, and optionally a note. The difference is that on screen it can be captured automatically instead of typed. Design how that feels. Consider what happens when a pupil reads the same title in both forms, and whether an automatic record and a hand-typed one should look different in the diary.

## Questions I want your design to answer

- **What is an e-material?** Today a book has a countable number of physical copies, and the catalogue shows "1 / 3 mövcuddur" (1 of 3 available). Does a digital item have copies at all? If it is unlimited, how does the catalogue card express that without looking broken next to a physical title? If a school licenses a fixed number of simultaneous readers, that is a different and more interesting card.
- **Where does a pupil find them?** Inside the existing catalogue as a facet, or somewhere of their own? Argue for one. Note that the staff console already has a domain called **Dərslik sistemi**, which is *physical textbook distribution* — so whatever this module is called in Azerbaijani must not be confusable with that.
- **What does the reading surface look like?** This is the one screen in the product where the platform's own chrome should get out of the way. It still has to be recognisably the same product when the chrome comes back.
- **Notes and highlights.** The diary already takes a note per sitting. Reading on screen makes highlighting natural. Decide whether a highlight is a new object or just a note with an anchor, and design the lighter of the two.
- **Phones.** A pupil will read on a 390px screen on a bus. For many of them it will be the primary surface, not the fallback.
- **Getting them in.** Design the librarian's side too: how a staff member adds an e-material, what formats, what happens to a file that fails. Librarians are not technical.

## Hard constraints

- **Three languages: Azerbaijani (default), Turkish, English.** Azerbaijani labels run 15–30% longer. Nothing may truncate. Design with the Azerbaijani strings from the attachment.
- **Two shells.** Pupil-facing screens use the light reader app; librarian-facing screens use the dark-rail staff console. Do not blend them. The attachment shows both.
- **Covers come in two forms** — real images and typographic placeholders hashed from the title. Any new surface must handle both.
- **Status is colour and words**, never colour alone.
- Assume unreliable connections and shared or old devices.

## What already exists — do not reinvent

Reading challenges with reading lists, quizzes and standings; projects and campaigns; badges and streaks; reviews with spoiler flags; a moderation queue; the reading diary described above.

## Deliverable

A single self-contained HTML artifact, using the exact tokens from the attachment, showing:

1. **How an e-material appears in the catalogue**, sitting next to physical books
2. **The e-material's detail page** — what replaces "reserve" and the availability pill
3. **The reading surface**, desktop
4. **The reading surface at 390px**, which is the one that really matters
5. **Progress and notes landing in the diary** — the existing diary screen with screen-read entries in it
6. **The librarian's add/manage screen**, in the staff shell

Make it navigable so I can click through it.

Then, in prose below the artifact: explain your answer to the copies question, where you put the module and what you would call it in Azerbaijani, and how automatic progress reaches the diary without producing a second progress system. Short and direct. Tell me if you think part of this is the wrong shape.
