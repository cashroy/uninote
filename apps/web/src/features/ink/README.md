# ink

Owner: milestone 12. Handwritten notes: the screens. The engine is `packages/ink`, with its own README.

## Contract

- A handwritten note is an `items` record with `type: 'notebook'` and a `notebookId`, so it sits in a paper and week,
  and is renamed, moved, searched and deleted like any other item.
- It opens at `/items/:itemId?page=N` through the `itemViews` slot in `app/feature.ts`. `beside` in the same slot is
  the small version shown next to another note. Typed notes can be shown there too (`NoteBeside`).
- `joins.ts` has the shape of an action on a selection. The editor makes the list (`selectionActions`).
- **Writing on a PDF or slides** is the same editor inside a `DocumentContext`. Its notebook is `<itemId>-ink`, and each page
  `<itemId>-ink-<n>`, so two devices that both begin offline write on the same page. `paths.write(item)` opens it.
  Records are only made with the first stroke. `DocumentInk` shows the ink while reading.
- Everything here loads only when a handwritten note is opened or made.

## What it does with the ink

| | |
|---|---|
| `markUp.ts`, `exportPdf.ts` | A copy of the PDF with the ink on top. The only place that loads `pdf-lib`. Locked files and slides become pictures |
| `reading.ts`, `ReadInk`, `autoRead.ts` | Handwriting to text. Only a black and white picture of the strokes is sent, after asking. A page is sent again only when its ink has changed. A correction by the student is never overwritten by itself |
| `words.ts`, `Marks` | Typed and recognised words for search and AI, and marking them on the page. Marks are a good guess, not exact |
| `heard.ts`, `Listen` | Playing a recording from the ink, and showing the page as it was written |
| `tapeCards.ts` | Cards from tape. Ids come from the notebook and the strip, so doing it twice adds nothing, and a deleted card stays deleted |
| `purge.ts` | Frees ink that was deleted long ago. See the README of `packages/ink` |

Ink is tied to a recording only when both run in the same window.

## Worth knowing

- The page is drawn outside React. `store.ts` tells React when the board has changed.
- Every gesture has a button. Never add something that needs a double tap, squeeze or hover.
- Pens, toolbar place and other habits stay on the device (`prefs.ts`), because an iPad and a laptop want different ones.
- It says **Beta** until someone with an iPad and Pencil has used the test page and written a full page of real notes.
