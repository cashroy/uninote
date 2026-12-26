import type { Paper } from '@uninote/core';

type Named = Pick<Paper, 'id' | 'name' | 'title'>;

const plain = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');
const code = (s: string) => /^(\p{L}{2,8})(\d{2,5}\p{L}?)$/u.exec(plain(s));

/** Whether two codes are the same paper written slightly differently: COMP103 and COMPX103. */
function sameCode(a: string, b: string): boolean {
  const [x, y] = [code(a), code(b)];
  return !!x && !!y && x[2] === y[2] && (x[1]!.startsWith(y[1]!) || y[1]!.startsWith(x[1]!));
}

const only = <T>(found: T[]): T | null => (found.length === 1 ? found[0]! : null);

/**
 * The paper someone means by a word or two, or null when none or several fit. In order: its name, its code
 * written differently, its full title, then just the letters of its code when only one paper has them.
 */
export function matchPaper<P extends Named>(text: string, papers: readonly P[]): P | null {
  const wanted = plain(text);
  if (wanted.length < 2) return null;
  return (
    only(papers.filter((p) => plain(p.name) === wanted)) ??
    only(papers.filter((p) => sameCode(p.name, text))) ??
    only(papers.filter((p) => p.title && plain(p.title) === wanted)) ??
    (wanted.length >= 3 && /^\p{L}+$/u.test(wanted) ? only(papers.filter((p) => code(p.name)?.[1] === wanted)) : null)
  );
}

/** The paper for a course name from a calendar, such as `COMPX101-26A (HAM)` or `2026 S1: Introduction to Logic`. */
export function matchCourse<P extends Named>(course: string, papers: readonly P[]): P | null {
  const whole = matchPaper(course, papers);
  if (whole) return whole;
  const text = plain(course);
  const inside = (name: string) => plain(name).length >= 4 && text.includes(plain(name));
  const parts = course.split(/[^\p{L}\p{N}]+/u);
  return (
    only(papers.filter((p) => inside(p.name))) ??
    only(papers.filter((p) => parts.some((part) => sameCode(part, p.name)))) ??
    only(papers.filter((p) => plain(p.title).length >= 6 && inside(p.title)))
  );
}
