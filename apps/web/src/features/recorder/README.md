# recorder

Owner: milestone 8. Lecture recording and transcripts.

## Contract

- Add `load` to the `record` action. Tables: `recordings`, plus an `items` row of type `recording`.
- Audio goes through `useFiles().add`, which hashes the whole file in memory. Check that with long recordings on an iPhone.
