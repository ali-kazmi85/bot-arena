import type { ReactNode } from 'react';
import styles from './Switch.module.css';

interface Props<T> {
  /** What is chosen here, for screen readers. */
  label: string;
  options: readonly { value: T; content: ReactNode }[];
  value: T;
  onChoose: (value: T) => void;
}

/**
 * The design's “3D arena / 2D grid”. Buttons rather than radio buttons, which would take the arrow
 * keys away from the replay.
 */
export function Switch<T extends string>({ label, options, value: chosen, onChoose }: Props<T>) {
  return (
    <div className={styles.switch} role="group" aria-label={label}>
      {options.map(({ value, content }) => (
        <button
          key={value}
          type="button"
          aria-pressed={value === chosen}
          onClick={() => {
            onChoose(value);
          }}
        >
          {content}
        </button>
      ))}
    </div>
  );
}
