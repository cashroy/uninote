import { addPaper, type Database, type FileStore, type PaperWord, termStartFrom } from '@uninote/core';
import { titleFrom } from '../papers/guess';
import { addItem } from '../papers/items';
import { readSoon } from '../search/text/runner';

/** A name for the paper from the outline's file name: its code when there is one. */
export function paperNameFrom(file: { name: string; type: string }): string {
  const title = titleFrom(file.name, file.type).replace(/\.\w{2,5}$/, '').replace(/[-_]+/g, ' ');
  const code = /\b([A-Z]{2,6}) ?(\d{3,4}[A-Z]?)\b/i.exec(title);
  if (code) return `${code[1]!.toUpperCase()}${code[2]!.toUpperCase()}`;
  const rest = title.replace(/\b(?:paper|course|module|unit|subject)?\s*(?:outline|syllabus|handbook|guide|info(?:rmation)?)\b/gi, ' ').replace(/\b(?:19|20)\d\d\b/g, ' ').replace(/\s+/g, ' ').trim();
  return (rest || title).slice(0, 60);
}

/** First run from an outline: makes the paper, keeps the file in it, and returns the item to read. */
export async function startFromOutline(db: Database, files: FileStore, file: File, { word, week, today }: { word: PaperWord; week: number | null; today: string }): Promise<string> {
  const { file: record } = await files.add(file, file.name);
  const item = await db.write(async (tx) => {
    await tx.settings.put('paperWord', { value: word });
    await tx.settings.put('welcomed', { value: true });
    if (week) await tx.terms.create({ startDate: termStartFrom(today, week) });
    const paper = await addPaper(tx, { name: paperNameFrom(file) });
    return addItem(tx, { paperId: paper.id, type: 'file', kind: 'outline', title: titleFrom(file.name, file.type), fileId: record.id, week: null });
  });
  readSoon(record.id);
  return item.id;
}
