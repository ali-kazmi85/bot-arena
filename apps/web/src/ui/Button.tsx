import type { ComponentProps } from 'react';
import styles from './ButtonLink.module.css';

interface Props extends ComponentProps<'button'> {
  /** `solid` is for the one that is used most, where there is no main button. */
  variant: 'secondary' | 'outline' | 'solid';
}

/** A button that does something on this screen. `ButtonLink` leads to another one. */
export function Button({ variant, type = 'button', ...props }: Props) {
  return <button className={styles[variant]} type={type} {...props} />;
}
