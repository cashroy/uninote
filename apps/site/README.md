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

## Before launch (milestone 11)

1. `owner.json`: `contact` (email address), `operator` (name of the person responsible), `law` (such as "New Zealand").
2. The owner's icon choice, then `npm run icons`.
3. Every picture in `captures.mjs`.
4. Read `src/privacy.mjs` and `src/terms.mjs` against what was really built. They describe the plan. Then set `UPDATED`
   in `src/layout.mjs`. Check again: Google's user data policy, the Gemini terms and Cloudflare's Workers AI data page.
5. Publish the release, then `npm run release`, then `npm run build:launch`.
6. Google brand verification needs the domain verified in Search Console, this home page public without signing in, and
   the same privacy address here and on the consent screen.
7. Try the Mac installer on a real Apple silicon Mac and correct the "warnings" answer if it says something else. An app
   with no signature at all may be called "damaged", which Open Anyway does not fix.

## The Worker still needs

- To answer unknown addresses with `404.html`. It sends plain text now (`app.notFound` in `apps/worker/src/index.ts`).
- Long caching for `/fonts/*` in the `_headers` file that `apps/worker/build.mjs` writes, and `nosniff`,
  `Referrer-Policy` and `frame-ancestors 'none'` for the site. Its content policy is in each page already.

Do not use `/app/` or `/api/` as paths.
