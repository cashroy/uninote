# sharing

Owner: milestone 10. Sending a copy of a note, flashcards or the setup of a paper by link. A copy, never the original:
what either person changes later stays with them.

| File | What it does |
| --- | --- |
| `gather.ts` | Makes the copy from the library: text only, without private links. Says what was left out |
| `clean.ts` | Cleans the words of a note, before sending and again after opening |
| `api.ts` | The three requests: create, open, end. In the desktop app they go through the main process |
| `take.ts` | Adds a copy to the library with new ids, and undoes it |
| `ShareDialog`, `ShareItem`, `SharePaper` | Shows exactly what is in the copy, then makes the link |
| `SharedPage`, `OpenShared` | Opens a link, or one that was pasted |
| `SharedLinks` | Settings: the links that were made, and ending them |

The format, its limits and its checks are in `packages/core/src/share.ts`, used by the app and the Worker
(`apps/worker/src/share`). The rules are in `plan/CONTRACTS.md`.

- A shared copy is untrusted, also after the Worker has checked it: always go through `readShared`.
- The code of a link sits after the `#`, so it is in no address that is sent or logged. Keep it that way.
- The key that ends a link is in the `shares` table. Never show it, send it with a copy, or log it.
- To share something new: add its kind to `share.ts` with checks for each field, then to `gather`, `take` and `Preview`.
