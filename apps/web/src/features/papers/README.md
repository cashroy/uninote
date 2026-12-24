# papers

Owner: milestone 3. Papers, their weeks and the files in them. Milestone 1 built managing papers and the week list.

## Contract

- Routes `/papers` (last paper, or a list), `/papers/all` (order, archive, delete) and `/papers/:paperId`.
- Other features add tabs with `paperTabs`, and read the paper with `usePaper()` from `./usePaper`.
- Add `load` to the `file` action, and provide `ask.files` for files dropped on the window or picked in the Ask bar.
- `PaperDialog` is also used by the shell. Keep its props.
