import { Sheet } from '@uninote/ui';
import type { AddActionProps } from '../../app/feature';
import { useLibrary } from '../../data';
import { FileButton } from './FileButton';
import styles from './papers.module.css';

/** The + menu's File entry. Phones only open the picker from a press on this page, so there is a button. */
export default function AddFile({ paperId, onClose }: AddActionProps) {
  const { papers } = useLibrary();
  const paper = papers.find((p) => p.id === paperId);
  return (
    <Sheet open onClose={onClose} title={paper ? `Add to ${paper.name}` : 'Add files'}>
      <div className={styles.form}>
        <p>Slides, documents, photos, spreadsheets or code. You can pick several at once.</p>
        <FileButton paperId={paperId} variant="primary" size="lg" wide onPicked={onClose} data-autofocus>Choose files or photos</FileButton>
      </div>
    </Sheet>
  );
}
