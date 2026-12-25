# desktop

Owner: milestone 9. What only the Mac and Windows app has. In a browser `index.ts` adds nothing.

| Part | What it does |
|---|---|
| `v1/read.ts` | Turns whatever is in a version 1 `library.json` into checked, plain values. It may be old, damaged or odd |
| `v1/run.ts` | `preview` counts without changing anything. `importV1` brings it over |
| `v1/service.ts` | One import at a time, outside React. Remembers one that was cut off |
| `moodle/` | Connect Moodle (Beta) |
| `Background.tsx` | Menu commands, files opened with the app, and "do not close, it is recording" |
| `UpdateBar.tsx`, `ComputerSettings.tsx`, `WelcomeImport.tsx` | Updates, the settings, and the offer on the first start |

Everything that comes from version 1 has an id made from its old one (`v1-doc-…`). That is why running it again adds
nothing twice, and why it can carry on after being cut off. Something that was brought over and then deleted stays deleted.
**Do not change how those ids are made.**
