import { child, elements, textOf, type Xml } from './xml';

const NARY: Record<string, string> = { '∑': '\\sum', '∏': '\\prod', '∫': '\\int', '∬': '\\iint', '∮': '\\oint', '⋃': '\\bigcup', '⋂': '\\bigcap' };
const ACCENT: Record<string, string> = { '\u0302': '\\hat', '\u0303': '\\tilde', '\u0304': '\\bar', '\u0305': '\\overline', '\u20d7': '\\vec', '\u0307': '\\dot', '\u0308': '\\ddot' };
const FUNCTIONS = /^(sin|cos|tan|cot|sec|csc|log|ln|exp|lim|max|min|det|sinh|cosh|tanh|arcsin|arccos|arctan)$/;
const DELIMITER: Record<string, string> = { '{': '\\{', '}': '\\}', '': '.', '〈': '\\langle', '〉': '\\rangle', '‖': '\\|' };

/** Word's equation format, as LaTeX for KaTeX to draw. */
export function toTex(node: Xml | undefined): string {
  return (node?.kids ?? []).map((k) => (typeof k === 'string' ? '' : one(k))).join('');
}

function one(n: Xml): string {
  const part = (name: string) => toTex(child(n, name));
  const setting = (name: string) => child(n, `${n.name}Pr`, name)?.attrs.val;
  switch (n.name) {
    case 'r': {
      const text = elements(n, 't').map(textOf).join('');
      if (child(n, 'rPr', 'nor') && /[a-z]{2}/i.test(text)) return `\\text{${text.replace(/[\\{}$&#^_%~]/g, ' ')}}`;
      return text.replace(/[\\{}$&#%~]/g, (c) => (c === '\\' ? '\\backslash ' : c === '~' ? '\\sim ' : `\\${c}`));
    }
    case 'f': return `\\frac{${part('num')}}{${part('den')}}`;
    case 'sSup': return `{${part('e')}}^{${part('sup')}}`;
    case 'sSub': return `{${part('e')}}_{${part('sub')}}`;
    case 'sSubSup': return `{${part('e')}}_{${part('sub')}}^{${part('sup')}}`;
    case 'rad': return part('deg') ? `\\sqrt[${part('deg')}]{${part('e')}}` : `\\sqrt{${part('e')}}`;
    case 'nary': {
      const symbol = setting('chr') ?? '∫';
      const [sub, sup] = [part('sub'), part('sup')];
      return `${NARY[symbol] ?? symbol}${sub && `_{${sub}}`}${sup && `^{${sup}}`} ${part('e')}`;
    }
    case 'd': {
      const [open, close] = [setting('begChr') ?? '(', setting('endChr') ?? ')'];
      return `\\left${DELIMITER[open] ?? open}${elements(n, 'e').map(toTex).join(' \\middle| ')}\\right${DELIMITER[close] ?? close}`;
    }
    case 'func': {
      const name = part('fName').trim();
      return `${FUNCTIONS.test(name) ? `\\${name}` : name} ${part('e')}`;
    }
    case 'limLow': return `\\underset{${part('lim')}}{${part('e').trim()}}`;
    case 'limUpp': return `\\overset{${part('lim')}}{${part('e').trim()}}`;
    case 'acc': return `${ACCENT[setting('chr') ?? '\u0302'] ?? '\\hat'}{${part('e')}}`;
    case 'bar': return `${setting('pos') === 'top' ? '\\overline' : '\\underline'}{${part('e')}}`;
    case 'm': return `\\begin{matrix}${elements(n, 'mr').map((r) => elements(r, 'e').map(toTex).join(' & ')).join(' \\\\ ')}\\end{matrix}`;
    case 'eqArr': return `\\begin{aligned}${elements(n, 'e').map(toTex).join(' \\\\ ')}\\end{aligned}`;
    default: return n.name.endsWith('Pr') ? '' : toTex(n);
  }
}
