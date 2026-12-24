# viewer

Owner: milestone 3. Opens a file, note, recording or link in the full window.

## Contract

- Route `/items/:itemId?page=N&text=...`, built with `paths.item(item, page, passage)`. It opens at the page and marks
  the passage. Ask and Study link this way, so keep it working. Slides and sheets count as pages.
- `fullWindow` means no header or tabs: the page needs its own way back.
- Contents come from `useFiles()`. `read` looks on this device. `open` also downloads from Drive while signed in.
- Each kind of file loads its own code, only when one opens. `format.ts` decides which.
- **Every file is hostile.** Word, PowerPoint and Excel files are read into plain data in a worker, and React draws that
  data. No HTML from a file is ever put on the page, no script or macro runs, and no outside picture is fetched.
- PDF.js draws PDFs with scripting off, and the fonts and character maps are ours.
- Other features draw on the pages of PDFs and slides with `pageOverlays` in their description. `overlay.ts` has the
  types and says how: an element over each page on screen, its size in points, the scale and offset, and when it is
  shown, hidden and zoomed. The file is never changed.
- The last page is kept in `db.local`, area `viewer`, so each device remembers its own place.
