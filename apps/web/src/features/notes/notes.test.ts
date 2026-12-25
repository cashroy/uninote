import 'fake-indexeddb/auto';
import { type Database, newId, openDatabase } from '@uninote/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { draftKey, forgetDrafts } from './drafts';
import { schema } from './schema';
import { parseMarkdown, toMarkdown } from './markdown';
import { conflicts, nameFrom, newNote, NoteSaver, saveNote } from './save';

describe('Markdown', () => {
  const same = [
    '# One\n\n## Two\n\nWords with **bold**, *italic*, ~~gone~~ and `code`.',
    '- a\n- b\n  - c',
    '1. first\n2. second',
    '- [ ] to do\n- [x] done',
    '> quoted',
    '```py\nprint("$x$")\n```',
    'Inline $x^2 + \\frac{1}{2}$ maths.',
    '$$\n\\int_0^1 x\\,dx\n$$',
    '[Other note](uninote:items/abc)',
    '![Board](uninote:files/abc)',
    '---',
    'It costs \\$5 or \\$6.',
    '1\\. Not a list',
    '\\# Not a heading',
  ];
  it.each(['[todo] ask Sam', '[a](/x)', '[a]: /x', '[ ] not a box', '[x]', '[a] and [b]', '[[a]]', '[link removed]'])('keeps the typed words %j as words', (typed) => {
    const doc = schema.node('doc', null, [schema.node('paragraph', null, [schema.text(typed)]), schema.node('bullet_list', null, [schema.node('list_item', null, [schema.node('paragraph', null, [schema.text(typed)])])])]);
    expect(parseMarkdown(toMarkdown(doc)).toJSON()).toEqual(doc.toJSON());
  });
  it.each(same)('keeps %j as it is', (md) => expect(toMarkdown(parseMarkdown(md)).trim()).toBe(md));

  it.each(['| a | b |\n| --- | :-: |\n| 1 | x \\| y |', 'a\\\nb', '- [ ] a\n\n  more', '* star\n* list', 'text\n- list right after', '# \n\nx'])('reads back what it writes for %j', (md) => {
    const doc = parseMarkdown(md);
    expect(parseMarkdown(toMarkdown(doc)).toJSON()).toEqual(doc.toJSON());
  });

  it('takes no HTML and no unsafe links', () => {
    const json = JSON.stringify(parseMarkdown('<script>x</script> [a](javascript:alert(1)) <img src=x onerror=y>').toJSON());
    expect(json).not.toContain('"href":"javascript');
    expect(json).toContain('<script>');
  });
});

describe('saving', () => {
  let db: Database;
  let paperId = '';
  const store = new Map<string, string>();
  beforeEach(async () => {
    store.clear();
    vi.stubGlobal('localStorage', new Proxy({}, {
      get: (_, k) => ({
        getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, v: string) => void store.set(key, v), removeItem: (key: string) => void store.delete(key),
      })[k as string],
      ownKeys: () => [...store.keys()],
      getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
    }));
    db = await openDatabase({ name: `t-${newId()}` });
    paperId = (await db.papers.create({ name: 'P' })).id;
  });
  /** Opening the app again. It looks for drafts once each time, so it needs a fresh copy of the module. */
  const nextVisit = async (opened = db) => {
    vi.resetModules();
    await (await import('./save')).recoverDrafts(opened);
  };
  const make = async (body = '') => {
    const item = (await db.items.get(await newNote(db, { paperId, week: 1, body })))!;
    return { item, note: (await db.notes.get(item.noteId!))! };
  };

  it('names a note after its first words', () => {
    expect(nameFrom('', '\n## **Graphs** and trees\nmore')).toBe('Graphs and trees');
    expect(nameFrom('Mine', 'x')).toBe('Mine');
    expect(nameFrom('', '')).toBe('Untitled note');
  });

  it('saves what was typed last and names the item', async () => {
    const { item, note } = await make();
    const saver = new NoteSaver(db, note);
    saver.change(() => 'one');
    saver.change(() => 'one two');
    await saver.flush();
    expect((await db.notes.get(note.id))!.body).toBe('one two');
    expect((await db.items.get(item.id))!.title).toBe('one two');
    expect(saver.state).toBe('saved');
  });

  it('keeps both when the note changed underneath', async () => {
    const { note } = await make('start');
    await db.notes.update(note.id, { body: 'from the other device' });
    await saveNote(db, { id: note.id, base: 'start', body: 'typed here' });
    const copies = await db.notes.list({ where: { conflictOf: note.id } });
    expect((await db.notes.get(note.id))!.body).toBe('typed here');
    expect(copies.map((c) => c.body)).toEqual(['from the other device']);
  });

  it('brings back what was typed as the tab closed', async () => {
    const { note } = await make('start');
    const saver = new NoteSaver(db, note);
    saver.change(() => 'start and more');
    // The page goes away before the database can answer.
    const write = vi.spyOn(db, 'write').mockReturnValueOnce(new Promise(() => undefined) as never);
    saver.leave();
    await vi.waitFor(() => expect(write).toHaveBeenCalled());
    expect(store.size).toBe(1);
    await nextVisit();
    expect((await db.notes.get(note.id))!.body).toBe('start and more');
    expect(store.size).toBe(0);
  });

  it('keeps them for their own library when another one opens first, and until that library is removed', async () => {
    const { note } = await make('start');
    const saver = new NoteSaver(db, note);
    const typeAndClose = async (body: string) => {
      saver.change(() => body);
      vi.spyOn(db, 'write').mockReturnValueOnce(new Promise(() => undefined) as never);
      saver.leave();
      await Promise.resolve();
    };
    await typeAndClose('start and more');
    const other = await openDatabase({ name: `t-${newId()}` });
    await nextVisit(other);
    expect(await other.notes.list()).toEqual([]);
    forgetDrafts(other.idb.name);
    expect(store.size).toBe(1);
    await vi.waitFor(() => expect(vi.mocked(db.write)).toHaveBeenCalled());
    await nextVisit();
    expect((await db.notes.get(note.id))!.body).toBe('start and more');
    expect(store.size).toBe(0);
    store.set(draftKey(db.idb.name, note.id), '{}');
    forgetDrafts(db.idb.name);
    expect(store.size).toBe(0);
  });

  /** Closes the tab while the first save is on its way, which either lands or is stopped. */
  const closeDuringSave = async (lands: boolean, more?: string) => {
    const { note } = await make('start');
    const saver = new NoteSaver(db, note);
    saver.change(() => 'start, first save');
    const write = db.write.bind(db);
    vi.spyOn(db, 'write').mockImplementationOnce((work) => (lands ? write(work) : Promise.resolve()).then(() => new Promise(() => undefined)) as never);
    void saver.flush();
    await vi.waitFor(async () => expect((await db.notes.get(note.id))!.body).toBe(lands ? 'start, first save' : 'start'));
    if (more) saver.change(() => more);
    saver.leave();
    await nextVisit();
    return { body: (await db.notes.get(note.id))!.body, copies: (await db.notes.list({ where: { conflictOf: note.id } })).length };
  };
  it('keeps words whose save was stopped by the tab closing', async () => {
    expect(await closeDuringSave(false)).toEqual({ body: 'start, first save', copies: 0 });
  });
  it('does not take its own half-finished save for somebody else’s change', async () => {
    expect(await closeDuringSave(true, 'start, first save, more')).toEqual({ body: 'start, first save, more', copies: 0 });
  });
  it('keeps a new title typed as the tab closed, and leaves newer text alone', async () => {
    const { note } = await make('start');
    const saver = new NoteSaver(db, note);
    saver.rename('A title');
    vi.spyOn(db, 'write').mockReturnValueOnce(new Promise(() => undefined) as never);
    saver.leave();
    await vi.waitFor(() => expect(db.write).toHaveBeenCalled());
    await db.notes.update(note.id, { body: 'from the phone' });
    await nextVisit();
    expect(await db.notes.get(note.id)).toMatchObject({ title: 'A title', body: 'from the phone' });
    expect(await db.notes.list({ where: { conflictOf: note.id } })).toHaveLength(0);
  });

  it('tries again after a save fails', async () => {
    const { note } = await make();
    const saver = new NoteSaver(db, note);
    saver.change(() => 'words');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(db, 'write').mockRejectedValueOnce(new Error('full'));
    await saver.flush();
    expect(saver.state).toBe('failed');
    await saver.flush();
    expect(saver.state).toBe('saved');
    expect((await db.notes.get(note.id))!.body).toBe('words');
    warn.mockRestore();
  });

  it('settles a conflict each way, and can undo it', async () => {
    const { note } = await make('mine');
    const copy = await db.notes.create({ body: 'other', conflictOf: note.id });
    const undoOther = await conflicts.keepOther(db, note, copy);
    expect((await db.notes.get(note.id))!.body).toBe('other');
    expect(await db.notes.get(copy.id)).toBeUndefined();
    await undoOther();
    expect((await db.notes.get(note.id))!.body).toBe('mine');
    const undoBoth = await conflicts.keepBoth(db, note, copy);
    expect((await db.items.list({ where: { paperId } })).map((i) => i.title)).toHaveLength(2);
    expect((await db.notes.get(copy.id))!.conflictOf).toBeNull();
    await undoBoth();
    expect((await db.notes.get(copy.id))!.conflictOf).toBe(note.id);
    expect(await db.items.list({ where: { paperId } })).toHaveLength(1);
    await conflicts.keepMine(db, copy);
    expect(await db.notes.list({ where: { conflictOf: note.id } })).toEqual([]);
  });
});
