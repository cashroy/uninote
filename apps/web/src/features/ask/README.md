# ask

Owner: milestone 5. Questions answered from the student's own documents, with sources. Also the AI settings, and what
Make and Scan share.

## For other features that use AI

- Wrap anything that needs AI in `<AiGate>`. It asks for consent and says why AI cannot be used: signed out, offline,
  used up or not set up. Its children only show once AI can be used.
- `useAi()` gives `ai.run({ task, input, schema, images?, signal })`. It throws an `AiError`: `problemWords(error)` puts it
  in plain words. Add a task in `packages/ai/src/tasks.ts`.
- **Pass every answer through `cleanMarkdown`** before showing or saving it. It takes out links, addresses and pictures,
  and turns `[S1]` into a link to that page.

## How asking works

- The passages come from `search/passages.ts`. If none match, the AI is not asked and nothing is spent.
- It first waits up to 20 seconds for files that were just added to be read.
- Every quote is checked against its page (`checkAnswer`). What cannot be found is shown apart, as having no source.
- Questions are kept on this device only, the last 30. One asked while offline is answered when there is a connection.
- `/api/ai/status` is only called while something on screen needs it.
