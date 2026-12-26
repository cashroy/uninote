import { type KeyboardEvent, type ReactNode, useId, useRef } from 'react';

export interface Tab<V extends string> {
  value: V;
  label: string;
  content: ReactNode;
}

/**
 * Tabs that swap content in place. For tabs that are pages with their own address, use links in a
 * `<nav className="u-tabs">` with `className="u-tab"` instead.
 */
export function Tabs<V extends string>({ label, tabs, value, onChange }: {
  label: string;
  tabs: readonly Tab<V>[];
  value: V;
  onChange: (value: V) => void;
}) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent) => {
    const at = tabs.findIndex((t) => t.value === value);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const index = (to + tabs.length) % tabs.length;
    onChange(tabs[index]!.value);
    (list.current?.children[index] as HTMLElement | undefined)?.focus();
  };
  return (
    <>
      <div ref={list} role="tablist" aria-label={label} className="u-tabs">
        {tabs.map((t) => (
          <button
            key={t.value} type="button" role="tab" id={`${id}-${t.value}`} aria-controls={`${id}-panel`}
            aria-selected={t.value === value} tabIndex={t.value === value ? 0 : -1} className="u-tab"
            onClick={() => onChange(t.value)} onKeyDown={onKeyDown}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${value}`} tabIndex={0}>
        {tabs.find((t) => t.value === value)?.content}
      </div>
    </>
  );
}
