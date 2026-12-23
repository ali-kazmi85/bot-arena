import type { ViewerChoice } from './useViewerChoice.ts';
import styles from './ViewerSwitch.module.css';

/**
 * The design's “3D arena / 2D grid”. Two buttons rather than radio buttons, which would take the
 * arrow keys away from the replay.
 */
export function ViewerSwitch({ choice: { is3D, choose } }: { choice: ViewerChoice }) {
  return (
    <div className={styles.switch} role="group" aria-label="View">
      {[true, false].map((option) => (
        <button
          key={String(option)}
          type="button"
          aria-pressed={is3D === option}
          onClick={() => {
            choose(option);
          }}
        >
          {option ? '3D arena' : '2D grid'}
        </button>
      ))}
    </div>
  );
}
