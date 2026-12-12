# Design pack

Everything needed to brief a design model on a new Fatalli module without it
inventing a different product.

## Files

| File | What it is |
|---|---|
| `current-design.html` | **The attachment.** Self-contained — every screenshot is inlined, so it travels as one file. Open it in a browser to read it yourself; attach it to a design conversation to anchor the work. |
| `current-design.src.html` | The same document with the images as `IMG:` placeholders. Edit this one, then rebuild. |
| `screens/*.jpg` | The six screenshots on their own, if you would rather attach images directly. |
| `prompts/01-profile.md` | Brief: profile, avatar/banner, the eight-tab problem, public profiles. |
| `prompts/02-ematerials.md` | Brief: e-materials and the in-app reading surface. |
| `prompts/03-assignments.md` | Brief: teachers setting and tracking reading work. |

## Using it

One module per conversation. Attach `current-design.html`, paste the prompt
body (everything below the `---`), send.

Do not paste all three briefs at once. Each is a full design problem, and the
profile one should land first — the other two both hang off it.

## Rebuilding after an edit

Edit `current-design.src.html`, add or replace screenshots in `screens/`, then:

```sh
python -P tools/design/build-reference.py
```

## Keeping it honest

The value of the attachment is that it is transcribed from the running code
rather than from a memory of it. That stops being true the moment the app
changes and this does not. When tokens move in `library-frontend/src/mrb/theme.js`
or `src/staff/theme.js`, move them here too, and retake the screenshots.
