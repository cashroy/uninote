# focus

Owner: milestone 6. A study timer.

## Contract

- Route `/focus`. `paths.focusOn(taskId)` opens it with a task chosen.
- `focusService(db)` in `timer.ts` holds the running session. It stores when it started and the pauses, and works out what
  is left from the clock, so sleep, a background tab and a reload cannot make it wrong. Never count ticks.
- A session is saved in `focusSessions` when it ends, or when it is stopped after a minute or more. Its id is made at the
  start, so two windows save one record.
- The running session is in `db.local`, area `focus`, so it belongs to one device. Finished ones sync.
