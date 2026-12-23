import type { ComponentProps } from 'react';
import styles from './ButtonLink.module.css';

interface Props extends ComponentProps<'button'> {
  /**
   * Use `main` once per screen. `solid` is for the one that is used most, where there is no main
   * button.
   */
  variant: 'main' | 'secondary' | 'outline' | 'solid';
}

/** A button that does something on this screen. `ButtonLink` leads to another one. */
export function Button({ variant, type = 'button', ...props }: Props) {
  return <button className={styles[variant]} type={type} {...props} />;
}
