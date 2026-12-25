# make

Owner: milestone 5. Summaries, study guides, formula sheets, flashcards and practice questions from documents.

## Contract

- Text becomes an ordinary note, plus a `summaries` row with its `sources` and `noteId`. Its `body` stays empty, since the
  note is the one that gets edited.
- Flashcards are an item of type `deck` (`deckId`) with a `decks` row and `cards`. Questions are an item of type `quiz`
  (`quizId`) with a `quizzes` row. Each card and question keeps the `source` it came from, if that was real.
- New cards have `state: 'new'` and no `dueAt`. `features/study` has the screens for decks and quizzes.
- `<MakeDialog>` can be opened from elsewhere: `first` picks what to make, and `like` a past paper whose style questions
  follow. The past paper is sent after the material as an example only, and never becomes the source of a question.
- `papers/items.ts` moves, renames, deletes and restores the deck or quiz along with its item.
- Nothing is saved until the student presses Save. Long documents are made from a range of pages that fits.
