# notes

Owner: milestone 3. The one note editor, stored as Markdown.

## Contract

- A note in a paper is an `items` row of type `note` plus a `notes` row. Create both in one `db.write`.
- `notes.body` is never lost. If two devices edit it at once, sync keeps the other version as a note with `conflictOf`
  set to this note's id. That copy has no title or paper of its own. `ConflictView` offers either or both.
- Typing is saved after a short pause, and straight away when the tab hides or closes (`save.ts`).
- A note pinned to a document has `itemId` set to that document's item. It shows beside it in the viewer.
- `MarkdownView` shows Markdown without editing it. Use it for any Markdown, AI answers included: it makes no HTML from
  the text, draws maths, and fetches nothing. Pictures must be files in the library.
- Links in the text: `uninote:items/<id>?page=N` opens an item, `uninote:files/<hash>` is a picture in the library.
- What the Markdown can hold is in `schema.ts` and `markdown.ts`. Change them together: a round trip must lose nothing.
