# UniNote 2: design

Apple's calm, cashroy's voice. Structure follows the Apple file in
https://github.com/VoltAgent/awesome-design-md (`design-md/apple/DESIGN.md`); colour and type come from
https://cashroy.github.io (`assets/style.css`). Follow the principles; do not copy Apple's logos, images or text.

## Tokens

| | Light | Dark |
|---|---|---|
| Canvas | `#ffffff` | `#0b0b0b` |
| Soft surface | `#f5f5f7` | `#1c1c1e` |
| Raised | `#ffffff` | `#272729` |
| Ink | `#0b0b0b` | `#f5f5f7` |
| Secondary ink | `rgba(11,11,11,.64)` | `rgba(245,245,247,.66)` |
| Hairline | `rgba(11,11,11,.12)` | `rgba(255,255,255,.14)` |
| Accent (fills) | `#e10600` | `#e10600` |
| Accent (text, links) | `#e10600` | lighter red that passes 4.5:1 |
| Accent tint | `#fff4f3` | `#2a1211` |

- **Red is the only accent**, and it means "you can act on this". One filled red button per screen at most.
- Because red is the brand, **urgent and destructive must not rely on red**: use words, an icon and weight
  ("Due tomorrow", "Delete note"), and put destructive actions behind a confirm or undo.
- Paper colours are small dots only, from a muted set, never backgrounds.
- Font: LT Superior 400/600/700/800/900 (SIL Open Font License; keep the licence file and follow its terms when
  converting or subsetting). System fallback. Maths uses KaTeX.
- Sizes: app body 15, reading 17/1.6, titles 28 to 34 at 800, tracking -0.02 to -0.035em. Website hero up to 132 at 900.
- Radius: 8 small controls, 12 fields, 18 cards, full pills for main actions. 8-point spacing with 4 for tight spots.
- No gradients. No shadow on interface; one soft shadow allowed under a product image or a floating bar.
- Motion: `cubic-bezier(.16,1,.3,1)`, 150 to 300 ms in the app. Respect reduced motion.

## App layout: paper spaces

Desktop:

```
+--------------------------------------------------------------+
| Today  Plan |  COMPX101  STATS111  MATHS101  +      Search  o |
+--------------------------------------------------------------+
| COMPX101                          Overview Files Study Grades |
|  Week 6 (now)                                                 |
|    Slides   Lecture 11        Make v                          |
|    Note     Recursion                                         |
|    Lab 5                      Due Friday                      |
|  Week 5                                                       |
|                 (  Ask, find or drop a file  )                |
+--------------------------------------------------------------+
```

- No folder tree and no permanent AI panel. **Today** is the home screen.
- Inside a paper the current week opens first. Older weeks collapse.
- Opening a document gives it the full window, with notes or Ask beside it when wanted.
- The Ask bar is one control: type to find, ask a question, or drop a file. `Ctrl/Cmd K` focuses it.
- Too many papers to fit: the row scrolls, and past terms live behind an archive menu.

iPhone: bottom tabs **Today, Papers, +, Plan, Study**. Papers opens the last paper; swipe or tap the title to switch.
`+` offers scan, record, note, file, task. Respect safe areas; tap targets at least 44 px; sheets, not dialogs;
nothing may depend on hover or right-click.

Android: phones use the iPhone layout, tablets the iPad one. The system Back button or gesture closes an open sheet or
dialog before it leaves the screen. Never say "iPhone" or "Safari" to someone on Android.

iPad: the computer layout at full width in either direction, the phone layout in narrow windows, and finger-sized
targets throughout. Details in HANDWRITING.md.

## Behaviour

- Something useful within one tap of opening. Guess, show the guess, make it easy to change.
- Undo over "are you sure" for anything reversible.
- Empty screens say what goes there and offer the one action that fills it.
- First run: name your papers or drop an outline, then you are in. Sign-in and AI come later, when they help.
- Drag and drop always has a button equivalent.

## Words

Plain and short, sentence case, no exclamation marks, no emoji, no sparkle icons for AI. Buttons say what happens.
Errors say what went wrong and what to do next. Use the student's word for a paper everywhere.

## Website

Red hero with the big UniNote wordmark that glides into the header, as on cashroy.github.io. Below it, full-width
sections alternating white, `#f5f5f7` and near-black, one idea each, with real screenshots of the app. Buttons:
open the web app, download for this computer, and how to add it on iPhone. Privacy and terms pages, needed for Google.
Honest about unsigned installers and what the free AI includes. Links back to cashroy.

## Quality bar

WCAG AA contrast, visible focus, full keyboard use, screen reader labels, 200% zoom. First load of `/app/` under
200 KB of compressed JavaScript, with viewers, KaTeX and transcription loaded only when needed.
