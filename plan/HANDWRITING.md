# UniNote 2: iPad and handwriting

Added by the owner on 24 Dec 2026: UniNote on iPad, as the same installable web app, working offline and online,
with a really good handwriting option.

## What the popular apps do

From their App Store pages, feature pages and visible reviews (24 Dec 2026). We learn from what they do. We do not
copy their code, artwork, templates, names or screens.

| App | What it is loved for | What people pay for or complain about |
|---|---|---|
| Goodnotes | Notebooks, tape for self-testing, editing handwriting like text, shapes, audio, search | Free plan stops at 3 files; collaboration and more on yearly plans |
| Notability | Tap a stroke to hear what was said then; quick, minimal tools; graphs; study tools | Free plan stops at 5 notes; several priced tiers; reviewers ask for layers and an outline |
| Noteful | Layers, tags, tabs, a one-off price | Pro needed for some tools; layer locking called awkward |
| MyScript Notes (was Nebo) | Turning writing and maths into text and LaTeX; reflow; scratch out to erase | Free version is limited |
| Apple Notes | Already there, quick, free | Not built around papers and slides. Not studied in detail |
| OneNote | Free on every device, ink to text and maths | iPad details not verified |

**In nearly all of them, so we need it:** pens and highlighter, lasso, two kinds of eraser, PDF import and markup,
shapes that straighten, paper templates, handwriting search and conversion to text, PDF export, sync, side by side.

**Our angle:** no note limits, free, and handwriting that knows which paper and week it belongs to. Slides, ink,
recording, cards and deadlines are in one place, which none of these does around a uni paper.

## What we build

**Writing**
- Pen, ballpoint, fountain, pencil and highlighter, with pressure and tilt. Three saved favourites, custom colours and widths.
- Erase by stroke, by touch, or highlighter only. Scratch out to erase.
- Lasso: move, resize, recolour, copy, delete, convert, make a card. Circle and hold to lasso without changing tool.
- Draw and hold for a clean line, arrow, circle, box or triangle. A ruler.
- Two-finger tap to undo, three to redo. Fingers scroll and zoom, only the pencil writes, unless finger drawing is on.
- A zoom box for small, neat writing. A left-handed option.

**Paper**
- Notebooks of pages, or one endless page. Blank, ruled, grid, dotted, Cornell and maths templates, all drawn by us,
  in white, cream and dark. Mixed templates and page thumbnails to reorder, copy, rotate and delete.
- Images, typed text boxes and links to other notes on the page.
- **Write on slides and PDFs** without changing the original, and add blank pages between slides.
- **Three layers at most**, kept simple: document, notes, extra. Each can be hidden or locked.

**Studying**
- **Tape**: cover part of a page, tap to reveal. Works as quick self-testing and can become cards (milestone 7).
- **Ink with audio**: while a lecture records, strokes remember the time. Tap a word to hear that moment, or watch
  the page replay (with milestone 8).
- **Search handwriting**, and convert a selection to typed text or LaTeX.
- Side by side: a document, note or Ask next to the page.
- Export to PDF with real vector ink and searchable text. Present full screen with a laser pointer.

**Not now:** live collaboration, sticker shops, template shops, animated anything.

## Reading handwriting

Safari has no built-in handwriting reader for web apps. In this order:
1. A small open model on the device, only if tests show it is accurate and fast enough on an iPad and its licence allows
   it. English first. Report the error rate honestly.
2. Otherwise the AI engine from milestone 5, a page at a time, when the student asks or has turned on automatic reading.
   It uses the shared daily allowance or their own key, so it must say so.

Recognised text is stored next to the ink, never replaces it, and feeds search and Ask. Writing, organising and
exporting must work fully without any recognition.

## Pencil input: what others have already proven

The owner has no iPad or Pencil, so this build leans on what other developers found on real ones. Researched 24 Dec
2026. **Seen** means someone reports it working on a real iPad; **reasoned** means it makes sense but was not shown there.

| Problem | What to do | Evidence |
|---|---|---|
| Fast strokes go missing, often every second one. Scribble takes the touch and the page never hears of it | Cancel `touchstart` and `touchmove` in non-passive capture listeners when `touchType === 'stylus'`. Pointer events still arrive. Leave fingers and text fields alone | **Seen**: [game-drawing-duel 372](https://github.com/davidzenisu/game-drawing-duel/pull/372) (strokes lost again with the fix off), [Boardcraft 152](https://github.com/marc2016/Boardcraft/pull/152) (Scribble on), [ng_2616 43](https://github.com/jphacks/ng_2616/pull/43). Apple's [bug 217430](https://bugs.webkit.org/show_bug.cgi?id=217430) is marked fixed, but it was still [reported on iPadOS 18.5](https://github.com/flutter/flutter/issues/172865) |
| Safari cancels a stroke halfway | A cancelled **pen** stroke is kept as drawn. A cancelled finger touch is dropped | **Seen**: Boardcraft 152 |
| The start or end of a stroke never arrives | A pen move with the tip down and no stroke open starts one. A new stroke closes one left open. Ignore stray moves just after a stroke ends | **Seen** as part of ng_2616 43; also tested in emulation elsewhere |
| Double-tap zoom, magnifier and selection interrupt | On the page surface: `touch-action: none`, no selection, no callout. We do finger scrolling and zooming ourselves | **Seen**: game-drawing-duel 372 |
| Ink trails behind the pencil like elastic | Nearly no smoothing while writing, then tidy the line when the pencil lifts, without a visible jump. Heavy live smoothing was the cause, not Safari | **Seen**: ng_2616 43 |
| Lines are choppy | Use the in-between points, sorted by time because Safari may give them out of order. Draw once a frame | **Reasoned**; order problem [reported](https://github.com/WebKit/standards-positions/issues/374) |
| A gap remains at the tip | Offer a short guessed tail that is redrawn next frame and never saved. Off until measured | **Reasoned** |
| Slow screens drop points | Keep saving, recognition and page drawing out of the way of the pencil: cached finished ink, work in a worker | Goodnotes [describes](https://web.dev/case-studies/goodnotes) moving canvas work to workers |
| Two fingers leave stray marks | Fingers never draw while a pencil is in use. If finger drawing is on, wait a moment for a second finger | Open [complaint](https://github.com/excalidraw/excalidraw/issues/4568) in Excalidraw |
| Pen treated like a fat finger | A pencil is precise: small hit areas on the page, large buttons only for fingers | Open [issue](https://github.com/tldraw/tldraw/issues/10398) in tldraw |
| Quick letters erased by scratch-out | Ignore scratch-out for strokes under 250 ms and ask for several clear reversals | **Seen**: ng_2616 43 |
| Writing froze for about ten seconds with Scribble on | tldraw had this; a later version no longer did, but what fixed it is not recorded. Put it on the tester's list | [tldraw 5813](https://github.com/tldraw/tldraw/issues/5813) |

Not available to web apps on iPad as far as we can find: the system's own fast ink trail (the Ink API is only
confirmed on Edge for Windows). `desynchronized` is accepted by Safari, but nobody shows that it helps. **Nobody we found
has published pencil delay in Safari in milliseconds**, so never claim a number.

### Code we may use

| Project | Licence | Use |
|---|---|---|
| [ink-stroke-modeler](https://github.com/google/ink-stroke-modeler) by Google | Apache-2.0 | Smoothing and guessing ahead, made for handwriting. A [TypeScript port](https://github.com/WhiteboardCX/ink-stroke-modeler-ts) exists: read it before trusting it |
| [perfect-freehand](https://github.com/steveruizok/perfect-freehand) | MIT | Stroke outlines with pressure |
| [js-draw](https://github.com/personalizedrefrigerator/js-draw), [Excalidraw](https://github.com/excalidraw/excalidraw), [signature_pad](https://github.com/szimek/signature_pad), [Atrament](https://github.com/jakubfiala/atrament) | MIT | Reference and small parts |
| Saber, Rnote, Xournal++ | GPL | Look at how they behave. Copy no code |
| tldraw | Its own licence | The same: no code |
| Goodnotes, Notability and other closed apps | Closed | Public behaviour only. Nothing taken apart |

Projects with no licence count as closed. Keep licence notices for anything used.

### Before launch

Handwriting is labelled **Beta** until at least one person with an iPad and Pencil has used the test page and written
a full page of real notes. If nobody can, it launches as Beta and says so.

## Limits of a web app on iPad

Known: Safari 18.2 and later gives pressure, angle and the in-between pencil points. Once installed to the Home
Screen, storage is kept more reliably, and all of it works offline.

**Not proven, must be measured on a real iPad before we build on it:**
- Delay between pencil and ink. Native apps have access to lower-delay drawing that Safari may not offer.
- In-between points reported out of order (an open WebKit report).
- Scribble, Apple's handwriting-to-typing feature, swallowing fast strokes. The reliable fix reported is a setting only
  the user can change, so detect it if possible and explain it simply.
- Pencil hover, double tap, squeeze and barrel roll. Assume none are available; everything needs a visible button.
- Palm touches, accidental selection and the magnifier, edge swipes, canvas memory on older iPads.
- Recording stops or not when the app is in the background or the screen locks.

If the pencil delay is not good enough after real effort, tell the owner plainly. The fallback is a thin native iPad
app around the same notes, which needs an Apple Developer account.

## Engineering

- `packages/ink`: the engine, with no React and no app knowledge. Input, smoothing, stroke shapes, hit testing,
  shape recognition, rendering, history, PDF export. `apps/web/src/features/ink`: the screens.
- Ink is stored as **vector strokes**, never as pictures. Store what the pencil did, not only the drawn shape, so
  looks can improve later.
- **Strokes merge like records.** Two devices can write on the same page offline and nothing is lost. Strokes are added
  or removed, never edited in place. Pack them tightly: a lecture can be tens of thousands of strokes, and the change
  log and Drive snapshots must stay small. Agree the format with milestone 2's sync before merging.
- Every stroke is saved within a second of the pencil lifting, and survives the app being closed.
- Live ink is drawn on its own layer; finished ink is cached in tiles. Only draw what is on screen.
- Targets on a normal iPad: a steady 60 frames a second while writing, opening a 100-page notebook in under a second,
  no slowdown on a page with 5,000 strokes.

## iPad layout

- Landscape and portrait: papers along the top, like the computer. Narrow windows (Split View, Slide Over, Stage
  Manager) use the phone layout, and switching between them never loses your place.
- Touch sizes at every width: 44 px targets whenever the pointer is a finger, not only below the phone breakpoint.
- Opening a page hides everything except a thin toolbar, which can sit at the top, left, right or bottom.
- Works with a keyboard and trackpad, including the shortcuts from the computer version.
- Handwriting also works with a mouse, trackpad, touch or Surface pen elsewhere, and can be read on iPhone.
