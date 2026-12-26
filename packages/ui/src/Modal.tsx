import { type ReactNode, useEffect, useId, useLayoutEffect, useRef } from 'react';
import { IconButton } from './buttons';
import { cx } from './cx';
import { IconClose } from './icons';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** Buttons along the bottom. Put the main action last. */
  footer?: ReactNode;
  wide?: boolean;
  /** When given, the content is a form: Enter submits it, and footer buttons can be `type="submit"`. */
  onSubmit?: () => void;
}

/** Keeps a bottom sheet above the on-screen keyboard. iPhone does not resize the page for it. */
function useKeyboardInset(open: boolean, ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const view = window.visualViewport;
    if (!open || !view) return;
    const update = () => {
      const style = ref.current?.style;
      style?.setProperty('--keyboard', `${Math.max(0, innerHeight - view.height - view.offsetTop)}px`);
      style?.setProperty('--visible-height', `${view.height}px`);
    };
    update();
    view.addEventListener('resize', update);
    view.addEventListener('scroll', update);
    return () => {
      view.removeEventListener('resize', update);
      view.removeEventListener('scroll', update);
    };
  }, [open, ref]);
}

/**
 * A dialog on a computer, and a sheet from the bottom on a phone. Focus moves in, stays in, and goes
 * back where it was. Escape, the close button and tapping outside all call `onClose`.
 */
export function Dialog({ open, ...rest }: ModalProps) {
  return open ? <OpenModal {...rest} /> : null;
}

function OpenModal({ onClose, title, children, footer, wide, onSubmit }: Omit<ModalProps, 'open'>) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const pressedOutside = useRef(false);
  useKeyboardInset(true, ref);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    // A field marked for first focus wins over the close button.
    dialog?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    return () => dialog?.close();
  }, []);

  const inside = (
    <>
      <div className="u-modal__body">{children}</div>
      {footer && <div className="u-modal__foot">{footer}</div>}
    </>
  );
  return (
    // Clicks on the backdrop land on the dialog itself. Keyboard users have Escape and the close button.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={ref} aria-labelledby={id} className={cx('u-modal', wide && 'u-modal--wide')}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // The browser can close it without asking, for example on a second Escape.
      onClose={() => ref.current && !ref.current.open && onClose()}
      onPointerDown={(e) => (pressedOutside.current = e.target === e.currentTarget)}
      onClick={(e) => {
        if (pressedOutside.current && e.target === e.currentTarget) onClose();
      }}
    >
      <div className="u-modal__head">
        <h2 id={id}>{title}</h2>
        <IconButton icon={IconClose} label="Close" onClick={onClose} />
      </div>
      {onSubmit ? (
        <form
          style={{ display: 'contents' }}
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          {inside}
        </form>
      ) : inside}
    </dialog>
  );
}

/** A short list of things to do or pick from. Same behaviour as Dialog, without buttons along the bottom. */
export function Sheet(props: Omit<ModalProps, 'footer' | 'onSubmit' | 'wide'>) {
  return <Dialog {...props} />;
}
