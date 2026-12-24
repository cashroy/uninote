# viewer

Owner: milestone 3. Opens a file, note, recording or link in the full window.

## Contract

- Route `/items/:itemId?page=N`, built with `paths.item(item, page)`. Ask and Study link to pages this way, so keep it working.
- `fullWindow` means no header or tabs: the page needs its own way back.
- Contents come from `useFiles().read(record)`, which is undefined when they are not on this device yet.
- PDF and slide code must load only when a document opens.
