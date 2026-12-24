import { toTex } from './math';
import { OfficePackage, safeLink } from './package';
import { child, descendants, elements, textOf, type Xml } from './xml';
import { countAs } from './word';

export interface SlideRun {
  text: string;
  /** Share of the slide's width, so text scales with the slide. */
  size: number;
  colour?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  href?: string;
  math?: string;
}
export interface SlideLine {
  runs: SlideRun[];
  bullet?: string;
  depth: number;
  align: 'left' | 'center' | 'right';
}
/** Positions are shares of the slide, from 0 to 1. */
export interface Shape {
  x: number;
  y: number;
  w: number;
  h: number;
  turn?: number;
  fill?: string;
  line?: string;
  round?: boolean;
  anchor: 'start' | 'center' | 'end';
  lines: SlideLine[];
  image?: string;
  alt?: string;
  table?: SlideLine[][][];
  /** Something that cannot be drawn here, such as a chart. */
  missing?: string;
}
export interface Slide {
  title: string;
  background: string;
  shapes: Shape[];
  notes: string;
}
export interface SlideDeck {
  ratio: number;
  /** In points. */
  size: { width: number; height: number };
  slides: Slide[];
  images: Record<string, Blob>;
}

const EMU_PER_POINT = 12700;

interface Box { x: number; y: number; w: number; h: number; turn?: number }
interface Parent { shapes: Xml[]; }
interface Look { size?: number; colour?: string; bold?: boolean; italic?: boolean; align?: string; bullet?: string | null; auto?: string }

export function readSlides(bytes: Uint8Array, options: { images: boolean }): SlideDeck {
  const file = new OfficePackage(bytes);
  const main = file.main();
  const show = child(file.xml(main), 'presentation');
  const rels = file.relations(main);
  const size = child(show, 'sldSz')?.attrs;
  const width = Number(size?.cx) || 12192000;
  const height = Number(size?.cy) || 6858000;
  const images: Record<string, Blob> = {};
  const parts = new Map<string, Xml | undefined>();
  const load = (path: string | undefined) => {
    if (!path) return undefined;
    if (!parts.has(path)) parts.set(path, file.xml(path));
    return parts.get(path);
  };
  const linked = (path: string | undefined, type: string) =>
    path ? [...file.relations(path).values()].find((r) => r.type === type)?.target : undefined;

  const slides = elements(child(show, 'sldIdLst'), 'sldId').flatMap((entry): Slide[] => {
    const path = rels.get(entry.attrs['r:id'] ?? '')?.target;
    const slide = child(load(path), 'sld');
    if (!path || !slide) return [];
    const layoutPath = linked(path, 'slideLayout');
    const masterPath = linked(layoutPath, 'slideMaster');
    const layout = child(load(layoutPath), 'sldLayout');
    const master = child(load(masterPath), 'sldMaster');
    const theme = child(load(linked(masterPath, 'theme')), 'theme', 'themeElements');
    const colours = palette(theme, child(master, 'clrMap')?.attrs ?? {});
    const slideRels = file.relations(path);

    const parents: Parent[] = [layout, master].map((p) => ({ shapes: elements(child(p, 'cSld', 'spTree'), 'sp') }));
    const inherited = (sp: Xml): Xml[] => {
      const ph = child(sp, 'nvSpPr', 'nvPr', 'ph');
      if (!ph) return [];
      const type = ph.attrs.type ?? 'body';
      return parents.flatMap(({ shapes }, i) => {
        const of = (s: Xml) => child(s, 'nvSpPr', 'nvPr', 'ph');
        const same = (a: string, b: string) => a === b || (/title/i.test(a) && /title/i.test(b));
        const found =
          (i === 0 && ph.attrs.idx !== undefined && shapes.find((s) => of(s)?.attrs.idx === ph.attrs.idx)) ||
          shapes.find((s) => of(s) && same(of(s)!.attrs.type ?? 'body', type));
        return found ? [found] : [];
      });
    };

    const texts = (body: Xml | undefined, sp: Xml | undefined, from: Xml[]): SlideLine[] => {
      const type = child(sp, 'nvSpPr', 'nvPr', 'ph')?.attrs.type;
      const styles = child(master, 'txStyles');
      const base = child(styles, sp && child(sp, 'nvSpPr', 'nvPr', 'ph') ? (/title/i.test(type ?? '') ? 'titleStyle' : 'bodyStyle') : 'otherStyle');
      const shrink = Number(child(body, 'bodyPr', 'normAutofit')?.attrs.fontScale ?? 100000) / 100000;
      const counts: number[] = [];
      return elements(body, 'p').flatMap((p): SlideLine[] => {
        const pPr = child(p, 'pPr');
        const depth = Math.min(8, Number(pPr?.attrs.lvl ?? 0));
        const level = `lvl${depth + 1}pPr`;
        const look: Look = {};
        for (const source of [base, ...from.map((s) => child(s, 'txBody', 'lstStyle')).reverse(), child(body, 'lstStyle')]) {
          mergeLook(look, child(source, level), colours);
        }
        mergeLook(look, pPr, colours);
        const runs = elements(p).flatMap((r): SlideRun[] => {
          const own = { ...look };
          if (r.name === 'AlternateContent') {
            const math = [...descendants(child(r, 'Choice'), 'oMath')].map(toTex).join(' ');
            return math ? [{ text: '', math, size: ((own.size ?? 18) * shrink * EMU_PER_POINT) / width }] : [];
          }
          if (r.name === 'm') return [{ text: '', math: toTex(r), size: ((own.size ?? 18) * shrink * EMU_PER_POINT) / width }];
          if (!['r', 'br', 'fld'].includes(r.name)) return [];
          const props = child(r, 'rPr');
          mergeRun(own, props, colours);
          const href = safeLink(slideRels.get(child(props, 'hlinkClick')?.attrs['r:id'] ?? '')?.target);
          return [{
            text: r.name === 'br' ? '\n' : textOf(child(r, 't')),
            size: ((own.size ?? 18) * shrink * EMU_PER_POINT) / width,
            ...(own.colour ? { colour: own.colour } : {}),
            ...(own.bold ? { bold: true } : {}),
            ...(own.italic ? { italic: true } : {}),
            ...((props?.attrs.u ?? 'none') !== 'none' ? { underline: true } : {}),
            ...(href ? { href } : {}),
          }];
        });
        const has = runs.some((r) => r.text.trim() || r.math);
        let bullet: string | undefined;
        if (has && look.auto) {
          counts.length = depth + 1;
          counts[depth] = (counts[depth] ?? 0) + 1;
          bullet = `${countAs(counts[depth]!, look.auto)}${look.auto.includes('ParenR') ? ')' : '.'}`;
        } else if (has && look.bullet) {
          // Bullets are often drawn from symbol fonts that a browser does not have.
          bullet = /^[•–\-—○▪■►*o]$/.test(look.bullet) ? look.bullet : '•';
        }
        if (!has) runs.splice(0, runs.length, { text: '\u00a0', size: ((look.size ?? 18) * shrink * EMU_PER_POINT) / width });
        return [{
          runs, depth, align: look.align === 'ctr' ? 'center' : look.align === 'r' ? 'right' : 'left', ...(bullet ? { bullet } : {}),
        }];
      });
    };

    const shapes: Shape[] = [];
    let title = '';
    type Place = (b: Box) => Box;
    const place = (xfrm: Xml | undefined, to: Place): Box | undefined => {
      const [off, ext] = [child(xfrm, 'off')?.attrs, child(xfrm, 'ext')?.attrs];
      if (!off || !ext) return undefined;
      const turn = Number(xfrm?.attrs.rot ?? 0) / 60000;
      const b = to({ x: Number(off.x), y: Number(off.y), w: Number(ext.cx), h: Number(ext.cy) });
      return { x: b.x / width, y: b.y / height, w: b.w / width, h: b.h / height, ...(turn ? { turn } : {}) };
    };
    const image = (blip: Xml | undefined, relations: ReturnType<OfficePackage['relations']>): string | undefined => {
      const found = relations.get(blip?.attrs['r:embed'] ?? '');
      if (!found || found.external) return undefined;
      if (options.images && !(found.target in images)) {
        const blob = file.image(found.target);
        if (blob) images[found.target] = blob;
      }
      return found.target;
    };

    const walk = (tree: Xml | undefined, to: Place, relations: ReturnType<OfficePackage['relations']>, decoration: boolean) => {
      for (const n of elements(tree)) {
        if (n.name === 'AlternateContent') {
          walk(child(n, 'Choice') ?? child(n, 'Fallback'), to, relations, decoration);
          continue;
        }
        if (n.name === 'grpSp') {
          const x = child(n, 'grpSpPr', 'xfrm');
          const [off, ext, chOff, chExt] = ['off', 'ext', 'chOff', 'chExt'].map((k) => child(x, k)?.attrs ?? {});
          const sx = Number(ext!.cx) / Number(chExt!.cx) || 1;
          const sy = Number(ext!.cy) / Number(chExt!.cy) || 1;
          const inner: Place = (b) =>
            to({
              x: (Number(off!.x) || 0) + (b.x - (Number(chOff!.x) || 0)) * sx, y: (Number(off!.y) || 0) + (b.y - (Number(chOff!.y) || 0)) * sy,
              w: b.w * sx, h: b.h * sy,
            });
          walk(n, inner, relations, decoration);
          continue;
        }
        const alt = (child(n, 'nvPicPr') ?? child(n, 'nvSpPr') ?? child(n, 'nvGraphicFramePr'));
        const about = child(alt, 'cNvPr')?.attrs.descr ?? '';
        if (n.name === 'pic') {
          const box = place(child(n, 'spPr', 'xfrm'), to) ?? { x: 0, y: 0, w: 1, h: 1 };
          const path = image(child(n, 'blipFill', 'blip'), relations);
          shapes.push({ ...box, anchor: 'start', lines: [], alt: about, ...(path ? { image: path } : { missing: 'Picture' }) });
        } else if (n.name === 'graphicFrame') {
          const box = place(child(n, 'xfrm'), to) ?? { x: 0.05, y: 0.2, w: 0.9, h: 0.6 };
          const table = child(n, 'graphic', 'graphicData', 'tbl');
          shapes.push({
            ...box, anchor: 'start', lines: [],
            ...(table
              ? { table: elements(table, 'tr').map((r) => elements(r, 'tc').map((c) => texts(child(c, 'txBody'), undefined, []))) }
              : { missing: 'Chart or diagram' }),
          });
        } else if (n.name === 'sp' || n.name === 'cxnSp') {
          const ph = child(n, 'nvSpPr', 'nvPr', 'ph');
          // On the layout and master, placeholders are only patterns for the slide to fill in.
          if (decoration && ph) continue;
          if (['dt', 'ftr', 'sldNum'].includes(ph?.attrs.type ?? '')) continue;
          const from = inherited(n);
          const box = [n, ...from].map((s) => place(child(s, 'spPr', 'xfrm'), to)).find(Boolean);
          const lines = texts(child(n, 'txBody'), n, from);
          const words = lines.map(lineText).join(' ').replace(/\s+/g, ' ').trim();
          if (/title/i.test(ph?.attrs.type ?? '') && !title) title = words;
          const spPr = child(n, 'spPr');
          const fill = child(spPr, 'noFill') ? undefined : colour(child(spPr, 'solidFill'), colours) ?? styleColour(n, 'fillRef', spPr, colours);
          const line = child(spPr, 'ln', 'noFill') ? undefined : colour(child(spPr, 'ln', 'solidFill'), colours) ?? styleColour(n, 'lnRef', spPr, colours);
          const picture = image(child(spPr, 'blipFill', 'blip'), relations);
          if (!words && !fill && !line && !picture) continue;
          const anchor = [n, ...from].map((s) => child(s, 'txBody', 'bodyPr')?.attrs.anchor).find(Boolean);
          const shape = child(spPr, 'prstGeom')?.attrs.prst ?? '';
          const fontColour = child(n, 'style', 'fontRef');
          const styled = fontColour && colour(fontColour, colours);
          if (styled) for (const l of lines) for (const r of l.runs) r.colour ??= styled;
          shapes.push({
            ...(box ?? { x: 0.06, y: title && !ph ? 0.3 : 0.08, w: 0.88, h: 0.6 }), lines: words ? lines : [],
            anchor: anchor === 'ctr' ? 'center' : anchor === 'b' ? 'end' : 'start',
            ...(fill ? { fill } : {}), ...(line ? { line } : {}), ...(picture ? { image: picture } : {}),
            ...(/round|ellipse/i.test(shape) ? { round: true } : {}),
          });
        }
      }
    };
    const same: Place = (b) => b;
    if (master && layout?.attrs.showMasterSp !== '0' && slide.attrs.showMasterSp !== '0') walk(child(master, 'cSld', 'spTree'), same, file.relations(masterPath!), true);
    if (layout && slide.attrs.showMasterSp !== '0') walk(child(layout, 'cSld', 'spTree'), same, file.relations(layoutPath!), true);
    walk(child(slide, 'cSld', 'spTree'), same, slideRels, false);

    const background =
      [slide, layout, master].map((p) => colour(child(p, 'cSld', 'bg', 'bgPr', 'solidFill') ?? child(p, 'cSld', 'bg', 'bgRef'), colours)).find(Boolean) ??
      colours.bg1 ?? '#ffffff';
    const notes = child(load(linked(path, 'notesSlide')), 'notes', 'cSld', 'spTree');
    return [{
      title, background, shapes,
      notes: elements(notes, 'sp')
        .filter((s) => child(s, 'nvSpPr', 'nvPr', 'ph')?.attrs.type === 'body')
        .map((s) => elements(child(s, 'txBody'), 'p').map((p) => elements(p).map((r) => textOf(child(r, 't'))).join('')).join('\n'))
        .join('\n').trim(),
    }];
  });
  if (!slides.length) throw new Error('This PowerPoint file has no slides in it.');
  return { ratio: width / height, size: { width: width / EMU_PER_POINT, height: height / EMU_PER_POINT }, slides, images };
}

const lineText = (l: SlideLine) => l.runs.map((r) => r.math ?? r.text).join('');

export function slideText(slide: Slide): string {
  const body = slide.shapes.flatMap((s) => [
    ...s.lines.map(lineText),
    ...(s.table?.map((row) => row.map((cell) => cell.map(lineText).join(' ').trim()).join('\t')) ?? []),
  ]);
  return [...body, slide.notes].map((l) => l.replace(/\u00a0/g, ' ').trim()).filter(Boolean).join('\n');
}

type Palette = Record<string, string>;

function palette(theme: Xml | undefined, map: Record<string, string>): Palette {
  const out: Palette = {};
  for (const c of elements(child(theme, 'clrScheme'))) {
    const value = elements(c)[0];
    const hex = value?.name === 'srgbClr' ? value.attrs.val : value?.attrs.lastClr;
    if (hex) out[c.name] = `#${hex}`;
  }
  for (const [name, to] of Object.entries(map)) if (out[to]) out[name] = out[to];
  out.tx1 ??= out.dk1 ?? '#000000';
  out.bg1 ??= out.lt1 ?? '#ffffff';
  return out;
}

function colour(node: Xml | undefined, colours: Palette): string | undefined {
  const c = elements(node)[0];
  if (!c) return undefined;
  const base = c.name === 'srgbClr' ? `#${c.attrs.val}` : c.name === 'schemeClr' ? colours[c.attrs.val ?? ''] : c.name === 'sysClr' ? `#${c.attrs.lastClr}` : undefined;
  if (!base || !/^#[0-9a-f]{6}$/i.test(base)) return undefined;
  let rgb = [1, 3, 5].map((i) => parseInt(base.slice(i, i + 2), 16));
  for (const m of elements(c)) {
    const v = Number(m.attrs.val) / 100000;
    if (m.name === 'lumMod' || m.name === 'shade') rgb = rgb.map((x) => x * v);
    if (m.name === 'lumOff') rgb = rgb.map((x) => x + 255 * v);
    if (m.name === 'tint') rgb = rgb.map((x) => 255 - (255 - x) * v);
    if (m.name === 'alpha' && v < 0.05) return undefined;
  }
  return `#${rgb.map((x) => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, '0')).join('')}`;
}

const styleColour = (sp: Xml, ref: string, spPr: Xml | undefined, colours: Palette) => {
  const found = child(sp, 'style', ref);
  if (!found || found.attrs.idx === '0' || (ref === 'fillRef' && child(spPr, 'gradFill'))) return undefined;
  return colour(found, colours);
};

function mergeLook(look: Look, pPr: Xml | undefined, colours: Palette) {
  if (!pPr) return;
  if (pPr.attrs.algn) look.align = pPr.attrs.algn;
  if (child(pPr, 'buNone')) Object.assign(look, { bullet: null, auto: undefined });
  const char = child(pPr, 'buChar')?.attrs.char;
  if (char) Object.assign(look, { bullet: char, auto: undefined });
  const auto = child(pPr, 'buAutoNum')?.attrs.type;
  if (auto) Object.assign(look, { bullet: null, auto });
  mergeRun(look, child(pPr, 'defRPr'), colours);
}

function mergeRun(look: Look, props: Xml | undefined, colours: Palette) {
  if (!props) return;
  if (props.attrs.sz) look.size = Number(props.attrs.sz) / 100;
  if (props.attrs.b) look.bold = props.attrs.b === '1' || props.attrs.b === 'true';
  if (props.attrs.i) look.italic = props.attrs.i === '1' || props.attrs.i === 'true';
  look.colour = colour(child(props, 'solidFill'), colours) ?? look.colour;
}
