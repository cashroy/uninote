// Shared by export.mjs and compare.mjs: turns an icon master into a finished shape at a given size.
//
// A master is a 1024 square SVG with a full-size `#ground` and the drawing in `#art`. The `.small.svg`
// beside it is the same idea redrawn on a 16 px grid, used at 32 px and below.
import { readFileSync, readdirSync } from 'node:fs';
import sharp from 'sharp';

const dir = new URL('./options/', import.meta.url);
export const OPTIONS = readdirSync(dir).filter((f) => /^\d-[a-z]+\.svg$/.test(f)).map((f) => f.replace('.svg', '')).sort();

const master = (name, small) => {
  const svg = readFileSync(new URL(`${name}${small ? '.small' : ''}.svg`, dir), 'utf8');
  const ground = /<rect id="ground"[^>]*fill="([^"]+)"/.exec(svg)[1];
  const art = /<g id="art">([\s\S]*)<\/g>/.exec(svg)[1];
  return { ground, art };
};

/**
 * square    fills the whole square; iOS rounds it itself
 * maskable  the same with the drawing inside Android's safe circle
 * tile      rounded corners, for Windows, browsers and the website
 * mac       the rounded tile inside the margin and soft shadow the Dock expects
 */
export function iconSvg(name, shape = 'tile', small = false) {
  const { ground, art } = master(name, small);
  const scaled = shape === 'maskable' ? `<g transform="translate(512 512) scale(.86) translate(-512 -512)">${art}</g>` : art;
  const body = `<rect width="1024" height="1024" fill="${ground}"/>${scaled}`;
  const clipped = `<clipPath id="tile"><rect width="1024" height="1024" rx="230"/></clipPath><g clip-path="url(#tile)">${body}</g>`;
  const inner = {
    square: body,
    maskable: body,
    tile: clipped,
    mac: `<filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="12"/></filter>
<rect x="100" y="112" width="824" height="824" rx="185" fill="#000" opacity=".3" filter="url(#s)"/>
<g transform="translate(100 100) scale(.8047)">${clipped}</g>`,
  }[shape];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">${inner}</svg>\n`;
}

export const iconPng = (name, size, shape = 'tile') =>
  sharp(Buffer.from(iconSvg(name, shape, size <= 32))).resize(size, size).png({ compressionLevel: 9 }).toBuffer();
