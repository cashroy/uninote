import { useEffect, useState } from 'react';

/** Shows a choice at once, while it is being saved. If it never is, it goes back to what is there. */
export function usePending<V>(value: V, save: (value: V) => void): [V, (value: V) => void] {
  const [pending, setPending] = useState<{ value: V } | null>(null);
  useEffect(() => setPending(null), [value]);
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setPending(null), 1000);
    return () => clearTimeout(timer);
  }, [pending]);
  return [
    pending ? pending.value : value,
    (next) => {
      setPending({ value: next });
      save(next);
    },
  ];
}
