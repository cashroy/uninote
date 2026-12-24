# account

Owner: milestone 2. Google sign-in, sync status and storage in Drive.

## Contract

- Settings section `account`, `order: 0`, so it comes first.
- `headerStatus` for sync state. Render nothing when there is nothing to say.
- `background` starts the `SyncEngine` from `@uninote/sync` (types are already there).
- Never say or imply that signing in unlocks Gemini. See plan/PLAN.md.
- The app must work in full while signed out.
