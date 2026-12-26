# papers

Owner: milestone 3. Papers, their weeks, and adding and organising the files in them.

## Contract

- Routes `/papers` (last paper, or a list), `/papers/all` (order, archive, delete), `/papers/deleted` and `/papers/:paperId`.
- Other features add tabs with `paperTabs`, and read the paper with `usePaper()` from `./usePaper`.
- `PaperDialog` is also used by the shell. Keep its props.
- `add.ts` is the one way in for files: dropped, pasted, picked, or from another feature. It guesses the type and week
  (`guess.ts`), notices duplicates, and explains what could not be added. The tray shows the result and takes it back.
- `items.ts` moves, renames, deletes and restores. Every change returns its undo. `useItemMenu` is the menu on an item,
  including other features' `itemActions`.
- Deleted things can be brought back for 30 days. After that, or with Empty, `purgedAt` is set and the contents are
  freed. The record itself stays, because sync needs to know it was deleted.
