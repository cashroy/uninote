# notes

Owner: milestone 3. The one note editor.

## Contract

- Add `load` to the `note` action. A note in a paper is an `items` row of type `note` plus a `notes` row. Create both in one `db.write`.
- `notes.body` is never lost. If two devices edit it at once, sync keeps the other version as a note with `conflictOf` set to this note's id. That copy has no title or paper of its own. Look for it with `db.notes.list({ where: { conflictOf: note.id } })` and offer both.
- Clean rendered Markdown before it reaches the page.
