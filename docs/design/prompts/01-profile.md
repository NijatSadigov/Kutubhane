# Prompt 1 — Profile & personal space

> Attach `current-design.html` (and optionally the JPGs in `screens/`) to the same message, then paste everything below the line.

---

I need a design for the **profile module** of Fatalli, a school library platform that is already built, deployed and used by real secondary-school pupils (ages ~10–18) in Azerbaijan.

**I have attached `current-design.html`. Open it first.** It is the real design system transcribed from the running code — exact colour tokens, type, radii, shadows, live component markup, and screenshots of the screens as they look today. Your design must look like it belongs to that product. Use those tokens literally. Do not introduce a new palette, a new typeface, a fourth shadow, or a different visual language.

## What exists today

Look at the "Profile / Mənim rəfim" screenshot in the attachment. Today it is:

- A flat `#DCECEC` banner strip, 84px, **no image, not changeable**
- A 104px navy circle with the pupil's **initials** — not a photo, and there is no way to set one
- Name, @handle, three pills (school, class, reading level), a one-line bio, pinned badges
- A four-cell stat strip: books finished, pages read, average pace, current streak
- **Eight tabs**: Hazırda oxuduqlarım (reading now) · Rezervlərim (reservations) · Məndə olanlar (checked out to me) · Sevimlilərim (favourites) · Oxumaq istədiklərim (want to read) · Gündəlik və tarixçə (reading diary) · Sorğularım (my requests) · Qeydlərim (my notes)
- A right rail with a genre-mix chart and a yearly reading goal

The UI already draws a banner and an avatar, so the visual slots exist. **Nothing can actually be uploaded** — that functionality was never built.

## The three problems to solve

**1. The avatar and banner are decoration with no way to fill them.** Design the real thing: choosing, uploading, cropping, and what the defaults look like for a pupil who never sets one. The current initials-on-navy default is decent — do not throw it away without a reason.

**2. Eight tabs is too many, and I think the reason is that it is one list doing two different jobs.** Some of those tabs are a *workspace* — things that need me to act (books out, reservations, requests, what is overdue). Others are *identity* — who I am as a reader (what I love, what I want to read, what I have written, what I have finished). They are mixed together, so the screen reads as a pile. I would like you to take this apart properly. If you disagree with my split, say so and show me yours; what I care about is that the result is legible at a glance.

**3. Profiles should be visitable, and worth visiting.** A pupil should be able to look at a classmate's profile and see what they are reading, what they recommend, what they have earned. And a pupil should be able to make their own profile feel like theirs. Notice that solving problem 2 largely gives you this for free: the *identity* half is exactly the half that is shareable.

## Hard constraints

- **These are children, in a school.** Design the visibility model explicitly: who can see whose profile (same class? same branch? whole school?), what a visitor sees versus what the owner sees, and how a pupil makes themselves private. Show me the control, not just the idea.
- **Customisation must be bounded.** A free-form image upload on a children's platform is a moderation problem. The product already has a moderation queue for reviews. Decide — and show — whether banners are a curated set, an upload that gets moderated, or both, and design the states that follow from your choice.
- **Never shame a pupil.** Staff screens may rank pupils; a pupil-facing profile compares a reader to their own past, to an anonymous cohort average, or to a branch — never to a named classmate who is losing. A visited profile must not expose a child as a poor reader.
- **Three languages: Azerbaijani (default), Turkish, English.** Azerbaijani labels run 15–30% longer than English. Nothing may truncate. Design with the Azerbaijani strings from the attachment, not English placeholders.
- **It must work at 390px.** Pupils use phones daily.
- A profile must stay dignified when it is **empty** — a pupil who joined yesterday, has read nothing, has no badges and no photo. Design that state as carefully as the full one; it is the first thing every new pupil sees.

## What already exists — do not reinvent

Badges and streaks; reading challenges with quizzes and standings; a reading diary where a pupil logs a page number and a note per sitting; reviews with spoiler flags; a yearly reading goal; genre-mix stats.

## Deliverable

A single self-contained HTML artifact, using the exact tokens from the attachment, showing:

1. **My own profile** — the reorganised structure, at desktop width
2. **Someone else's profile**, as a classmate sees it — same page, visitor's view
3. **The customisation panel** — avatar, banner, whatever theming you propose, and privacy
4. **The workspace half** — wherever the action-requiring items ended up
5. **Mobile (390px)** of the profile
6. **The empty profile** of a brand-new pupil

Make it navigable — real tabs and buttons that switch between the views, so I can click through it.

Then, in prose below the artifact: explain how you regrouped the eight tabs and why, what visibility model you chose, and anything you think I have got wrong. Keep it short and direct. If something in my brief conflicts with good design for children, tell me plainly.
