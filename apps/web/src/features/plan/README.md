# plan

Owner: milestone 6. Tasks and deadlines, the timetable, and calendars in and out.

## Contract

- Route `/plan`, with `?view=list|week|month`, `?date=` and `?task=`. Make links to a task with `paths.task(id)`.
- **To add a task from another feature** use `addTask` from `tasks.ts`, so that its week and weight are right. `readQuickAdd`
  turns a line of plain words into the same values, with what it was unsure of in `doubts`.
- To add classes (a timetable read from a photo, say) write `classes`, one record for each weekday, after `keepZone(db)`.
- `usePlan()` gives everything in the plan without archived papers.

## Times

Classes and deadlines are kept as the clock on the wall at the university (`settings.timeZone`, set the first time a time
is saved). So a 9 am class stays at 9 am when the clocks change or the student travels. Use `usePlanClock()` for `today`
and `now` with them, never the device's. `instantOf` and `zonedParts` in core turn them into moments to compare.

## Repeats

A repeating task is one record. Ticking it makes the next, with the id `<series>~<date>`, so two devices make the same
one. Later dates are only shown, not stored.

## Weights

The weight of a task is its line in `assessments`, joined by `taskId`. Clearing it or deleting the task never removes a mark.

## Calendars (`calendar/`)

- `link.ts` keeps the Moodle link in `db.local` only. **It holds a secret: never put it in a synced table, an address or a
  message.** It is sent to `/api/ics` in the body. While the app is open it is checked about every six hours.
- `ics.ts` reads files from outside. Everything is capped, and bad entries are skipped and counted. Daily and weekly
  repeats are followed; for others only the first date comes in, and the student is told.
- `import.ts` gives each event an id made from its UID, and keeps what the calendar said last time in `imported`. A field
  is updated only while the student has not changed it. Ticks and deletions stay. Nothing is ever deleted: what has gone
  from the calendar is marked.
- `export.ts` writes the plan as a file.

## Not here yet

- The link in the desktop app, which has no Worker at its own address. It offers a calendar file instead (milestone 9).
- Quick add reads English only.
- The real University of Waikato Moodle was offline when this was written, so only made-up calendars have been tried.
