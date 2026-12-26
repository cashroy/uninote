# Brand

| | |
|---|---|
| `options/` | Six icons as 1024 px SVG. Each `.small.svg` is redrawn on a 16 px grid and used at 32 px and below |
| `options.png` | All six side by side. The owner chose 1 on 24 December 2026 |
| `choice.json` | The icon in use. `decided: false` means it is a stand-in and the owner has not chosen |
| `wordmark.svg` | UniNote in LT Superior Black, as outlines |

**Change the icon:** `npm run icons -w @uninote/site -- 3` (its number). This rewrites the web app icons, the iPhone icon,
the Windows `.ico`, the Mac `.icns`, the favicon and the sharing image. Without a number it exports the current one again.
`npm run icons:compare -w @uninote/site` redraws `options.png`.

`apps/desktop/electron-builder.yml` still points at `icon.png`. Milestone 9 should point Windows at `icon.ico` and Mac at
`icon.icns`, which has the margin the Dock expects.
