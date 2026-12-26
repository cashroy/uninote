# today

Owner: milestone 6. The home screen.

## Contract

- Route `/`. In order: one thing to start with, classes, the next 7 days, and the papers.
- The suggestion is `suggest()` in `features/plan/tasks.ts`. It is a plain rule (late first, then weight over time left), and
  the reason is always shown next to it.
- It reads everything through `usePlan()` and writes through `useTaskActions()`. Nothing is stored here.
- Keep `<InstallHint />`, which warns iPhone users whose browser may clear their data.
