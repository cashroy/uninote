# apps/desktop

Owner: milestone 9. The Electron shell. Everything a student sees is `apps/web`; its desktop screens are in
`apps/web/src/features/desktop`.

| Command | What it does |
|---|---|
| `npm run dev:desktop` | The app on the dev server, with live reload |
| `npm run build`, then `npm start -w @uninote/desktop` | The built app, as students will have it |
| `npm run e2e:desktop` | Every test in the real app. `node apps/desktop/e2e/run.mjs import moodle` for some. `UNINOTE_SHOTS=<folder>` keeps pictures |
| `npm run package` | The installers. Needs `npm run models`, `npm run build` and the Google values in `.env` first. Never publishes |
| `npm run package -- --rehearsal` | The same without the Google values, in `release/rehearsal`. To look at, never to install or give away |
| `node apps/desktop/e2e/packaged.mjs <folder>` | Opens a finished app with folders of its own. `--portable` for the portable copy |
| `npm run release:check -- <folder>` | Whether the files of a release are all there and agree |
| `npm run package -- --trial=http://127.0.0.1:5390` | The same with another name, id and folder. **Only ever install this one while testing**: the real one replaces an installed UniNote |

| File | What it does |
|---|---|
| `main.ts` | The window, permissions, opened files, closing |
| `ipc.ts`, `preload.ts` | The named actions the page may use. The types are in `packages/core/src/desktop.ts` |
| `v1.ts` | Reads a version 1 library. Never writes |
| `shelf.ts` | Lets the page read chosen files by a made-up name, without learning where they are |
| `ai.ts`, `claude.ts` | AI: the free one, Gemini and Claude |
| `keys.ts`, `secrets.ts` | The student's own keys, encrypted by the system. Each belongs to the library it was added in, and goes when that is removed |
| `google.ts` | Signing in through the student's browser |
| `calendar.ts` | The Moodle calendar link, asked straight from this computer |
| `moodle.ts`, `moodle-read.ts` | Connect Moodle (Beta) |
| `updates.ts` | See `plan/MOVING.md` |

## Rules

- **The origin is `app://uninote` and the folder is `UniNote 2`. Never change either**: the library belongs to them.
  A development run uses `UniNote 2 Dev`. Version 1's `UniNote` folder is never written to.
- Context isolation and the sandbox stay on, node integration off. To give the page something new, add a small named
  action to `DesktopBridge`, then `preload.ts`, then handle it with `answer()`, which checks who asks. Check every value.
- Keys never go back to the page. The page says what it wants done, and the main process holds addresses and keys.
- Nothing about a student's files, questions or links is logged.
- On Windows the menu is hidden, so whatever is in it must also be somewhere in the app.

## Claude

Version 1 could use a student's Claude subscription through Claude Code. Anthropic does not allow that for other apps:
[its rules](https://code.claude.com/docs/en/legal-and-compliance) say that they must use an API key. So version 2 asks for the
student's own key from the Claude Console, which costs money for each request. It is off until they add one. To hide it,
set `CLAUDE_OFFERED` to `false` in `apps/web/src/features/ask/service.ts`.

## Connect Moodle

The window has no bridge, no permissions, and storage in memory that is gone when the student leaves the page. They sign in
there themselves. Once the page of their own Moodle shows that they are signed in, the window hides, and the main process
asks for the list of courses and only the files they pick: one at a time, with a pause, and it stops as soon as the site
says to slow down. **Only tried with a pretend Moodle.** Waikato's is offline until 5 January 2027, and whether it
allows this is not known.

## Environment, for development only

`UNINOTE_USER_DATA` (another data folder), `UNINOTE_V1_FOLDER` (a made-up version 1 library), `UNINOTE_FAKE_GOOGLE_URL`,
`UNINOTE_SITE_URL`, `UNINOTE_FAKE_GEMINI_URL`, `UNINOTE_FAKE_CLAUDE_URL`, `UNINOTE_FAKE_MOODLE_URL`, `UNINOTE_UPDATE_URL`,
`UNINOTE_UPDATE_BY_HAND=1`. A packaged app only listens to the first two.
