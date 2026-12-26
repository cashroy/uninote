import type { PaperWord } from '@uninote/core';

/** The usual word where the student's device is set up. Only a starting point: it is shown and easy to change. */
export function guessWord(language: string): PaperWord {
  const region = language.split('-').slice(1).find((part) => part.length === 2)?.toUpperCase();
  if (region === 'NZ') return 'paper';
  if (region === 'AU') return 'unit';
  if (region && ['GB', 'IE', 'ZA', 'SG'].includes(region)) return 'module';
  return 'course';
}
