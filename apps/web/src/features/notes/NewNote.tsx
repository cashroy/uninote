import { currentTerm, localDate, termMoment } from '@uninote/core';
import { useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router';
import type { AddActionProps } from '../../app/feature';
import { paths } from '../../app/paths';
import { useDb } from '../../data';
import { PickPaper } from '../papers/PickPaper';
import { noteKind } from '../recorder/guess';
import { newNote } from './save';

let making = false;

/** The + menu's Note entry: straight into a new note, asking for a paper only when none is open. */
export default function NewNote({ paperId, onClose }: AddActionProps) {
  const db = useDb();
  const navigate = useNavigate();
  const make = useCallback(async (id: string) => {
    // Effects run twice in development, and one press must make one note.
    if (making) return;
    making = true;
    try {
      const [paper, terms] = await Promise.all([db.papers.get(id), db.terms.list()]);
      const term = terms.find((t) => t.id === paper?.termId) ?? currentTerm(terms, localDate());
      const item = await newNote(db, { paperId: id, week: term ? termMoment(term, localDate()).week : null, kind: await noteKind(db, id) });
      void navigate(paths.item({ id: item }));
      onClose();
    } finally {
      making = false;
    }
  }, [db, navigate, onClose]);
  useEffect(() => {
    if (paperId) void make(paperId);
  }, [paperId, make]);
  return paperId ? null : <PickPaper title="Where does this note go?" onPick={(p) => void make(p.id)} onClose={onClose} />;
}
