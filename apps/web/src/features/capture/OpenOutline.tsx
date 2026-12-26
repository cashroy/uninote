import type { Item } from '@uninote/core';
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { paths } from '../../app/paths';

/** The menu entry on an outline. It has a page of its own. */
export default function OpenOutline({ item, onClose }: { item: Item; onClose: () => void }) {
  const navigate = useNavigate();
  const gone = useRef(false);
  useEffect(() => {
    if (gone.current) return;
    gone.current = true;
    onClose();
    void navigate(paths.outline(item));
  }, [item, navigate, onClose]);
  return null;
}
