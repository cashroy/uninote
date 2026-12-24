import { createContext, type ReactNode, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, IconButton } from './buttons';
import { IconClose } from './icons';

export interface ToastOptions {
  text: string;
  /** Shows an Undo button. */
  undo?: () => void | Promise<unknown>;
  /** Another action instead of undo. */
  action?: { label: string; run: () => void };
  /** Milliseconds, or null to stay until closed. */
  duration?: number | null;
}

interface Shown extends ToastOptions {
  id: number;
}

const ToastContext = createContext<((toast: ToastOptions) => void) | null>(null);

/** `const toast = useToast(); toast({ text: 'Note deleted', undo: () => db.notes.restore(id) });` */
export function useToast() {
  const show = useContext(ToastContext);
  if (!show) throw new Error('useToast needs a ToastProvider above it');
  return show;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Shown | null>(null);
  const count = useRef(0);
  const region = useRef<HTMLDivElement>(null);
  const show = useCallback((next: ToastOptions) => setToast({ ...next, id: ++count.current }), []);
  const close = useCallback((id: number) => setToast((t) => (t?.id === id ? null : t)), []);

  // Opening it again puts it above any dialog that opened since.
  useLayoutEffect(() => {
    const el = region.current;
    if (!el?.showPopover) return;
    if (el.matches(':popover-open')) el.hidePopover();
    if (toast) el.showPopover();
  }, [toast]);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div ref={region} popover="manual" className="u-toasts">
        {toast && <ToastBox key={toast.id} toast={toast} onClose={close} />}
      </div>
      {/* Always in the page, because screen readers only announce changes to a region they already know. */}
      <div role="status" className="u-hidden">
        {toast && `${toast.text}.${toast.undo ? ' Undo is available.' : ''}`}
      </div>
    </ToastContext.Provider>
  );
}

function ToastBox({ toast, onClose }: { toast: Shown; onClose: (id: number) => void }) {
  const { id, text, undo, action, duration = undo || action ? 8000 : 4000 } = toast;
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held || duration === null) return;
    const timer = setTimeout(() => onClose(id), duration);
    return () => clearTimeout(timer);
  }, [held, duration, id, onClose]);
  const button = useMemo(() => (undo ? { label: 'Undo', run: () => void undo() } : action), [undo, action]);
  return (
    // Waits while the pointer or focus is on it, so nobody loses the race to press Undo.
    <div
      className="u-toast" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}
    >
      <span className="u-toast__text">{text}</span>
      {button && (
        <Button
          variant="quiet" size="sm"
          onClick={() => {
            button.run();
            onClose(id);
          }}
        >
          {button.label}
        </Button>
      )}
      <IconButton icon={IconClose} label="Dismiss" onClick={() => onClose(id)} />
    </div>
  );
}
