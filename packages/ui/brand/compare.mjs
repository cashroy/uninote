// Draws options.png, the page the owner chooses from:  npm run icons:compare -w @uninote/site
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { iconPng, OPTIONS } from './render.mjs';

const ABOUT = {
  '1-folded': ['Folded page', 'One strip of paper folded into a U, ending in the red full stop. The dot also makes an i. Recommended.'],
  '2-tabs': ['Paper tabs', 'Three papers stepping up from the page in front.'],
  '3-letter': ['The letter', 'LT Superior Black with a full stop, like the cashroy logo.'],
  '4-pocket': ['Pocket', 'A page dropped into a pocket. The thumb cut makes the U.'],
  '5-margin': ['Ruled page', 'The icon is a sheet of refill with a red margin.'],
  '6-booklet': ['Booklet', 'Two folded sheets seen from the end, one inside the other.'],
};
const uri = (png) => `data:image/png;base64,${png.toString('base64')}`;
const img = async (name, size, shape, shown = size) =>
  `<img width="${shown}" height="${shown}" src="${uri(await iconPng(name, size, shape))}" ${shown > size ? 'style="image-rendering:pixelated"' : ''}>`;
const font = (file, weight) =>
  `@font-face{font-family:LT;font-weight:${weight};src:url(data:font/woff2;base64,${readFileSync(fileURLToPath(new URL(`../src/fonts/LTSuperior-${file}.woff2`, import.meta.url))).toString('base64')})}`;

const card = async (name) => `<section>
  <header><b>${name[0]}</b><div><h2>${ABOUT[name][0]}</h2><p>${ABOUT[name][1]}</p></div></header>
  <div class="row">${await img(name, 512, 'tile', 256)}
    <div class="sizes">
      ${(await Promise.all(['light', 'dark'].map(async (t) => `<div class="strip ${t}">${(await Promise.all([64, 32, 16].map((s) => img(name, s)))).join('')}</div>`))).join('')}
      <div class="zoom">${await img(name, 32, 'tile', 96)}${await img(name, 16, 'tile', 96)}<small>32 and 16 px, enlarged</small></div>
    </div></div></section>`;

// Plain blocks stand in for other apps, so no other company's icon is copied.
const others = ['#5b7fa6', '#e3b04b', '#5f9c74', '#d9d9de', '#7f6bb0', '#c97b5a', '#3f474f', '#8fb7c9', '#f2f2f4', '#a35d77'];
const filler = (n) => `<i style="background:${others[n % others.length]}"></i>`;
const phone = async (theme) => `<div class="phone ${theme}">${(await Promise.all(Array.from({ length: 20 }, async (_, i) => {
  const mine = [1, 4, 7, 10, 13, 16].indexOf(i);
  return mine < 0 ? `<span>${filler(i)}</span>` : `<span>${await img(OPTIONS[mine], 180, 'square', 64)}<em>${OPTIONS[mine][0]}</em></span>`;
}))).join('')}</div>`;
const bar = async (kind, theme, size, shape) => `<div class="bar ${kind} ${theme}">${filler(3)}${filler(0)}${(await Promise.all(OPTIONS.map((o) => img(o, size, shape)))).join('')}${filler(2)}</div>`;

const html = `<!doctype html><style>
${font('Black', 900)}${font('Bold', 700)}${font('Regular', 400)}
*{box-sizing:border-box;margin:0}body{font:400 17px/1.4 LT;color:#0b0b0b;background:#f5f5f7;width:1800px;padding:64px}
h1{font-size:56px;font-weight:900;letter-spacing:-.035em}h1 span{color:#e10600}h1+p{margin:4px 0 36px;font-size:22px;opacity:.7}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:24px}section{background:#fff;border-radius:18px;padding:24px}
header{display:flex;gap:16px;min-height:92px}header b{font-size:56px;line-height:.9;font-weight:900}h2{font-size:24px;letter-spacing:-.02em}
section .row{display:flex;gap:20px;margin-top:20px}section .row>img{border-radius:58px;outline:1px solid #0001}
.sizes{flex:1;display:grid;gap:8px}.strip{display:flex;align-items:center;gap:14px;padding:6px 12px;border-radius:12px}.light{background:#e9eaee}.dark{background:#1c1c1e}
.zoom{display:flex;gap:8px;flex-wrap:wrap}.zoom small{width:100%;font-size:14px;opacity:.7}
.mock{display:flex;gap:24px;margin-top:24px}.mock h3{font-size:20px;margin-bottom:12px}
.phone{width:396px;height:516px;border-radius:44px;padding:36px 28px;display:grid;grid-template-columns:repeat(4,64px);justify-content:space-between;align-content:start;gap:26px 0}
.phone.light{background:#cfdde6}.phone.dark{background:#22262b}.phone img,.phone i{display:block;width:64px;height:64px;border-radius:14.5px}.phone span{position:relative;height:72px}
.phone em{position:absolute;inset:66px 0 auto;text-align:center;font:700 14px LT}.phone.dark em{color:#fff}
.bars{flex:1;display:grid;gap:20px;align-content:start}.bar{display:flex;align-items:center;justify-content:center;gap:20px;border-radius:12px;padding:12px}
.win i{width:32px;height:32px;border-radius:7px}.dock{border-radius:26px;gap:4px;padding:8px}.dock i{width:62px;height:62px;border-radius:14px;margin:0 8px}.dock.light{background:#dfe4ea}
</style><h1>UniNote icon<span>.</span></h1><p>Six options. Reply with a number.</p>
<div class="grid">${(await Promise.all(OPTIONS.map(card))).join('')}</div>
<div class="mock"><div><h3>iPhone Home Screen</h3><div style="display:flex;gap:16px">${await phone('light')}${await phone('dark')}</div></div>
<div class="bars"><h3 style="margin:0">Windows taskbar</h3>${await bar('win', 'light', 32)}${await bar('win', 'dark', 32)}<h3 style="margin:12px 0 0">Mac Dock</h3>${await bar('dock', 'light', 78, 'mac')}${await bar('dock', 'dark', 78, 'mac')}</div></div>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1800, height: 1000 } });
await page.setContent(html);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: fileURLToPath(new URL('./options.png', import.meta.url)), fullPage: true });
await browser.close();
