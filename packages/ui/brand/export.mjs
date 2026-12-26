// Writes the chosen icon everywhere it is used:  npm run icons -w @uninote/site -- 3
// Without a number it exports the current choice again.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { iconPng, iconSvg, OPTIONS } from './render.mjs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const choice = JSON.parse(readFileSync(at('./choice.json'), 'utf8'));
const wanted = process.argv[2];
if (wanted) {
  const name = OPTIONS.find((o) => o.startsWith(`${wanted}-`) || o === wanted);
  if (!name) throw new Error(`No icon "${wanted}". Choose from: ${OPTIONS.join(', ')}`);
  Object.assign(choice, { icon: name, decided: true });
  writeFileSync(at('./choice.json'), `${JSON.stringify(choice, null, 2)}\n`);
}
const { icon } = choice;

const save = (path, data) => {
  mkdirSync(at(path.slice(0, path.lastIndexOf('/'))), { recursive: true });
  writeFileSync(at(path), data);
};

/** Windows. Plain bitmaps below 256, because older installers cannot read PNG at small sizes. */
async function ico(sizes) {
  const images = [];
  for (const size of sizes) {
    const png = await iconPng(icon, size);
    if (size >= 256) { images.push(png); continue; }
    const px = await sharp(png).ensureAlpha().raw().toBuffer();
    const head = Buffer.alloc(40);
    head.writeUInt32LE(40, 0);
    head.writeInt32LE(size, 4);
    head.writeInt32LE(size * 2, 8); // colour and mask, one above the other
    head.writeUInt16LE(1, 12);
    head.writeUInt16LE(32, 14);
    const rows = Buffer.alloc(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const from = (y * size + x) * 4;
        const to = ((size - 1 - y) * size + x) * 4;
        rows[to] = px[from + 2];
        rows[to + 1] = px[from + 1];
        rows[to + 2] = px[from];
        rows[to + 3] = px[from + 3];
      }
    }
    images.push(Buffer.concat([head, rows, Buffer.alloc(Math.ceil(size / 32) * 4 * size)]));
  }
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(sizes.length, 4);
  let offset = head.length;
  sizes.forEach((size, i) => {
    const e = 6 + 16 * i;
    head[e] = head[e + 1] = size % 256;
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(images[i].length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += images[i].length;
  });
  return Buffer.concat([head, ...images]);
}

/** Mac. A list of PNGs, each with a four-letter name for its size. */
async function icns() {
  const parts = [];
  for (const [type, size] of Object.entries({ icp4: 16, ic11: 32, icp5: 32, ic12: 64, ic07: 128, ic13: 256, ic08: 256, ic14: 512, ic09: 512, ic10: 1024 })) {
    const png = await iconPng(icon, size, 'mac');
    const head = Buffer.alloc(8);
    head.write(type, 0, 'ascii');
    head.writeUInt32BE(png.length + 8, 4);
    parts.push(head, png);
  }
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.write('icns', 0, 'ascii');
  head.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([head, body]);
}

/** The picture shown when someone shares a link to the site. */
async function sharing() {
  const wordmark = readFileSync(at('./wordmark.svg'), 'utf8').match(/<g id="wordmark">[\s\S]*<\/g>/)[0];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<rect width="1200" height="630" fill="#e10600"/><g fill="#fff" transform="translate(${(1200 - 4045 * 0.235) / 2} 396) scale(.235)">${wordmark}</g></svg>`;
  const tile = await iconPng(icon, 96);
  return sharp(Buffer.from(svg)).composite([{ input: tile, left: 64, top: 64 }]).png({ palette: true }).toBuffer();
}

const web = '../../../apps/web/public/icons/';
const desktop = '../../../apps/desktop/assets/';
const site = '../../../apps/site/src/static/';
save(`${web}192.png`, await iconPng(icon, 192));
save(`${web}512.png`, await iconPng(icon, 512));
save(`${web}apple-touch.png`, await iconPng(icon, 180, 'square'));
save(`${web}maskable-512.png`, await iconPng(icon, 512, 'maskable'));
save(`${desktop}icon.png`, await iconPng(icon, 1024));
save(`${desktop}icon.ico`, await ico([16, 20, 24, 32, 40, 48, 64, 128, 256]));
save(`${desktop}icon.icns`, await icns());
save(`${site}favicon.ico`, await ico([16, 32, 48]));
save(`${site}favicon.svg`, iconSvg(icon, 'tile', true));
save(`${site}icon.svg`, iconSvg(icon));
save(`${site}apple-touch-icon.png`, await iconPng(icon, 180, 'square'));
save(`${site}share.png`, await sharing());
console.log(`Exported ${icon}${choice.decided ? '' : ' (a stand-in: the owner has not chosen yet)'}`);
