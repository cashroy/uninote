# apps/site

The website, served at `/`. Plain HTML made by `build.mjs`: no framework, one small script, styles inside the page.

| | |
|---|---|
| `npm run dev -w @uninote/site` | Builds, then shows it at http://localhost:5184 |
| `npm run build -w @uninote/site` | A draft: gaps are labelled, and search engines are told to stay away |
| `npm run build:launch -w @uninote/site` | The public version. **Refuses to build** and lists what is missing |
| `npm run check:pages -w @uninote/site` | After a build: layout from 320 to 1920 px, accessibility, links, the gliding logo, no JavaScript, reduced motion |
| `npm run captures -w @uninote/site` | Takes the app pictures again, from the real app with demo data |
| `npm run release -w @uninote/site` | Saves the download links of the newest published version 2 release. Never version 1 |
| `npm run icons -w @uninote/site -- 3` | Chooses icon 3 and exports it everywhere, the app and installers included |

## Pictures of the app

`captures.mjs` lists them all. Those with `ready: false` belong to a later milestone. When your screen is built, write
`open`, set `ready: true`, add `alt`, and run the captures command. It refuses any screen that still says "not built".
Never add a picture by hand.

## Going live

`plan/LAUNCH.md` has the steps. `owner.json` has who runs UniNote, the public address and the law. Write that address only with
`contact()` from `src/layout.mjs`: Cloudflare would otherwise hide it. When a page changes what it promises, set `UPDATED` there too.

Do not use `/app/` or `/api/` as paths.
