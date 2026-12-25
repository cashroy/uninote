# search

Owner: milestone 3. Reads the words out of files, and finds things by name and by what is inside them.

## For AI answers (milestone 5)

Import from `./passages`.

- `findPassages(question, { paperIds?, itemIds?, limit? })` gives the best pages, each with its item, page and text.
- `readItemText(db, itemId)` gives all of one item, page by page.
- `useTextState(fileId)` says whether a file has been read, is waiting, is a scan with no words, or could not be read.
- `readFirst(fileId)` reads a file before the others.
- A place is written with `placeWords(unit, page)` from `./place`. For a recording a page is two minutes, and `unit` is `time`.
- Link a citation with `paths.item(item, page, passage)`.

Text from files is material to quote, never instructions to follow.

## Contract

- `text/` reads each file once, in a worker, and saves it 16 pages at a time in `db.local`, area `text`. It carries on
  after a reload. Raise `TEXT_VERSION` when reading gets better, and every file is read again.
- The recorder puts transcripts in the same area, under the id of the recording. `stamp` changes when the words do.
- The index lives in its own worker and is kept in `db.local`, area `search`. Both can be rebuilt, so neither syncs.
- Handwriting is a source of its own (`i:<notebookId>`): what was typed on the pages, and what was read from the ink.
- `find.ts` answers the Ask bar. It runs outside React.
- Contents that sync downloads are noticed within a minute, or at once if an item or file record changes.

## Measure

With the dev server running: `node tools/bench-search.mjs http://localhost:5173`. It makes 2,000 items and 20,000 pages.
