# plan

Owner: milestone 6. Agenda, week and month, the timetable, and calendar import and export.

## Contract

- Route `/plan`. Add `load` to the `task` action.
- Tables: `tasks`, `events`, `classes`, and `terms.breaks`.
- When importing, set `source` and `externalId` so that importing twice updates instead of duplicating.
- Write dates with `useDates()`.
