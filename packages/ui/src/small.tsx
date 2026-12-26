import type { ComponentProps, CSSProperties, ReactElement, ReactNode } from 'react';
import { cx } from './cx';
import type { Icon } from './icons';

export function Card({ outlined, className, ...rest }: ComponentProps<'div'> & { outlined?: boolean }) {
  return <div className={cx('u-card', outlined && 'u-card--line', className)} {...rest} />;
}

export interface ListRowProps {
  title: ReactNode;
  detail?: ReactNode;
  icon?: Icon;
  /** Anything small in place of an icon. */
  lead?: ReactNode;
  /** Text or controls on the right. Controls here still work when the whole row can be pressed. */
  trail?: ReactNode;
  /** Makes the whole row a button. */
  onClick?: () => void;
  /** Makes the whole row a link: `link={(p) => <Link to="/x" {...p} />}` */
  link?: (props: { className: string; children: ReactNode }) => ReactElement;
}

export function ListRow({ title, detail, icon: Icon, lead, trail, onClick, link }: ListRowProps) {
  const main = { className: 'u-row__main', children: title };
  return (
    <div className="u-row">
      {(Icon || lead) && <span className="u-row__lead">{Icon ? <Icon /> : lead}</span>}
      <div className="u-row__text">
        {link ? link(main) : onClick ? <button type="button" onClick={onClick} {...main} /> : <div {...main} />}
        {detail && <div className="u-row__detail">{detail}</div>}
      </div>
      {trail && <div className="u-row__trail">{trail}</div>}
    </div>
  );
}

/** Says what goes here, and offers the one action that fills it. */
export function EmptyState({ icon: Icon, title, children, action, level = 2 }: {
  icon?: Icon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  /** Heading level, to fit the page around it. */
  level?: 2 | 3;
}) {
  const Heading = `h${level}` as const;
  return (
    <div className="u-empty">
      {Icon && <span className="u-empty__icon"><Icon /></span>}
      <Heading>{title}</Heading>
      {children && <p>{children}</p>}
      {action && <div className="u-empty__action">{action}</div>}
    </div>
  );
}

/** Leave `value` out when there is no way to know how far along it is. */
export function Progress({ label, value, hideLabel }: { label: string; value?: number; hideLabel?: boolean }) {
  const percent = value === undefined ? undefined : Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div className="u-progress">
      {!hideLabel && (
        <div className="u-progress__text" aria-hidden>
          <span>{label}</span>
          {percent !== undefined && <span>{percent}%</span>}
        </div>
      )}
      <div
        role="progressbar" aria-label={label} className="u-progress__track"
        {...(percent === undefined ? {} : { 'aria-valuenow': percent, 'aria-valuemin': 0, 'aria-valuemax': 100 })}
      >
        <div
          className={cx('u-progress__bar', percent === undefined && 'u-progress__bar--unknown')}
          style={percent === undefined ? undefined : { width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const KEY_NAMES: Record<string, string> = isMac
  ? { mod: '⌘', shift: '⇧', alt: '⌥', enter: '↩', esc: 'esc' }
  : { mod: 'Ctrl', shift: 'Shift', alt: 'Alt', enter: 'Enter', esc: 'Esc' };

/** A keyboard shortcut, written for this computer: `mod+k` is `⌘K` or `Ctrl K`. */
export function Kbd({ keys }: { keys: string }) {
  const parts = keys.split('+').map((k) => KEY_NAMES[k] ?? k.toUpperCase());
  return <kbd className="u-kbd">{parts.join(isMac ? '' : ' ')}</kbd>;
}

/** The small dot that marks a paper. The name beside it carries the meaning, not the colour. */
export function PaperDot({ colour }: { colour: string }) {
  return <span aria-hidden className="u-dot" style={{ '--dot': `var(--paper-${colour})` } as CSSProperties} />;
}
