/**
 * Draws part of the page that the browser has laid out onto a canvas, in the same places. Browsers have no way to do
 * this. It covers what slides are made of here: words, boxes, tables, pictures and formulas. Nothing else.
 */
export function drawElement(ctx: CanvasRenderingContext2D, root: HTMLElement): void {
  const from = root.getBoundingClientRect();
  ctx.save();
  ctx.translate(-from.left, -from.top);
  draw(ctx, root);
  ctx.restore();
}

const seeThrough = (colour: string) => colour === 'transparent' || /,\s*0\)$|\/\s*0\)$/.test(colour);

function draw(ctx: CanvasRenderingContext2D, el: Element) {
  // KaTeX keeps a copy of each formula for screen readers.
  if (el.classList.contains('katex-mathml')) return;
  const look = getComputedStyle(el);
  if (look.display === 'none' || look.visibility === 'hidden') return;
  if (el instanceof HTMLElement && look.rotate !== 'none') {
    // Measured straight, and turned while drawing.
    const kept = el.style.rotate;
    el.style.rotate = 'none';
    const r = el.getBoundingClientRect();
    ctx.save();
    ctx.translate(r.left + r.width / 2, r.top + r.height / 2);
    ctx.rotate((parseFloat(look.rotate) * Math.PI) / 180);
    ctx.translate(-r.left - r.width / 2, -r.top - r.height / 2);
    draw(ctx, el);
    ctx.restore();
    el.style.rotate = kept;
    return;
  }
  const r = el.getBoundingClientRect();
  ctx.save();
  ctx.globalAlpha *= Number(look.opacity) || 0;
  const round = Math.min(parseFloat(look.borderTopLeftRadius) || 0, r.width / 2, r.height / 2);
  if (!seeThrough(look.backgroundColor)) {
    ctx.fillStyle = look.backgroundColor;
    ctx.beginPath();
    ctx.roundRect(r.left, r.top, r.width, r.height, round);
    ctx.fill();
  }
  const sides = (['Top', 'Right', 'Bottom', 'Left'] as const).map((s) => ({ width: look[`border${s}Style`] === 'none' ? 0 : parseFloat(look[`border${s}Width`]) || 0, colour: look[`border${s}Color`] }));
  const [top, right, bottom, left] = sides as [typeof sides[0], typeof sides[0], typeof sides[0], typeof sides[0]];
  if (top.width && sides.every((s) => s.width === top.width && s.colour === top.colour)) {
    ctx.strokeStyle = top.colour;
    ctx.lineWidth = top.width;
    ctx.setLineDash(look.borderTopStyle === 'dashed' ? [top.width * 4, top.width * 3] : []);
    ctx.beginPath();
    ctx.roundRect(r.left + top.width / 2, r.top + top.width / 2, Math.max(0, r.width - top.width), Math.max(0, r.height - top.width), round);
    ctx.stroke();
  } else {
    for (const [s, x, y, w, h] of [[top, r.left, r.top, r.width, top.width], [bottom, r.left, r.bottom - bottom.width, r.width, bottom.width], [left, r.left, r.top, left.width, r.height], [right, r.right - right.width, r.top, right.width, r.height]] as const) {
      if (!s.width || seeThrough(s.colour)) continue;
      ctx.fillStyle = s.colour;
      ctx.fillRect(x, y, w, h);
    }
  }
  if (el instanceof HTMLImageElement) picture(ctx, el, r);
  else if (el instanceof SVGSVGElement) shapes(ctx, el, r, look.fill === 'none' ? look.color : look.fill);
  else {
    for (const child of el.childNodes) {
      if (child instanceof Element) draw(ctx, child);
      else if (child instanceof Text) words(ctx, child, look);
    }
  }
  ctx.restore();
}

function picture(ctx: CanvasRenderingContext2D, img: HTMLImageElement, r: DOMRect) {
  if (!img.complete || !img.naturalWidth) return;
  // As `object-fit: contain` does.
  const k = Math.min(r.width / img.naturalWidth, r.height / img.naturalHeight);
  const [w, h] = [img.naturalWidth * k, img.naturalHeight * k];
  ctx.drawImage(img, r.left + (r.width - w) / 2, r.top + (r.height - h) / 2, w, h);
}

/** The roots and long brackets in formulas. */
function shapes(ctx: CanvasRenderingContext2D, svg: SVGSVGElement, r: DOMRect, colour: string) {
  const { x, y, height } = svg.viewBox.baseVal;
  if (!height) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.left, r.top, r.width, r.height);
  ctx.clip();
  const k = r.height / height;
  ctx.translate(r.left - x * k, r.top - y * k);
  ctx.scale(k, k);
  ctx.fillStyle = colour;
  for (const p of svg.querySelectorAll('path')) ctx.fill(new Path2D(p.getAttribute('d') ?? ''));
  ctx.restore();
}

function words(ctx: CanvasRenderingContext2D, node: Text, look: CSSStyleDeclaration) {
  const text = node.data;
  if (!text.trim()) return;
  ctx.font = `${look.fontStyle} ${look.fontWeight} ${look.fontSize} ${look.fontFamily}`;
  ctx.fillStyle = look.color;
  ctx.textBaseline = 'alphabetic';
  const under = look.textDecorationLine.includes('underline');
  const range = document.createRange();
  // A word at a time, since a line can break after any of them. A word longer than its box breaks inside.
  for (const { 0: word, index } of text.matchAll(/\S+/g)) {
    range.setStart(node, index);
    range.setEnd(node, index + word.length);
    const lines = range.getClientRects();
    if (lines.length > 1) {
      for (let i = 0; i < word.length; ) {
        const c = String.fromCodePoint(word.codePointAt(i)!);
        range.setStart(node, index + i);
        range.setEnd(node, index + i + c.length);
        put(ctx, c, range.getClientRects()[0], under);
        i += c.length;
      }
    } else put(ctx, word, lines[0], under);
  }
}

function put(ctx: CanvasRenderingContext2D, text: string, r: DOMRect | undefined, under: boolean) {
  if (!r) return;
  const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down, width } = ctx.measureText(text);
  const base = r.top + (r.height - up - down) / 2 + up;
  // Stretched by the hair that a canvas and a page can differ by, so that words end where they should.
  ctx.save();
  ctx.translate(r.left, base);
  if (width) ctx.scale(r.width / width, 1);
  ctx.fillText(text, 0, 0);
  ctx.restore();
  if (under) ctx.fillRect(r.left, base + r.height * 0.09, r.width, Math.max(1, r.height * 0.05));
}
