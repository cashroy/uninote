# recorder

Owner: milestone 8. Records lectures, plays them back, and writes out what was said on the student's own device.

| Part | What it holds |
|---|---|
| `service.ts`, `sessions.ts`, `finish.ts` | Recording, saved in pieces, and turning the pieces into one file |
| `microphone.ts` | The differences between browsers, the level, the wake lock |
| `media.ts`, `import.ts` | Joining, cutting and reading audio files without holding them in memory |
| `RecordPage`, `Indicator`, `Leftovers` | Recording on screen, on every other screen, and after a crash |
| `RecordingPage`, `PlayerBar`, `TranscriptLines` | Listening and reading along |
| `transcribe/` | The models, the worker that runs them, and the queue |
| `gemini.ts`, `WithGemini.tsx` | The other way: the student's own Gemini key |
| `publish.ts` | Puts transcripts where search, Ask and Make read |
| `now.ts` | `recordingNow()` gives the recording, its piece and the second it is at. Handwriting keeps them |
| `moments.ts` | `locate` finds such a moment in the finished recording, also after a crash or when pieces were not joined |

## Recording

- A piece is saved every 4 seconds, in the same step as the description of the recording. Whatever stops the app, what
  is saved fits together. Nothing is removed until the finished file is stored and in its paper.
- What a browser records has no length and no index. `join` copies the sound into a file that has both, without
  decoding it. A recording that was cut short is several such pieces, and becomes one file too.
- Chrome and Electron record Opus. Apple devices record AAC, which everything can play. About 25 MB an hour.
- A full disk: pieces wait in memory, the screen says so, and it keeps trying.
- A phone stops recording when it is locked, or when a call or another app takes the microphone. No web app can prevent
  that. The screen is kept on where the browser allows, and the recorder says all this before it matters.
- Only one window records at a time. Another window can show it is taken, not stop it.

## Transcripts

**Moonshine Base for English, Whisper Base for 25 other languages**, both in ONNX Runtime's plain WebAssembly on one
thread. Measured in December 2026 on a Snapdragon X Elite laptop, with 99 seconds of a public domain reading:

| | Download | Speed | Words wrong |
|---|---|---|---|
| **Moonshine Base** | 82 MB with the runtime | 8 to 10 times real time | 2% |
| **Whisper Base** | 94 MB with the runtime | 4 to 7 times | 5% |
| Whisper Base, WebGPU | larger runtime | 12 times | 4% |
| Whisper Small, WebGPU | about 500 MB | 5 times | 2% |

- One reader with a good microphone is easier than a lecture hall. Expect more mistakes there. Nothing else was measured.
- So three hours take about 20 minutes on that laptop, and longer when it is busy. Its tab held about 500 MB while
  working and 830 MB at the highest.
- WebGPU was left out. The runtime for it is over the 25 MB that Cloudflare allows for a file, half precision failed
  for Moonshine, and few phones have it. More threads would double the speed, but need the page to be cut off from other
  sites (cross-origin isolation), which has to be tested against Google sign-in first.
- The browser's own speech recognition was left out: most send the sound to a company.
- Licences: both models MIT, `onnxruntime-web` MIT, `mediabunny` MPL-2.0, `@noble/hashes` MIT.

How it works:

- Models come from our own address, so there is no new outside host. `npm run models` gets them from their official pages
  at a fixed version, checks them, and cuts them into pieces of 16 MB. `models.json` holds the hashes, which are checked
  again on the student's device. They stay in Cache Storage until removed in Settings.
- The queue does one recording at a time, in one window, and stops while this device records. It saves where it is.
  Three tries without getting anywhere, and it says so.
- A computer that has a model does every recording that waits, also those that sync brings. A phone only when asked.
- `transcriptBy` says which device is on it, for an hour at a time.
- A correction is a field of its own (`e12` for line 12), so a small change does not send the whole transcript again. A
  new transcript has a new `transcriptId`, and old corrections no longer count.
- Three hours of speech are roughly 200 KB with the times (worked out, not measured).

**Gemini** is offered only to someone who added a key and chose it. It asks before each recording, sends ten minutes at a
time, and never uses the built-in AI. `GEMINI_OFFERED` turns it off with the rest.

## Not known

- Nothing here was tried on a real iPhone, iPad or Android device, on a Mac, in a real lecture hall, with a real Gemini
  key or a real Drive. Safari's engine on Windows has no microphone and cannot play sound, so the tests there use a stand-in.
- How long the models take on a phone, and whether an older iPhone has the memory.
- `npm run models` has to run before a release build. See `plan/SETUP.md`.
