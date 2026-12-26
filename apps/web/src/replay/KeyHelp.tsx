import { useEffect, useId, useRef, useState } from 'react';
import type { CameraName } from './cameraModel.ts';
import styles from './KeyHelp.module.css';

const PLAYBACK = [
  ['Space', 'Play or pause'],
  ['← →', 'Step back or forward'],
  ['Home, End', 'Jump to the start or the finish'],
] as const;
const CAMERA: Record<CameraName, readonly (readonly [keys: string, what: string])[]> = {
  overhead: [],
  orbit: [
    ['Shift + arrows', 'Turn the camera'],
    ['Escape', 'Go back to the overhead camera'],
  ],
  follow: [['Escape', 'Go back to the overhead camera']],
};

/** In a small window, the top of the list may be out of view. */
const bringIntoView = (list: HTMLElement | null) => {
  list?.scrollIntoView({ block: 'nearest' });
};

/** A small button that shows what the keyboard does. The keys go on working while that is open. */
export function KeyHelp({ camera }: { camera: CameraName }) {
  const [isOpen, setIsOpen] = useState(false);
  const place = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // The replay's own use of this key comes after, and leaves it alone then.
      event.preventDefault();
      setIsOpen(false);
    };
    const onPointerDown = ({ target }: PointerEvent) => {
      if (!(target instanceof Node && place.current?.contains(target))) setIsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown, { capture: true });
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [isOpen]);

  return (
    <div className={styles.help} ref={place}>
      <button
        type="button"
        aria-label="Keyboard help"
        title="Keyboard help"
        aria-expanded={isOpen}
        aria-controls={isOpen ? id : undefined}
        onClick={() => {
          setIsOpen(!isOpen);
        }}
      >
        <svg viewBox="0 0 24 16" aria-hidden="true">
          <path d="M1 1h22v14H1zM5 5h1M9 5h1M14 5h1M18 5h1M5 8h1M9 8h1M14 8h1M18 8h1M8 11.5h8" />
        </svg>
      </button>
      {isOpen && (
        <dl ref={bringIntoView} id={id} className={styles.keys} aria-label="Keyboard">
          {[...PLAYBACK, ...CAMERA[camera]].map(([keys, what]) => (
            <div key={keys}>
              <dt>{keys}</dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
