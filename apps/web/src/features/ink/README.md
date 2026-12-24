# ink

Owner: milestone 12. Handwritten notes: the screens. The engine is `packages/ink`, with its own README.

## Contract

- A handwritten note is an `items` record with `type: 'notebook'` and a `notebookId`, so it sits in a paper and week,
  and is renamed, moved, searched and deleted like any other item.
- It opens at `/items/:itemId?page=N` through the `itemViews` slot in `app/feature.ts`. `beside` in the same slot is
  the small version shown next to another note. Give typed notes a `beside` view and they can be shown there too.
- `joins.ts` is where reading handwriting and making cards connect.
- Everything here loads only when a handwritten note is opened or made.

## Worth knowing

- The page is drawn outside React. `store.ts` tells React when the board has changed.
- Every gesture has a button. Never add something that needs a double tap, squeeze or hover.
- Pens, toolbar place and other habits stay on the device (`prefs.ts`), because an iPad and a laptop want different ones.
- It says **Beta** until someone with an iPad and Pencil has used the test page and written a full page of real notes.
