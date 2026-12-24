import { currentTerm, termMoment } from '@uninote/core';
import { Button, Dialog, IconButton, IconClose, IconImage, IconScan, Select, TextField } from '@uninote/ui';
import { useRef, useState } from 'react';
import type { AddActionProps } from '../../app/feature';
import { keepStorage } from '../../app/storage';
import { useDates, useDb, useFiles, useLibrary, useWords } from '../../data';
import { PaperDialog } from '../papers/PaperDialog';
import { useWeekOptions } from '../papers/weeks';
import styles from './capture.module.css';
import { keepPhotos, type PictureItem, picturesOf } from './photos';
import { ReadPhotos } from './ReadPhotos';
import { Thumb } from './Thumb';

const MOST = 20;

/** Windows does not know what an iPhone photo is. Without its type it could not be shown on any device. */
function asPhoto(file: File): File | null {
  const heic = /\.(heic|heif)$/i.exec(file.name);
  if (!file.type && heic) return new File([file], file.name, { type: `image/${heic[1]!.toLowerCase()}`, lastModified: file.lastModified });
  return /^image\/(?!svg)/.test(file.type) ? file : null;
}

/** Photos of handwriting or paper into a note. The photos are saved first, so nothing depends on the AI. */
export default function Scan({ paperId, onClose }: AddActionProps) {
  const { papers, terms, today } = useLibrary();
  const { One } = useWords();
  const { date } = useDates();
  const db = useDb();
  const files = useFiles();
  const [photos, setPhotos] = useState<File[]>([]);
  const [paper, setPaper] = useState(papers.find((p) => p.id === paperId)?.id ?? papers[0]?.id ?? '');
  const term = terms.find((t) => t.id === papers.find((p) => p.id === paper)?.termId) ?? currentTerm(terms, today);
  const now = term ? termMoment(term, today).week : null;
  const [picked, setWeek] = useState<string | null>(null);
  const week = picked ?? String(now ?? 'none');
  const weeks = useWeekOptions(papers.find((p) => p.id === paper) ?? null, [now]);
  const [title, setTitle] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<PictureItem | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const usual = `Scan, ${date(today, { weekday: false })}`;

  if (!papers.length) return <PaperDialog open onClose={onClose} onSaved={(p) => setPaper(p.id)} />;
  if (saved) return <ReadPhotos from={saved} justSaved onClose={onClose} />;

  const take = (list: FileList | null) => {
    const images = [...(list ?? [])].flatMap((f) => asPhoto(f) ?? []);
    const all = [...photos, ...images];
    setProblem(all.length > MOST ? `Up to ${MOST} photos fit in one scan. The rest were left out.` : list?.length && !images.length ? 'Those are not photos. Add documents with Add files instead.' : null);
    setPhotos(all.slice(0, MOST));
  };
  const save = async () => {
    if (!photos.length || saving) return;
    setSaving(true);
    try {
      const id = await keepPhotos(db, files, photos, { paperId: paper, week: week === 'none' ? null : Number(week), title: title.trim() || usual });
      void keepStorage();
      const item = (await db.items.get(id))!;
      setSaved((await picturesOf(db, item))!);
    } catch (error) {
      console.warn(error);
      setSaving(false);
      setProblem('The photos could not be saved. The device may be full. Free some space and try again.');
    }
  };
  const input = (ref: typeof camera, capture: boolean) => (
    <input
      ref={ref} type="file" accept="image/*" hidden aria-label={capture ? 'Photo to take' : 'Photos to scan'} {...(capture ? { capture: 'environment' as const } : { multiple: true })}
      onChange={(e) => {
        take(e.target.files);
        e.target.value = '';
      }}
    />
  );
  return (
    <Dialog
      open onClose={onClose} title="Scan a page" onSubmit={() => void save()}
      footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={!photos.length || saving}>{saving ? 'Saving' : 'Save'}</Button></>}
    >
      <div className={styles.form}>
        <p>Handwriting, a handout or a whiteboard. The photos are kept as they are, and you can have the words typed out under them.</p>
        <div role="alert">{problem && <p className={styles.problem}>{problem}</p>}</div>
        {photos.length > 0 && (
          <ul className={styles.thumbs}>
            {photos.map((p, i) => (
              <li key={`${p.name}-${i}`} className={styles.taken}>
                <Thumb photo={p} alt={`Photo ${i + 1}`} />
                <IconButton icon={IconClose} label={`Remove photo ${i + 1}`} onClick={() => setPhotos(photos.filter((_, x) => x !== i))} />
              </li>
            ))}
          </ul>
        )}
        <div className={styles.buttons}>
          <span className={styles.touchOnly}><Button icon={IconScan} onClick={() => camera.current?.click()}>{photos.length ? 'Take another' : 'Take a photo'}</Button></span>
          <Button icon={IconImage} onClick={() => library.current?.click()} data-autofocus>{photos.length ? 'Add photos' : 'Choose photos'}</Button>
          {input(camera, true)}
          {input(library, false)}
        </div>
        <TextField label="Title" placeholder={usual} value={title} maxLength={120} autoComplete="off" onChange={(e) => setTitle(e.target.value)} />
        <div className={styles.pair}>
          <Select label={One} value={paper} onChange={setPaper} options={papers.map((p) => ({ value: p.id, label: p.name }))} />
          <Select label="Week" value={week} onChange={setWeek} options={weeks} />
        </div>
      </div>
    </Dialog>
  );
}
