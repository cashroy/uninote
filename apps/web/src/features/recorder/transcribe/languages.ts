import type { ModelId } from './store';

/** Languages the larger model knows well enough to be of use. English has a model of its own, which is better at it. */
export const LANGUAGES = [
  ['en', 'English'], ['ar', 'Arabic'], ['zh', 'Chinese'], ['da', 'Danish'], ['nl', 'Dutch'], ['fi', 'Finnish'], ['fr', 'French'], ['de', 'German'], ['el', 'Greek'], ['hi', 'Hindi'],
  ['id', 'Indonesian'], ['it', 'Italian'], ['ja', 'Japanese'], ['ko', 'Korean'], ['ms', 'Malay'], ['mi', 'Māori'], ['no', 'Norwegian'], ['pl', 'Polish'], ['pt', 'Portuguese'],
  ['ru', 'Russian'], ['es', 'Spanish'], ['sv', 'Swedish'], ['th', 'Thai'], ['tr', 'Turkish'], ['uk', 'Ukrainian'], ['vi', 'Vietnamese'],
] as const;
export const LANGUAGE_OPTIONS = LANGUAGES.map(([value, label]) => ({ value: value as string, label: label as string }));
export const languageName = (code: string) => LANGUAGES.find(([c]) => c === code)?.[1] ?? code;
export const modelFor = (language: string): ModelId => (language === 'en' ? 'english' : 'many');
