import { type ComponentProps, type ReactNode, useEffect, useId, useState } from 'react';
import { cx } from './cx';
import { IconAlert, IconDown } from './icons';

interface FieldText {
  label: ReactNode;
  hint?: ReactNode;
  /** What went wrong and what to do about it. */
  error?: string | null | undefined;
  /** Keep the label for screen readers only. */
  hideLabel?: boolean;
}

interface ControlProps {
  id: string;
  'aria-describedby': string | undefined;
  'aria-invalid': true | undefined;
}

/** Label, hint and error around any control. Spread the props it gives you onto the control. */
export function Field({ label, hint, error, hideLabel, children }: FieldText & { children: (props: ControlProps) => ReactNode }) {
  const id = useId();
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  return (
    <div className="u-field">
      <label htmlFor={id} className={cx('u-field__label', hideLabel && 'u-hidden')}>{label}</label>
      {children({ id, 'aria-describedby': described, 'aria-invalid': error ? true : undefined })}
      {hint && <p id={`${id}-hint`} className="u-field__hint">{hint}</p>}
      <div aria-live="polite" style={error ? undefined : { display: 'contents' }}>
        {error && <p id={`${id}-error`} className="u-field__error"><IconAlert />{error}</p>}
      </div>
    </div>
  );
}

export function TextField({ label, hint, error, hideLabel, className, ...rest }: FieldText & ComponentProps<'input'>) {
  return (
    <Field {...{ label, hint, error, hideLabel }}>
      {(props) => <input type="text" className={cx('u-input', className)} {...rest} {...props} />}
    </Field>
  );
}

export function TextArea({ label, hint, error, hideLabel, className, ...rest }: FieldText & ComponentProps<'textarea'>) {
  return (
    <Field {...{ label, hint, error, hideLabel }}>
      {(props) => <textarea className={cx('u-input', className)} {...rest} {...props} />}
    </Field>
  );
}

/**
 * Shows a choice at once, while the owner saves it. Values usually come from the database, a moment
 * later. If the owner never takes the choice, it goes back to what they say it is.
 */
function useChoice<V>(value: V, onChange: (value: V) => void): [V, (value: V) => void] {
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
      onChange(next);
    },
  ];
}

export interface Option<V extends string> {
  value: V;
  label: string;
}

/** The device's own picker, so it works the way each device's users expect. */
export function Select<V extends string>({ label, hint, error, hideLabel, options, value, onChange, className, ...rest }: FieldText &
  Omit<ComponentProps<'select'>, 'value' | 'onChange' | 'children'> & {
    options: readonly Option<V>[];
    value: V;
    onChange: (value: V) => void;
  }) {
  const [shown, choose] = useChoice(value, onChange);
  return (
    <Field {...{ label, hint, error, hideLabel }}>
      {(props) => (
        <span className="u-select">
          <select className={cx('u-input', className)} value={shown} onChange={(e) => choose(e.target.value as V)} {...rest} {...props}>
            {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <IconDown />
        </span>
      )}
    </Field>
  );
}

/** Two to four short choices, all visible. Radio buttons underneath, so arrow keys work. */
export function SegmentedControl<V extends string>({ label, options, value, onChange, wide }: {
  label: string;
  options: readonly Option<V>[];
  value: V;
  onChange: (value: V) => void;
  wide?: boolean;
}) {
  const name = useId();
  const [shown, choose] = useChoice(value, onChange);
  return (
    <div role="radiogroup" aria-label={label} className={cx('u-segments', wide && 'u-segments--wide')}>
      {options.map((o) => (
        <label key={o.value} className="u-segments__option">
          <input type="radio" name={name} value={o.value} checked={o.value === shown} onChange={() => choose(o.value)} />
          <span>{o.label}</span>
        </label>
      ))}
    </div>
  );
}
