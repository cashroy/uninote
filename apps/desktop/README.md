# apps/desktop

Owner after milestone 1: milestone 9.

- `npm run dev:desktop` opens the app on the dev server, with live reload.
- `npm run build && npm start -w @uninote/desktop` opens the built app, as students will have it.
- `npm run e2e:desktop` proves that data survives a restart.

The origin is `app://uninote`. **Never change it**: the library belongs to it. Data goes in `UniNote 2 Dev`, apart from
version 1's `UniNote` folder. Milestone 9 decides the final folder along with the import.

To give the page something new, add a small named action to `DesktopBridge` in `packages/core/src/desktop.ts`, then to
`preload.ts`, then handle it in `main.ts`, checking the sender and the values.
