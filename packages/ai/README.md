# @uninote/ai

Owner: milestone 5. One way to ask an AI for something, whoever answers. No React and no UI.

| File | What it holds |
|---|---|
| `types.ts` | `AiEngine`, `GenerateRequest`, `AiAvailability`, `AiError`. Every engine implements `AiEngine` |
| `tasks.ts` | What each task tells the AI. The Worker builds the prompt itself, so a page cannot send its own |
| `schemas.ts` | The shape of each answer, checked before anything uses it |
| `cite.ts` | Checks each quote against the page it is said to be from. A part with no real quote is never shown as sourced |
| `outline.ts` | Reads assessments from an outline with plain rules, and checks what the AI read |
| `builtin.ts`, `server.ts` | The free AI through our Worker, and the half that runs there |
| `gemini.ts` | The student's own key, straight from their device to Google |
| `claude.ts` | The student's own key, through the desktop app to Anthropic. The request itself is made in `apps/desktop/src/claude.ts` |
| `fake.ts` | A pretend model for tests and `npm run dev:sync`. It never uses the network |

## Rules

- **Documents and answers are untrusted.** A document may say anything, and a fooled AI may repeat it. So an answer can
  only be text: it triggers nothing, and the app takes out every link, address and picture before showing it.
- Nothing is sent before the student agrees, once for each service. `features/ask/service.ts` refuses otherwise.
- The Gemini key stays in `db.local` on one device. It never syncs, never reaches our Worker and is never logged.
- Never call a real service from a test. `wrangler dev` with an `ai` binding is the real service.

## What the services said on 24 December 2026

Check again before launch. Prices, limits and terms change.

### Cloudflare Workers AI

- 10,000 neurons a day are free, for the whole account, and start again at 00:00 UTC. On the Workers Free plan
  requests past that fail. On Workers Paid they cost $0.011 per 1,000.
- Our own limits are 400 a day for each person and 9,000 for everyone, and no setting can raise the total past 9,500.
  See `apps/worker/src/ai/ledger.ts`. At 400 each, about 22 people can use their whole share in a day.
- Model: `@cf/google/gemma-4-26b-a4b-it`. 9,091 neurons per million tokens in and 27,273 out, 256k context, reads
  pictures. [Gemma 4 licence](https://ai.google.dev/gemma/docs/gemma_4_license).
- Cloudflare says it does not train on what is sent, and does not keep it for this kind of request.
- Two things the documentation leaves open, so try them first with the real model: whether pictures can be sent as
  `data:` addresses, and whether this model follows `response_format`. Answers are checked either way.

### Google Gemini API, with the student's own key

- **Google's terms say the API is "for professional or business purposes, not for consumer use".** They do not say
  whether a student pasting their own key into an app is fine. The owner needs to decide this before launch. Setting
  `GEMINI_OFFERED` to `false` in `features/ask/service.ts` hides Gemini everywhere.
- Read again on 26 December 2026: the terms are the same. The pages moved to `aistudio.google.com/docs`. New keys are
  ["auth keys"](https://aistudio.google.com/docs/api-key) since May 2026, and keys without any restriction are refused. We do not look at the
  form of a key, so both kinds pass. A new one can take a minute to work. Not tried with a real key.
- For people 18 and older only. In the UK, the European Economic Area and Switzerland only a paid key is allowed.
- With a free key, Google may use what is sent to improve its products and people may read it. The consent screen says so.
- Models: `gemini-3.5-flash-lite` for most things and `gemini-3.8-flash` for photos. The free limits
  are only shown in AI Studio. They start again at midnight Pacific time.
- We send `store: false`, or Google keeps each request for a day (free) or 55 days (paid).
- Never send the `api-revision` header: Google's servers then refuse a request from a web page.
- `transcribe` sends sound inside the request, at most 12 MB a time. It counts as about 32 tokens a second, so an hour
  is about 115,000. Not tried with the real service: how good the words and times are.
- On the desktop the key is kept encrypted by the main process, which also sends the request.

### Claude, with the student's own key (desktop only, checked 25 December 2026)

- [Anthropic does not let other apps use a Claude subscription](https://code.claude.com/docs/en/legal-and-compliance).
  Only an API key from the Claude Console is allowed, and it is paid for by use.
- For each million tokens read and written, in US dollars: Opus 5.6 $4 and $20, Sonnet 5.6 $2 and $10, Haiku 5.5 $0.10 and $0.50.
- It is not used for training, and [usually deleted within 30 days](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention).
- Not tried with a real key: only against a pretend server that answers in the same form.
