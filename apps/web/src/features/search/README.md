# search

Owner: milestone 3. Finding things by name and by what is inside them.

## Contract

- `find.ts` answers the Ask bar. Milestone 1 matches the names of papers and items. Extend it with full text.
- Keep the index in `db.local`, area `search`. It can be rebuilt, so it must not sync.
- `find` runs outside React. It gets the open database from `data/open`.
