import type { ButtonHTMLAttributes } from 'react';
import styles from './ButtonLink.module.css';

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant: 'secondary' | 'outline';
}

/** A button that does something on this screen. `ButtonLink` leads to another one. */
export function Button({ variant, type = 'button', ...props }: Props) {
  return <button className={styles[variant]} type={type} {...props} />;
}
