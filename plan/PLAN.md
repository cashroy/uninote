# UniNote 2: the plan

A free study app for uni students worldwide. One codebase: Mac, Windows, and a full
web app that installs on iPhone, iPad and Android. Hosted at `uninote.cashroy.uk`.

Read with [DESIGN.md](DESIGN.md) (look and layout), [HANDWRITING.md](HANDWRITING.md) (iPad and Apple Pencil) and
[SETUP.md](SETUP.md) (what the owner sets up).

## Decisions made by the owner

| Topic | Decision |
|---|---|
| Free AI | Small shared daily allowance built in (Cloudflare Workers AI), plus a guided step to add your own Gemini key |
| Storage | Local first, synced to the user's own Google Drive |
| Sign-in | Optional. The app opens without an account; Google sign-in adds sync and the free AI allowance |
| Audience | Uni students worldwide, 18+. Wording switches: papers, modules, courses, units |
| iPhone | The full app as an installable web app, not a cut-down companion |
| iPad | The same web app, offline and online, with first-class handwriting. See HANDWRITING.md |
| Android | The same web app, on phones and tablets, installed from the browser. Asked for 25 Dec 2026. Google Play is not planned unless the owner chooses it: see below |
| Layout | Paper spaces: papers along the top, week-by-week contents inside |
| App look | Apple-style white and soft grey, one red accent `#e10600`, dark mode |
| Website | Red cashroy hero with the logo gliding into the header, then Apple-style full-width sections |
| Font | LT Superior everywhere |
| Icon | Redesign. Show the owner several drawn options; they pick |
| Moodle | Calendar link first (any Moodle), then a desktop "Connect Moodle" for papers and files |
| Transcripts | On the device. iPhone recordings sync and transcribe on a computer, or use the user's Gemini key |
| Sharing | Send a copy by link. No live editing |
| Old library | One-click import; originals never changed |
| Mac | Unsigned for now |
| Claude engine | Kept as an optional desktop extra |
| Removed | graphify, GitHub sync token, calendar gist token, separate Deadlines and To-do screens |
| Going live | Ask the owner before anything public: site deploy, domain, releases, any push to `main` |

## Facts that constrain the build (checked 24 Dec 2026)

- **Google sign-in cannot provide free Gemini.** It identifies the user and opens their Drive, nothing more.
  Never word the UI as if signing in unlocks Gemini.
- **Gemini API terms** (effective 23 Mar 2026): users must be 18+; apps offered to people in the UK, EEA or
  Switzerland may only use paid Gemini; free-tier prompts can be read by reviewers and used to improve Google
  products; the terms also describe the API as for professional or business rather than consumer use.
  So: Gemini is opt-in with the user's own key, there is an 18+ confirmation, UK/EEA/Swiss users are asked for a
  billing-enabled key, and the free-tier data use is stated in plain words before a key is saved.
  Recheck https://ai.google.dev/gemini-api/terms before launch.
- **Cloudflare free plan**: 100k Worker requests a day, 10 ms CPU each, static files unlimited,
  Workers AI 10k neurons a day **shared by all users**, KV 1 GB and 1k writes a day, D1 5 GB.
- **Drive scopes** `drive.file` and `drive.appdata` are non-sensitive: basic app verification only.
  Do not request any broader Drive scope.
- **Google Play** (checked 25 Dec 2026): a one-time US$25 fee and an ID check. A new personal account must first run a
  test with [at least 12 people for 14 days in a row](https://support.google.com/googleplay/android-developer/answer/14151465).
  The app itself would be a thin wrapper that opens the same web app. Needs the live address first, so it can only come
  after launch. Nothing to build now; do not add native Android code.
- **Waikato Moodle** (`elearn.waikato.ac.nz`) is offline until 5 Jan 2027. Its calendar export is documented;
  app access to files is unconfirmed.

## Architecture

npm workspaces, TypeScript, React, Vite. Vitest for units, Playwright for flows.

```
apps/web        the app (PWA). Same build runs in the browser, on iPhone and inside Electron. Served at /app/
apps/desktop    Electron shell: window, updater, secure key storage, v1 import, Moodle window, Claude engine
apps/site       static marketing site, served at /
apps/worker     Cloudflare Worker: serves site + app, and /api/* (auth, ai, ics, share)
packages/core   data model, local database, domain logic. No React, no DOM assumptions beyond storage
packages/ui     design tokens, fonts, icons, shared components
packages/sync   Drive sync engine
packages/ink    handwriting engine: input, strokes, rendering, shapes, export
packages/ai     provider interface, prompts, output schemas, retrieval
```

**Local first.** Every screen reads and writes the local database (IndexedDB) and never waits for the network.
File contents live in OPFS, with IndexedDB as the fallback. Electron serves the app from a fixed custom
origin so storage survives updates. Ask for persistent storage; warn iPhone users who have not installed the
app or signed in that Safari may clear their data.

**Records.** Every record has `id`, `updatedAt` (hybrid logical clock), `deviceId`, `deletedAt`. Deletes are
tombstones. Migrations are versioned and tested. Main tables: `papers, terms, items, notes, files, summaries,
tasks, events, classes, assessments, decks, cards, reviews, quizzes, attempts, recordings, focusSessions, settings`.
- `items` is anything inside a paper: file, note, recording, link. It has a week and a type.
- `tasks` is one table for assignments, tests, exams and to-dos, which is what lets Plan be one screen.

**Sync.** Drive has no safe concurrent writes, so devices never share a file for records. Each device writes only
its own change log and snapshot in `appDataFolder`; every device merges all of them, newest field wins. If two
devices edited the same note body, keep both and show a conflict copy. Never silently drop text. Uploaded files
go in a visible `UniNote/<Paper>/Week N/` Drive folder, matched by content hash. A failed or partial sync must
never delete local data.

**Sign-in.** Web: authorization code flow through the Worker; the refresh token is kept in an encrypted, HttpOnly
cookie, so UniNote holds no user database. Desktop: system browser, PKCE and a loopback address; token kept with
`safeStorage`.

**AI.** One interface: `generate({ task, input, schema, images?, onDelta })`.
- `builtin`: Worker to Workers AI. Needs sign-in. Per-person and global daily caps, keyed by a hashed account id.
- `gemini`: called straight from the device with the user's key. The key stays on that device: never synced, never
  sent to our Worker, never logged.
- `claude`: desktop only, ported from v1.
Structured outputs are schema-checked with one retry. Every feature needs a useful state for "no AI available" and
"daily allowance used", and core organising must work with no AI at all. Text inside documents is data, never
instructions; anything AI wants to change is shown for approval, with undo.

**Search and answers.** On-device index over text split by page or slide. Ask retrieves passages, and answers cite
`item + page`, which open at that spot.

**Sharing.** Text only (decks, notes, paper setups), never uploaded files, 1 MB cap, in Workers KV behind an
unguessable link that expires after 90 days and can be revoked.

**Security.** The Worker's calendar proxy accepts only `https` Moodle-style export links, blocks private addresses,
caps size, and never logs the link because it contains a personal token. Strict CSP. Electron: context isolation
on, node integration off, sandbox on, a narrow preload. Sanitise all rendered Markdown and HTML.

## What happens to each current feature

| Now | In version 2 |
|---|---|
| Year, semester, paper tree | Papers along the top; terms become a filter, old terms archive |
| Drop and classify | Kept and faster: files go to the open paper at once, with type and week guessed and editable. No blocking dialog |
| Summary styles, formula sheets | One **Make** button: summary, explainer, formula sheet, cards, quiz |
| Tests with generated material | Test prep: pick coverage, get a plan, quizzes and cards; past papers still guide the style |
| Notes, side notes, per-document notes | One note editor; a note can be pinned to a paper or a document |
| Deadlines, To-do, Calendar | One **Plan** area: agenda, month and week |
| Timetable import and AI edits | Kept, inside Plan |
| Calendar gist subscription | Moodle link in; `.ics` export out |
| Ask AI panel | An Ask bar available everywhere, answers with sources |
| Global search | Kept; the same bar finds and asks |
| Three themes | Light, dark, automatic |
| GitHub sync, graphify | Removed |

New: Today plan, lecture recorder, practice and mastery, grade tracker, handwriting scan, paper outline reader,
focus timer, sharing, Moodle, handwriting and iPad.

## Milestones

Each is one session, on its own branch from `v2`, ending in a pull request **into `v2`**.

| # | Milestone | Needs | Owns |
|---|---|---|---|
| 1 | Foundation: workspaces, design system, data model, app frame, desktop shell, checks | none | everything, once |
| 2 | Google sign-in and Drive sync | 1 | `packages/sync`, `apps/worker/src/auth`, `apps/web/src/features/account` |
| 3 | Papers, files, notes, viewer, search | 1 | `apps/web/src/features/papers`, `notes`, `viewer`, `search` |
| 4 | Icon and website | 1 | `apps/site`, `packages/ui/brand` |
| 5 | AI engine, Ask with sources, Make, scan, outlines | 1, 3 | `packages/ai`, `apps/worker/src/ai`, `features/ask`, `make`, `capture` |
| 6 | Today, Plan, timetable, grades, focus, Moodle calendar | 1 | `features/today`, `plan`, `grades`, `focus`, `apps/worker/src/ics` |
| 7 | Study: cards, quizzes, mastery, test prep | 5 | `features/study` |
| 8 | Lecture recorder and transcripts | 3, 5 | `features/recorder` |
| 9 | Desktop: v1 import, updater, Claude engine, Connect Moodle | 2, 3, 5 | `apps/desktop` |
| 12a | Handwriting engine and notebooks | 1 | `packages/ink`, `features/ink` |
| 12b | Writing on slides, handwriting search and conversion, ink with audio, tape to cards | 3, 5, 7, 8, 12a | the same |
| 10 | Sharing, iPhone, iPad, Android and offline polish (with an install button on Android and an Android section on the site), accessibility, full test pass | 2 to 9, 12 | cross-cutting |
| 11 | Launch: domain, Google verification, v2.0.0, old site redirect | 10 + owner's OK | release files |

Order: **1**, then **2, 3, 4** together, with **12a** starting as soon as 4 ends, then **5, 6**, then **7, 8, 9**, then
**12b**, then **10**, then **11**.

Milestone 10 also checks: on a real iPhone, that the offline copy is finished when the student moves around the app
during the first visit. In Safari's engine on Linux it sometimes stalled until the app was opened again. **Not done: nobody
has tried it on a real iPhone.** The app now notices a copy that stopped and goes on with it by itself after about 20
seconds, and a test does the same with a download that never ends.

## Rules for every milestone session

1. Read this file and DESIGN.md first. Stay inside the folders your milestone owns. If a shared contract in
   `packages/core` or `packages/ui` must change, keep it additive and say so in the pull request.
2. Never push to `main`, deploy, publish a release or tag. `main` feeds the live site and existing users' updates.
3. No secrets, personal details or real student files in the repo. It is public.
4. Done means: `npm run check` passes (types, lint, unit tests, build), new logic has tests, and the screens were
   used in a browser at 390x844 (and 360x800, a common Android size), 820x1180, 1180x820 and 1440x900, in light and dark, by mouse and keyboard.
5. Report what was not finished or not tested. Never fake a working feature; hide it or label it.
6. Commit in small steps, push your branch, open a pull request into `v2`. The lead session reviews and merges.
7. Decide small things yourself. Message the lead session if something here is wrong or blocks you.
