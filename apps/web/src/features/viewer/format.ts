import type { FileRecord } from '@uninote/core';

/** How a file is opened, decided by its name first because browsers often do not know the type. */
export type Format = 'pdf' | 'word' | 'slides' | 'sheet' | 'image' | 'markdown' | 'notebook' | 'text' | 'code' | 'audio' | 'video' | 'other';

const lists: Partial<Record<Format, string>> = {
  pdf: 'pdf',
  word: 'docx docm dotx',
  slides: 'pptx pptm ppsx potx',
  sheet: 'xlsx xlsm xltx',
  image: 'png jpg jpeg jfif gif webp avif bmp svg heic heif ico',
  markdown: 'md markdown mdown',
  notebook: 'ipynb',
  text: 'txt text log csv tsv rst tex bib srt vtt',
  code:
    'py js mjs cjs ts tsx jsx java c h cpp cc cxx hpp cs go rs rb php swift kt kts scala r jl m lua pl sh bash zsh ps1 bat sql html htm css scss less ' +
    'json xml yaml yml toml ini cfg conf hs ml ex exs erl clj lisp scm asm s v vhd vhdl sv dart f90 f95 pas gradle make cmake dockerfile gitignore',
  audio: 'mp3 m4a aac wav ogg oga opus flac',
  video: 'mp4 m4v mov webm',
};
const BY_EXTENSION = new Map(Object.entries(lists).flatMap(([format, all]) => all.split(' ').map((e) => [e, format as Format])));

export const extension = (name: string): string => /\.([^.\s]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';

export function formatOf({ name, mime }: Pick<FileRecord, 'name' | 'mime'>): Format {
  const known = BY_EXTENSION.get(extension(name) || name.toLowerCase());
  if (known) return known;
  if (mime === 'application/pdf') return 'pdf';
  if (mime.includes('wordprocessingml')) return 'word';
  if (mime.includes('presentationml')) return 'slides';
  if (mime.includes('spreadsheetml')) return 'sheet';
  if (mime === 'text/markdown') return 'markdown';
  const kind = mime.split('/')[0];
  if (kind === 'image' || kind === 'audio' || kind === 'video' || kind === 'text') return kind;
  return 'other';
}

/** Formats whose words can be read, for search and for answers. */
export const hasText = (format: Format): boolean => ['pdf', 'word', 'slides', 'sheet', 'markdown', 'notebook', 'text', 'code'].includes(format);

/** What to call it: "PDF", "Word", or the ending of its name. */
export function formatLabel(file: Pick<FileRecord, 'name' | 'mime'>): string {
  const format = formatOf(file);
  const label: Partial<Record<Format, string>> = {
    pdf: 'PDF', word: 'Word', slides: 'PowerPoint', sheet: 'Excel', image: 'Image', markdown: 'Markdown', notebook: 'Notebook', audio: 'Audio', video: 'Video',
  };
  return label[format] ?? (extension(file.name).toUpperCase() || 'File');
}

export function fileSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} bytes`;
  if (bytes < 1e6) return `${Math.round(bytes / 1e3)} KB`;
  return bytes < 1e9 ? `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB` : `${(bytes / 1e9).toFixed(1)} GB`;
}
