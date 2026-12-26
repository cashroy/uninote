# account

Owner: milestone 2. Google sign-in, sync status and storage in Drive.

## Contract

- Settings section `account`, `order: 0`, so it comes first.
- `useAccount()` gives sign-in and sync state, and `service` to change them. One service for the whole window.
- `headerStatus` for sync state. Render nothing when there is nothing to say.
- `background` starts the `SyncEngine` from `@uninote/sync`, and points `files.open` at Drive.
- `google.ts` is the only part that differs between the web and the desktop app. Access tokens stay in memory.
- Signing in as someone else opens another library (see Libraries in plan/CONTRACTS.md). Only the student can mix two.
- Try it all without a Google account: `npm run dev:sync`.
- Never say or imply that signing in unlocks Gemini. See plan/PLAN.md.
- The app must work in full while signed out.
