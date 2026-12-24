import { useEffect, useState } from 'react';
import { useDb } from '../../data';
import { type Asked, listAsked, onAsked } from './store';

/** Questions asked on this device, newest first. Undefined until they are read. */
export function useAsked(): Asked[] | undefined {
  const db = useDb();
  const [list, setList] = useState<Asked[]>();
  useEffect(() => {
    let stopped = false;
    const look = () => void listAsked(db).then((l) => !stopped && setList(l));
    look();
    const off = onAsked(look);
    return () => {
      stopped = true;
      off();
    };
  }, [db]);
  return list;
}
