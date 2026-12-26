# UniNote

A free study app for uni students: papers, notes, files, deadlines and study in one place. For Mac, Windows and the web,
including iPhone.

The web app is at [uninote.cashroy.uk](https://uninote.cashroy.uk), once it has launched. What can be downloaded for Mac and
Windows is on the [releases page](https://github.com/cashroy/uninote/releases). The code of version 1 is in
[`legacy/`](legacy/README.md).

## Layout

```
apps/web        the app: one build for the browser, iPhone and the desktop
apps/desktop    the Mac and Windows shell (Electron)
apps/site       the website
apps/worker     the server: a Cloudflare Worker that serves the site and app, and a small API
packages/core   data model, local database and merging. No React
packages/ui     design tokens, font, icons and components
packages/sync   Google Drive sync
packages/ink    handwriting
packages/ai     AI engines
legacy/         version 1. Not built or shipped
docs/           the old address, https://cashroy.github.io/uninote/. Sends people to the new one
plan/           decisions, design and contracts. LAUNCH.md says how it goes live
```

## Start

Needs Node 22.12 or newer.

```
npm install
npm run dev
```

Then open http://localhost:5173/app/. For demo papers, run `uninoteDev.seed()` in the browser console.
Before a pull request, run `npm run check`, then `npm run e2e`.

New here? Read [the plan](plan/PLAN.md), [the design](plan/DESIGN.md) and [the contracts](plan/CONTRACTS.md), in that order.

## Licences

UniNote is MIT. The font is LT Superior by LyonsType, under the
[SIL Open Font License](packages/ui/src/fonts/OFL.txt). Marked-up PDFs are made with
[pdf-lib](https://github.com/Hopding/pdf-lib), MIT. Icons are [Lucide](https://lucide.dev), ISC.
