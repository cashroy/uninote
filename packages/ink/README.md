# Ink

The handwriting engine. No React and no knowledge of the app's screens, which live in `apps/web/src/features/ink`.

## How writing is stored

Three tables in `packages/core`. All of them sync like any other record.

| Table | One record is |
|---|---|
| `notebooks` | A set of pages, or the writing on top of a document (`itemId`). Its title and week are on the `items` row |
| `inkPages` | One page: its place in the order, size, template, colour |
| `inkChunks` | Writing on one page, from one sitting in one window |

**Everything on a page is an element**: a stroke, shape, tape, text box, picture or link. Elements are added or
removed, never changed. Moving something removes it and adds a copy that keeps its original time.

**A chunk grows by adding fields.** Each save (0.4 s after the first unsaved stroke) adds one new field, `p0`, `p1`
and so on. Only the window that started the chunk ever adds to it, and opening a page always starts a new chunk. So
two devices never write the same field, "newest field wins" has nothing to choose between, and the change log carries
each stroke once. After 64 parts or 32,000 characters a new chunk starts.

**A page is everything added, minus everything removed.** Both only grow, so changes can arrive in any order, twice,
or late. When two devices erase the same stroke it is simply gone. When two devices move the same stroke, both moved
copies stay: a double is easy to delete, a lost stroke is not. The same goes for text boxes edited in two places.

**Undo** adds a copy with a new id rather than taking back a removal, so a removal is always final. History is kept in
memory for the sitting.

**Pictures** are ordinary files that have no item of their own. Each chunk lists the ones it holds in `files`, which is
indexed, so sync and "Recently deleted" can ask who shows a file without reading any other ink. Deleted pages and
notebooks count. Sync sends such a picture at once, and keeps its Drive copy while any ink lists it.

**Deleting a page** while another device is still writing on it: the page remembers how many parts it had, and comes
back if more turn up (`rescuePages`).

**Making room.** On leaving a page, parts that are more than half erased are rewritten without the erased strokes.
The list of what was erased always stays, so a device that has not heard yet cannot bring anything back, and any device
can do this at any time.

### Packing

A part is text (base64, because records are plain JSON) around these bytes: a version, then entries of kind, length and
contents. An app that meets a kind it does not know skips it, leaves it untouched, and says the page needs an update.

For each stroke we keep what the pencil did, not the shape we drew, so the look can improve later: position to 1/32
point, pressure in 64 steps, lean and direction in 32, time to 4 ms. Samples that a straight line between their
neighbours already gives to within 0.1 point (0.035 mm) are left out. The rest are stored as the difference from where
the pencil was heading, in as few bits as each list needs.

### Sizes

Measured with invented handwriting that copies a 240 Hz pencil (`npx vitest run --config packages/ink/measure.config.ts`).
Real pages will differ; measure again with the owner's.

| | 60 minutes at 22 words a minute | A very full hour |
|---|---|---|
| Strokes | 6,773 | 19,504 |
| Packed | 64 bytes a stroke | 63 bytes a stroke |
| Local database | 730 KB | 2.0 MB |
| Change log on the device | 1.0 MB | 2.7 MB |
| Change log in Drive | 402 KB | 1.1 MB |
| Snapshot in Drive | 390 KB | 1.1 MB |
| The same samples as plain numbers | 8.0 MB | 23 MB |

A year of 200 written lectures is about 80 MB of snapshot. Sync cuts snapshots into parts and sends only the ones that
changed, so a finished chunk must stay exactly as it is. Only making room rewrites one, and only when it frees 4,000
characters or more on that page.

**Deleting frees the ink later.** A deleted notebook is only marked. `features/ink/purge.ts` empties its ink 30 days after it
was emptied from Recently deleted, or 60 days after it was deleted. An hour of writing is about 730 KB, plus 390 KB in Drive.

- It runs a few minutes after opening. With an account it only runs when this device synced in the last 10 minutes, so that
  it knows whether another device brought the notebook back.
- The chunk's record stays and its parts become `''`. The fields are never removed: a late copy would fill them again.
  `rescuePages` counts parts by field, so emptied ones still count. Lists of erased strokes inside a part go with it, which
  is safe because everything the part added goes too.
- **What is left for milestone 10:** a device that was offline for more than a month, brought the notebook back there and
  only then connects gets it back with no ink in the parts that were emptied. Closing that gap needs to know when every
  device last synced. Pages deleted one by one from a notebook that is kept are not emptied either.

### Changing the format

Never change what an entry means. Add a new kind, or raise `VERSION` in `codec.ts` for something older apps could not
skip. An older app never rewrites a part that it does not fully understand: a newer version, an unknown kind, pen, shape
or layer, or more at the end of an entry than it expected. It keeps and syncs that part unchanged. It shows what it can.
A newer app must add new parts and leave old ones in the format they had.

## How it works

| File | What it does |
|---|---|
| `doc`, `session`, `chunks`, `codec` | The page in memory, saving it, and the packing above |
| `input` | Pointer events to strokes: which pointer writes, palms, cancelled strokes, two and three fingers |
| `hand` | What a stroke does with the chosen tool: write, erase, lasso, tape, hold for a shape, scratch out |
| `brush`, `templates`, `paint` | What each pen, page and element looks like. The screen and PDF use the same code |
| `board` | Many pages, scrolling and zoom, drawn in tiles. `timing` holds the time of recent frames |
| `pad` | One page or part of one, without scrolling. The zoom box and `overlay` are made from it |
| `under` | The pages of a document below the ink |
| `words` | Lines and words in handwriting, and the stamp of what was read |
| `pdf` | Vector PDF, with typed text that can be searched and room for hidden recognised words |

Rules that came from real iPad bug reports are in `plan/HANDWRITING.md`. The ones easiest to break by accident:

- Stylus touches are cancelled in capture listeners, or Scribble eats quick strokes.
- A stroke can start with a move, because the press sometimes never arrives.
- A cancelled pencil stroke is kept. A cancelled finger stroke is dropped.
- A stroke that starts with a move brings the in-between points that came with it.
- Fingers never write once a pencil has been seen, unless finger drawing is on.

## Smoothing: why we use our own

Ink trails like elastic when it is smoothed while writing. So the live line runs through the readings as they are and
ends at the newest one. Shake is taken out once, when the pencil lifts (`smooth`, then `thin`).

| | Behind the pencil while writing | When the pencil lifts | Work each frame |
|---|---|---|---|
| Ours | Nothing: ends at the newest reading | Letters move 0.13 points (0.05 mm), 0.31 at worst. Quick strokes 0.17, 0.39 at worst | Only the new readings, however long the stroke |
| [perfect-freehand](https://github.com/steveruizok/perfect-freehand) 1.2.3, MIT | About 3 ms as it comes (`streamline` 0.5), nothing at 0 | Jumps to the last point | The whole stroke again, so long strokes cost more |
| [ink-stroke-modeler](https://github.com/google/ink-stroke-modeler), Apache-2.0 | About 24 ms, hidden by a guessed end that is redrawn each frame | The guess becomes the line | Only the new readings, plus the guess |

**Only our row was measured** (`test/live.test.ts`, invented writing with extra shake, 240 readings a second). The others
were read, not run. Their delay is worked out from their default settings for a pencil at a steady speed: perfect-freehand
keeps 42.5% of the last distance at each reading, which settles at 0.74 of a reading behind; the modeler is a spring that
settles `springMassConstant` x `dragConstant` = 11/32400 x 72 s behind. All of this comes on top of the delay in Safari
and the screen, which nobody has published.

So neither is used, and no code was copied. The modeler is worth another look if real pages come out shaky. Use
Google's own: the [TypeScript port](https://github.com/WhiteboardCX/ink-stroke-modeler-ts) says in its notice that it was
written by an AI, so it would need checking against the original first.

## Joining it to other things

Nothing below needs a change in this package.

- **Writing on a document page.** The board takes `under`, which draws the pages of a document below the ink (`under.ts`).
  It keeps a picture of each page near the screen and a sharp one of the part being looked at, and lets go of the rest.
  `createOverlay` is for a single page that something else scrolls.
- **Recordings.** `PageSession.open(db, pageId, { hearing })` notes on each chunk which recording was going on (`heard`).
  `doc.heardAt(at)` gives the moment for an element's `at`. Ink that was already old when it was moved is not tied.
- **Tape as cards.** `tapeCards(doc, page)` gives the strip and the part of the page to show. Draw it twice with
  `renderRegion`, with the tape on and revealed.
- **Reading handwriting.** `words.ts`: `inkStamp` says whether ink changed since it was read, `bands` cuts tall pages up, and
  `placeWords` works out roughly where each recognised word is.

## Could a small model read handwriting on the device?

Looked at on paper on 24 December 2026. Nothing was run, and nothing has been added.

| Model | Licence | Mistakes | Size | Speed |
|---|---|---|---|---|
| [simple-htr for Xournal++](https://huggingface.co/PellelNitram/xournalpp-htr-simple-htr) | MIT for the model. The [project around it](https://github.com/PellelNitram/xournalpp_htr) is GPL 2, so do not copy its code | 5.6% of letters, 84.2% of words right, on its own validation split of IAM. Not a test score | 3.2 million parameters, so roughly 13 MB, or 3 to 4 MB when packed to 8 bits (our sum, not theirs) | Not stated. Made for devices without a graphics chip |
| [TrOCR small](https://huggingface.co/Xenova/trocr-small-handwritten), converted for browsers | MIT | 4.22% of letters on IAM, as [quoted in a later paper](https://arxiv.org/pdf/2606.23524). For the original, not the packed copy | 23.1 MB and 40.5 MB, packed to 8 bits | Not stated. It writes a letter or so at a time, so expect it to be much slower |

- Both were trained on IAM: neat English sentences on scanned forms. Neither reads maths, Greek or diagrams, and quick
  lecture notes will do worse than these numbers.
- simple-htr reads one word at a time, so it needs words cut out first. We have strokes and their times, which makes
  that easier than it is for a scan. TrOCR reads one line at a time.
- Either needs a runtime of several megabytes, loaded only when asked for.

**Suggestion for 12b:** use the student's own Claude account for reading, as planned, because it handles maths and
messy pages. Try simple-htr only for offline search, where one wrong letter matters less, and measure it on the
owner's own pages first.

## Speed

Measured on 24 December 2026 in Chrome's engine at iPad size with the processor slowed 4 times and a real graphics
chip, on the built app. 100 pages of invented writing, 66,618 strokes. **A real iPad may differ.**

| | Result | Target |
|---|---|---|
| Open a 100-page notebook | 0.3 to 1.1 s, usually about 0.7 | Under 1 s |
| Write on a normal page | 59 frames a second | 60 |
| Write on a page of 5,604 strokes | 59 to 60 frames a second | No slowdown |
| Scroll at reading speed | 52 to 54 frames a second | None set |
| Flick quickly through pages | 44 to 45 frames a second | None set |

On a PDF of 300 pages, measured on 26 December 2026 the same way, on a Snapdragon X Elite laptop:

| | Result |
|---|---|
| Open it to write | 1.7 to 1.9 s |
| Write on a page | 54 to 57 frames a second. Longest pause 0.33 s |
| Write on a page of 912 strokes | 55 frames a second. Longest pause 0.35 s |
| Scroll at reading speed, and flick | 45 frames a second. Longest pause 0.5 s, while a page of the PDF is drawn |
| Canvases on screen | 45 MB, the same after 75 pages. Pictures of PDF pages come on top, at most about 75 MB |

Without a graphics chip the drawing itself is several times slower.

## The pencil test

`lab/index.html` is a page to open on an iPad with a Pencil. It takes about five minutes, has no storage and no network,
and ends with a summary to copy and send back. Anyone with an iPad can do it. **Nobody has yet.**

Never seen on a real iPad, and only copied from what others report or replayed in tests: how close ink keeps to the
tip, palms, Scribble taking strokes, writing freezing for some seconds, pressure and tilt, the on-screen keyboard,
memory in a long session, and installing.
