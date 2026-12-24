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

A year of 200 written lectures would add about 80 MB to every snapshot. Sync should move ink into its own files before
then. Chunks are ready for that: one that is no longer growing almost never changes.

### Changing the format

Never change what an entry means. Add a new kind, or raise `VERSION` in `codec.ts` for something older apps could not
skip. A chunk of a newer version is kept, not shown, and never rewritten.

## The pencil test

`lab/index.html` is a page to open on a real iPad with a Pencil. It has no storage and no network.
