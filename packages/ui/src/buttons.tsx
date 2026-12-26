import type { ComponentProps } from 'react';
import { cx } from './cx';
import type { Icon } from './icons';
import { Tooltip } from './Tooltip';

export interface ButtonProps extends ComponentProps<'button'> {
  /** `primary` is the filled red one. Use it at most once per screen. */
  variant?: 'primary' | 'secondary' | 'plain' | 'quiet';
  size?: 'sm' | 'md' | 'lg';
  icon?: Icon;
  wide?: boolean;
}

/** Class names for a link that should look like a button. */
export const buttonClass = ({ variant = 'secondary', size = 'md', wide }: Pick<ButtonProps, 'variant' | 'size' | 'wide'> = {}) =>
  cx('u-button', `u-button--${variant}`, size !== 'md' && `u-button--${size}`, wide && 'u-button--wide');

export function Button({ variant, size, wide, icon: Icon, className, children, type = 'button', ...rest }: ButtonProps) {
  return (
    <button type={type} className={cx(buttonClass({ variant, size, wide }), className)} {...rest}>
      {Icon && <Icon />}
      {children}
    </button>
  );
}

export interface IconButtonProps extends Omit<ComponentProps<'button'>, 'children' | 'aria-label'> {
  icon: Icon;
  /** Read by screen readers and shown as the tooltip. */
  label: string;
  /** Shown in the tooltip, e.g. `mod+k`. */
  keys?: string;
}

export function IconButton({ icon: Icon, label, keys, className, type = 'button', ...rest }: IconButtonProps) {
  return (
    <Tooltip text={label} keys={keys} labelled>
      <button type={type} aria-label={label} className={cx('u-icon-button', className)} {...rest}>
        <Icon />
      </button>
    </Tooltip>
  );
}
