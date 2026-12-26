# study

Owner: milestone 7. Cards, questions, what you know, and test prep. Everything works with no AI and no connection.

## Where things are

- `/study` and a paper's Study tab are both `StudyHome`. `nextUp` picks the one thing on top: a clock that is running,
  cards, a sitting that was begun, questions missed, a set not tried yet.
- `/study/cards` goes over cards (`paths.studyCards`: due ones, or `all`, in a deck, paper, test or topic).
- `/study/questions/:id` is one sitting (`attempts`): one at a time, against the clock, or how it went.
- `/study/test/:id` is a test or exam from `tasks`.
- `DeckView` and `QuizView` are the screens for `deck` and `quiz` items. The frame and `SourceLink` are in `features/make`.
- `TodaySection` fills the `today` slot. New cards a day is in Settings.
- The logic has no screen in it: `@uninote/core/study`. Import from there, not from `@uninote/core`, to keep it out of the first load.

## Cards

- The memory model is FSRS-6 from `ts-fsrs` (MIT, with `@open-spaced-repetition/srs-kit`, BSD-3-Clause; about 3 KB). Steps
  within a day, due dates and everything else are ours, in `schedule.ts`. It aims for 90% remembered, at most a year apart.
- `answerCard` writes one `reviews` row and all of a card's scheduling in one transaction. Never write those fields elsewhere.
- **Reviews are the truth.** `card.reps` says how many answers a card was built from. When two devices answered the same
  card offline, both rows arrive, the count is off, and `settleCards` works the card out again from all of them, the same
  on every device. If fewer rows than `reps` are here, the rest are still coming, so the card is left alone.
- Undo removes the row and works the card out again, so it also works after another device answered.
- Days are days on the device's clock. A card due on a day is stored as noon that day, so a clock change or a short
  flight does not move it.

## Questions

- An attempt lists its questions from the start, with a mark of null. Null is not wrong: it does not count for anything.
- Choices are marked at once. Short answers are marked by the student. AI can compare them only when pressed (`mark` in
  `packages/ai`), says what it thinks, and never sets the mark.
- With `minutes` set, the clock starts at `startedAt` and keeps going while the app is closed. Marks come at the end.
- An attempt with no `quizId` takes questions from any set in its paper: missed ones, or a test's.
- What is typed for a short answer is a draft on this device (`db.local`, `study-drafts`) until it is compared.

## What you know

A topic is the document a card or question came from, else the question's `topic`, else its set's name. Only the last answer
to each counts, and a card also fades with time. Fewer than five tried says "Too early to say", unless that is all there is.

## Test prep

`tasks.coverage` holds item ids and `tasks.prep` the day each was ticked off. `planPrep` works the days out fresh each time
from what is left, so nothing is ever overdue. It starts at most three weeks before. Test days use `usePlanClock()`.

## Known limits

- `attempts.answers` is one field. The same sitting continued on two offline devices keeps the answers of one of them.
- A question belongs to one topic, so a test that covers only part of a document counts all of it.
- There is no import from Anki files. Two columns copied from a spreadsheet or another app work in quick entry.
