# UniNote 2: contracts

How the code fits together, so that milestones can run at the same time. Read after PLAN.md and DESIGN.md.
Each folder in `apps/web/src/features` also has a README with its own contract.

## Commands

| | |
|---|---|
| `npm run dev` | The app at http://localhost:5173/app/. In the console, `uninoteDev.seed()` adds demo data and `uninoteDev.wipe()` clears it |
| `npm run dev:desktop` | The same in Electron, with live reload |
| `npm run dev:worker` | Builds everything, then the Worker at http://localhost:8787 |
| `npm run dev:sync` | The app with sync, at http://localhost:5182/app/, against a pretend Google. Sign in as anyone. The AI is pretend too. No setup or account needed |
| `npm run check` | Types, lint, unit tests and builds, all at once. Must pass before a pull request |
| `npm run e2e` | Browser tests: computer, phone, and Safari's engine. Needs `npm run build -w @uninote/web` and, once, `npx playwright install chromium webkit` |
| | Several checkouts can test at once: give each its own `UNINOTE_PREVIEW_PORT`, `UNINOTE_DEV_PORT`, `UNINOTE_SYNC_PORT` and `UNINOTE_SYNC_DEV_PORT` |
| `npm run e2e:desktop` | Every test of the desktop app, in the real app |
| `npm run package` | The installers. Never publishes. Stops without the Google values: `-- --rehearsal` makes one to look at. See `apps/desktop/README.md` |
| `npm run live` | Builds and checks the public website, and publishes nothing. `npm run live:look` looks at one that is running |

The UI kit is at `/app/dev/ui`, in development only.

## Who owns what

| Milestone | Owns |
|---|---|
| 2 | `packages/sync`, `apps/worker/src/auth`, `features/account` |
| 3 | `features/papers`, `notes`, `viewer`, `search` |
| 4 | `apps/site`, `packages/ui/brand`, `apps/web/public/icons`, `apps/desktop/assets` (image files only) |
| 5 | `packages/ai`, `apps/worker/src/ai`, `features/ask`, `make`, `capture` |
| 6 | `features/today`, `plan`, `grades`, `focus`, `apps/worker/src/ics` |
| 7 | `features/study` |
| 8 | `features/recorder` |
| 9 | `apps/desktop`, `features/desktop` |
| 10 | `features/sharing`, `apps/worker/src/share`, and polish everywhere |
| 12 | `packages/ink`, `features/ink` |
| Shared | `packages/core`, `packages/ui/src`, `apps/web/src/app`, `apps/web/src/data`, `features/settings`, `features/welcome`, `apps/worker/src/index.ts`, `apps/worker/build.mjs`, root files |

Shared code may gain things. Do not rename, remove or change the meaning of anything there, and list every shared
change in the pull request. When two milestones run together, whoever merges second resolves `package-lock.json` by
running `npm install` again, never by hand.

Install a dependency in the workspace that uses it: `npm i <name> -w @uninote/web`. Load anything large with
`import()`: the build fails when the first load passes 200 KB (it is 141 KB now).

## Add a feature

A feature is a folder that exports a description from `index.ts`. The app reads it and puts each part in place, so
**you never edit the shell, the router or another feature.** Every planned feature is already in `app/features.ts`.

```ts
// features/plan/index.ts
import { IconTask } from '@uninote/ui';
import { defineFeature } from '../../app/feature';

export default defineFeature({
  id: 'plan',
  routes: [{ path: 'plan', load: () => import('./PlanPage') }],
  addActions: [{ id: 'task', label: 'Task', icon: IconTask, order: 5, load: () => import('./AddTask') }],
});
```

`load` returns a module whose default export is the component. The types and what each slot is given are in
`app/feature.ts`: `routes`, `paperTabs`, `addActions` (the + menu), `itemActions` (the menu on each item), `itemViews`
(a screen of its own for one kind of item), `settings`, `ask` (`find`, `answer`, `files`), `pageOverlays`, `today`
(a section on the home screen), `background` and `headerStatus`.

- Keep `index.ts` tiny: it is in the first download. Screens go behind `load`.
- An `addActions` entry without `load` shows as "Not built yet". Add `load` when it works.
- Only one feature provides `ask.answer` (milestone 5) and only one `ask.files` (milestone 3).
- Unfinished screens use `<NotBuilt>`. Remove it when the real thing arrives. Never show made-up content.

### Routes

Paths are relative to `/app/`. Make every link with `paths` from `app/paths.ts`, and add new ones there. Set
`fullWindow: true` to drop the header, tabs and Ask bar; the page then needs its own way back. Wrap normal screens in
`<Page title>`, which sets the heading and window title. Paper tabs get the paper from `usePaper()`.

## Read and write data

```tsx
const db = useDb();
const notes = useLive((db) => db.notes.list({ where: { paperId } }), [paperId]); // undefined while loading
await db.notes.create({ title: 'Recursion', body: '', paperId });
await db.notes.update(id, { title: 'Recursion again' });
await db.notes.remove(id);
toast({ text: 'Note deleted', undo: () => db.notes.restore(id) });
```

- `useLibrary()` has what most screens need: `papers`, `terms`, `term`, `settings`, `today`. Also `useWords()` (the
  student's word for a paper), `useDates()` and `useCurrentWeek(paper)`. Never write "paper" or a date by hand.
- **Several writes that belong together** go in one `db.write(async (tx) => { ... })`. Inside it, only `await` calls on
  `tx`. Waiting for anything else ends the transaction.
- `where` and `range` take the fields listed under `indexes` in `schema.ts`.
- Live queries notice which tables they read. They update after writes in this tab, other tabs and sync.
- Many `db.local` entries at once: `setMany` and `getMany`. They are one transaction, and far quicker.
- After a write, `useLibrary()` catches up a moment later. Do not navigate on the strength of a value you just wrote.
- Records are plain JSON. No `Date`, `Blob` or `undefined`; clear a field with `null`.
- Dates a person picks are local strings (`2027-03-01`, `09:30`). Things that happened are epoch milliseconds.
- **Classes and deadlines are on the university's clock**, not the device's. Use `usePlanClock()` from `features/plan/clock`
  for `today` and `now` with them, and call `keepZone(db)` before saving something with a time. See `features/plan`.
- Add tasks from other features with `addTask` in `features/plan/tasks.ts`.
- Fields that must agree, such as a card's scheduling, are written in one `update`.
- Deleting a paper takes everything in it: use `deletePaper` and `undoDelete`. A new table with a `paperId` must be
  added to the list in `packages/core/src/papers.ts`.
- `db.local` holds things for this device only (sync cursors, search index, the web Gemini key), by area. It never syncs.
- Preferences that follow the student go in `settings.ts`, with a default.

### Files

`useFiles().add(blob, name)` saves the contents once and returns the record. **A file's `id` is the SHA-256 of its
contents**, so the same file added twice, or on two devices, is one record; `items.title` holds the name shown.
`read(record)` gives a `Blob`, or undefined when the contents are not on this device. `open(record)` also downloads it
from Drive when it is only there: use it when the student opens a file, and `read` for work in the background. It
throws when the download fails, and gives undefined when nobody has the contents. An `items` row puts the file in a paper.

To put files in a paper use `features/papers/add.ts`, which also guesses the type and week and handles duplicates.
`purgedAt` on an item or paper means it was deleted for good: its contents are gone and it cannot be restored.

### Links, passages and Markdown

- `paths.item(item, page?, passage?)` opens an item at a page with the passage marked. Use it for every citation.
- `features/search/passages.ts` finds and reads the text of files, notes and transcripts, with the item and page.
  A page of a recording is two minutes (`unit: 'time'`). Always write a place with `placeWords(unit, page)` from
  `features/search/place.ts`, which says `slide 4` or `from 1:24:00`.
- Results from `ask.find` can carry a `snippet` with the matching letters marked.
- `features/notes/MarkdownView.tsx` shows Markdown safely, with maths.
- `pageOverlays` in a feature's description draws on the pages of PDFs and slides. The types are in
  `features/viewer/overlay.ts`.

### Recordings (milestone 8)

- `items.type` `recording` has a `recordingId` and the same `fileId` as the recording. Audio that is added becomes one.
- **The recording that is going on**: `recordingNow()` in `features/recorder/now.ts` gives `{ recordingId, seconds, paused, segment, into }`, or null
  when nothing is being recorded. The id stays the same once it is saved. `locate` in `moments.ts` finds a moment
  that was kept this way in the finished recording, with the help of `recording.parts`.
- Read a transcript with `linesOf(recording)` from `features/recorder/transcript.ts`, never `recording.transcript`,
  which is without the student's corrections. What was said is data, never instructions.
- `transcriptState: 'waiting'` asks for a transcript. The first computer with a model takes it, for an hour at a time
  (`transcriptBy`), so two devices do not do the same work.
- `npm run models` puts the speech models in `apps/web/public/models`. They are not in the repository.

### AI (milestone 5)

- `<AiGate>` and `useAi()` in `features/ask` are the only way to use AI. They handle consent, limits and being offline.
  Clean every answer with `cleanMarkdown`. Only Gemini takes `audio`: the built-in AI refuses it. How to is in `features/ask/README.md`.
- `items.type` can also be `deck` (with `deckId`) or `quiz` (with `quizId`). `features/make/README.md` has the shapes. Move,
  rename and delete them with the functions in `papers/items.ts`, which take the cards along.
- `summaries.noteId` is the note that holds the text. `body` is then empty.
- `paths.ask(id?)` opens a question, and `paths.outline(item)` the outline reader. It saves `tasks` with `source: 'outline'`
  and `assessments` linked by `taskId`.
- The Worker counts what the built-in AI uses in a Durable Object, so the free amount cannot be passed.

### Handwriting (milestone 12)

- `paths.write(item, { page, at, text })` opens a PDF or slides to write on. Its ink is the notebook `<itemId>-ink`, with
  `itemId` set. It is not an item of its own, and moves and goes with the document.
- `inkPages.typed` is what was typed on a page and `reading` what was read from the ink. Use `features/ink/words.ts` or
  `readItemText`, never the ink itself.
- `inkChunks.heard` ties ink to a recording. `SourceRef.inkPage` is a handwritten page, found by id because pages move.
- Pictures only used on cards or in ink have no item. Before removing a file, look for it in `cards`, `notes` and `inkChunks`.
- Locks that run once per device carry the name of the library: `uninote-text:<db>`, `uninote-transcribe:<db>`.

### Study (milestone 7)

- Scheduling, attempts, mastery and test plans are in `@uninote/core/study`, which is not part of `@uninote/core` so that
  the first load stays small. `features/study/README.md` explains the rules.
- Only `answerCard`, `undoAnswer` and `settleCards` write a card's scheduling, or `reviews`. To add cards, create them with
  `front`, `back`, `position` and `source` and leave the rest.
- Set `sources` on a deck or quiz when it is about a document. That is how it counts toward a test that covers it.
- Read what was answered with `answersOf(attempt)`, never `attempt.answers`: each answer is a field of its own, so that two
  devices can answer different questions while offline.
- `paths.studyCards(scope)`, `paths.attempt(id)` and `paths.testPrep(taskId)` open the study screens.

### Sharing (milestone 10)

A copy of a note, flashcards or the setup of a paper, by link. `packages/core/src/share.ts` has the format, the limits and
`readShared`, which checks everything and is used at both ends. `features/sharing/README.md` has the rest.

- **What may be in it:** text only. Never files, pictures, ink, recordings, grades, or links that hold private codes, such as
  Moodle's. The student sees the exact copy before a link exists.
- **Who may make one:** anyone signed in with Google, on the web or in the desktop app. All of UniNote shares 1,000 free
  writes a day, so making one has to be counted for each person. Opening one needs nothing.
- **Who may end one:** whoever has its key. The Worker makes the key and gives it out once, and only the maker's own library
  keeps it, in the synced `shares` table. The Worker keeps no key and no name, so nobody can look up who made a copy. The
  code in the link is made from the key, and the name in storage from the code, so neither can be worked out backwards.
- **Limits:** 1 MB each, 90 days, 20 a day for each person (a large one counts as up to 10), 900 writes and 10 MB a day for
  everyone, and 40 requests a minute from one address. `SHARE_OFF=1` stops new links; old ones go on working.
- **Links are secrets.** The code sits after the `#`, so it is in no address that is sent. It travels in the body of a request.
  Never log a body, a link or a key, and keep `observability` off in `wrangler.jsonc`: logs, and traces too.
- An ended link can still open for about a minute in places that had just read it. The app and the privacy page say so.
- A paper gets entries in its menu through `paperActions`, like `itemActions` for items.

### Installing and working offline (milestone 10)

- `useInstall()` in `app/install.ts` gives the browser's own way to install, when there is one. Offer it once on Today and
  always in Settings, never in a message that comes up by itself.
- `app/offlineCopy.ts` finishes a first offline copy that got stuck. It never touches one that works. The part that runs in
  the offline worker is `public/sw-start-over.js`.
- The offline worker takes over the first page as well (`clientsClaim`). A test that answers requests itself with
  `page.route` needs `serviceWorkers: 'block'` if the page stays open for long.

### Screens (milestone 10)

- Write text sizes in `rem` or with the tokens, never in `px`, so that they follow the size set in the browser.
- `e2e/access.spec.ts` opens every main screen at 200% text, 320 wide, by keyboard and with a notch. Add new screens to
  its `screens` list.

### Change the data model

Add fields as optional or with a default in `schema.ts`: no migration needed. A new table or index needs a new entry in
`migrations.ts` that creates it if it is missing, plus a test. Never edit a migration that has been merged. Two
milestones adding a migration at once must renumber on merge.

## Sync (milestone 2)

`devices` has when each device last finished syncing. Ink of something deleted is only cleared for good once every device
seen in the last year has caught up since: see `features/ink/purge.ts`.

Every local write adds a line to this device's log, in the same transaction. Sync uses only these:

| | |
|---|---|
| `db.log.since(seq)` | This device's changes, oldest first. `seq` is the cursor. Changes merged from elsewhere are not in it |
| `db.log.position()` | How far the log has got, and the latest stamp |
| `db.log.tables()`, `page(table, after, limit)`, `read([{ table, id }])` | Records with their stamps, a few at a time |
| `db.log.snapshot()` | Every record at once. For tests: a library with handwriting may not fit in memory |
| `db.log.trim(seq)` | Forget the log up to there, once a snapshot is safely stored |
| `db.applyChanges(changes)` | Merge changes from another device. Safe to repeat, in any order |
| `db.applySnapshot(snapshot)` | Merge a whole snapshot. Never removes anything |
| `files.receive(hash, blob)` | Store a downloaded file, after checking its hash |

- Every field keeps the stamp of its last write, and the newest wins, field by field. Deleting sets `deletedAt`; the
  contents stay in the tombstone.
- `notes.body` is different. When two devices edit it at once, the newer text stays and the other becomes a note with
  `conflictOf` set. Every device makes the identical copy. Its title and paper are empty: look them up on the original.
- A record that arrives before the change that created it is kept but not shown.
- `unknown` in the result counts changes for tables this version does not have. When `db.schema` goes up after an app
  update, read other devices' data again from the start.
- Keep `_s` and `_v` when storing snapshots. They are the stamps.

### How it is kept in Drive

`@uninote/sync` does all of this. Other code only needs `useAccount()` from `features/account`, and seldom that.

- **Notes, tasks and grades** are in the hidden app folder: `log-<device>-<n>.json.gz` and `snapshot-<device>-<n>.json.gz`.
  A file is written once and never changed, and only by the device in its name, so two devices can never overwrite each
  other. Now and then a device writes a snapshot and then removes its own older files.
- **A snapshot is a short list of parts** (`part-<device>-<hash>.json.gz`, up to 2 MB before compression), sent after
  them. A part whose records have not changed is not sent again, and devices share parts with the same contents. Only
  the device that wrote a part deletes it, ten minutes after the last list stopped pointing to it.
- **What that asks of a new table**: nothing, it syncs by itself. Records of 4 KB or more are kept in parts of their
  own, in the order they were made. So large data that is finished should stay finished: put things that change often,
  such as a last-opened time, in another record.
- **Files** are in the visible `UniNote/<Paper>/Week N/` folder, one per file, found again by hash. Names come from
  `items.title`, and folders from the paper and `items.week`. A file the student moved or renamed in Drive is left there.
- A copied or restored device notices that files it did not write carry its name, and becomes a new device
  (`db.log.changeDevice`). That is why `db.deviceId` can change while the app runs: do not keep a copy of it.
- Sync only ever adds or merges. A missing file in Drive never means "delete this here": the device that has it sends
  it again. Only a `deletedAt` stamp deletes.
- `packages/sync/src/fake` is the pretend Google, for tests: `import { FakeGoogle } from '@uninote/sync/fake'`. It can
  be slow, busy, full, cut off, and late to list new files. `SYNC_RUNS=500 npx vitest run packages/sync/test/random.test.ts`
  runs more random devices than usual.

### Libraries

Each Google account has its own database on a device, so two people sharing a computer are never mixed. `uninote` is the
first. `currentLibrary()` says which one to open, and changing it needs a reload. So never open the database by name:
use `useDb()`. Anything kept outside the database, in `localStorage` for example, is shared by everyone on the device.

## UI kit

Import from `@uninote/ui`. `/app/dev/ui` shows everything. Add a shared component there too.

- Colours, sizes and spacing only through the variables in `tokens.css`. In your own CSS use CSS modules, which always
  win over the kit.
- One `variant="primary"` button per screen. Deleting is not red: use words, an icon, and undo.
- `Dialog` and `Sheet` are the same thing: centred on a computer, from the bottom on a phone. Mark the first field with
  `data-autofocus`.
- `IconButton` needs a `label`. Tooltips do not show on touch, so never explain something only there.
- Fields take `label`, `hint` and `error`. `SegmentedControl` and `Select` show a choice at once, while it saves.
- Icons are named for their purpose (`IconPlan`). Add new ones in `icons.ts`.
- The phone layout starts below 760 px.
- **LT Superior is a reserved name.** The fonts are the originals, only compressed. A subset would have to be renamed.

## Web, Worker and desktop

- `apps/web/csp.ts` is the one security policy, used by the Worker, the preview server and Electron. Inline scripts
  are blocked. Adding a host needs a reason in the pull request.
- The offline copy covers `/app/`, with the last slash. The router's base must keep it.
- Worker routes go in your folder's Hono app, already mounted at `/api/auth`, `/api/ai`, `/api/ics` and `/api/share`.
  Add your bindings to `env.ts` as optional. `whoIsAsking(c)` and `sameSiteOnly(c)` from `src/auth` say which Google
  account is asking and whether the request came from our own pages. Local secrets go in `apps/worker/.dev.vars`, which git ignores.
- The headers of each address are in `apps/worker/build.mjs`. Cloudflare applies them to files, not to what the Worker answers.
- The desktop origin is `app://uninote`. **Never change it**, or existing libraries disappear.
- The installed desktop app keeps its data in `UniNote 2`, and a development run in `UniNote 2 Dev`. **Never change
  them** either. V1's `UniNote` folder is only ever read. `plan/MOVING.md` says how people move over.
- Never install a package made without `--trial` while testing: it replaces an installed v1. See `apps/desktop/README.md`.
- Detect the desktop app with `window.uninote`. Add to it through `DesktopBridge` in `packages/core/src/desktop.ts`.

## Going live and releases

`plan/LAUNCH.md` has the steps. Nothing goes out without the owner's yes to that step.

- `npm run live` is the only way to publish the website. By itself it only checks. What differs from this computer is in
  `apps/worker/live.json`, never in `wrangler.jsonc`. It holds no secrets: it is public.
- `release.yml` builds the computer apps when somebody starts it, and cannot publish. A test checks that.
- **`main` still has version 1's workflow until `v2` is merged into it.** A `v*` tag on a commit of `main` builds version 1. Do not tag anything.
- `node tools/version.mjs 2.0.1` changes the version everywhere. Only plain numbers are offered to people.
