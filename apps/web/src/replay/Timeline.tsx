import { useCallback, useState, type ReactNode } from 'react';
import type { Mark, Moment } from './moments.ts';
import { placeInRow } from './moments.ts';
import type { Playback } from './playback.ts';
import styles from './Timeline.module.css';

/** The width of the timeline's thumb, as in the style sheet. Its middle is on a turn's place in the row. */
const THUMB = 18;
const MARK = 20;

const SHAPES: Record<Mark, string> = {
  triangle: 'M8 1.5L15 14.5H1z',
  block: 'M1.5 1.5h13v13h-13z',
  gem: 'M8 .5L15.5 8L8 15.5L.5 8z',
  cross: 'M2 2L14 14M14 2L2 14',
  flag: 'M3 15.5V1.5H13L10 5L13 8.5H3',
};

/** The width of the element that gets the ref, kept up to date. */
function useWidth() {
  const [width, setWidth] = useState(0);
  const ref = useCallback((element: Element | null) => {
    if (!element) return;
    const observer = new ResizeObserver(() => {
      setWidth(element.clientWidth);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  return [ref, width] as const;
}

interface Props {
  playback: Playback;
  turn: number;
  moments: readonly Moment[];
  /** What is above the timeline, on its right. */
  children: ReactNode;
}

export function Timeline({ playback, turn, moments, children }: Props) {
  const { lastTurn } = playback;
  const [row, room] = useWidth();
  const boxes = moments.map(({ turn: at, marks }) => ({
    center: THUMB / 2 + (at / lastTurn) * (room - THUMB),
    width: marks.length * MARK + 4,
  }));
  const places = placeInRow(boxes, room);

  return (
    <>
      <div className={styles.top}>
        <p className={styles.caption}>Key moments: select a marker to jump to it</p>
        {children}
      </div>
      <ul className={styles.moments} ref={row} aria-label="Key moments">
        {room > 0 &&
          moments.map(({ turn: at, marks, words }, index) => (
            <li key={at} style={places[index]}>
              <button
                type="button"
                aria-label={`Turn ${at}: ${words}`}
                title={`Turn ${at}: ${words}`}
                aria-current={at === turn || undefined}
                onClick={() => {
                  playback.goTo(at);
                }}
              >
                {marks.map(({ mark, tone }, order) => (
                  <svg key={order} className={styles[tone]} viewBox="0 0 16 16" aria-hidden="true">
                    <path className={mark === 'cross' ? styles.line : undefined} d={SHAPES[mark]} />
                  </svg>
                ))}
              </button>
            </li>
          ))}
      </ul>
      <div className={styles.timeline}>
        <div className={styles.track}>
          {/* Up to the middle of the thumb. */}
          <div
            className={styles.played}
            style={{ width: `calc(${THUMB / 2}px + ${turn / lastTurn} * (100% - ${THUMB}px))` }}
          />
        </div>
        <input
          type="range"
          min={0}
          max={lastTurn}
          value={turn}
          aria-label="Turn"
          aria-valuetext={turn === 0 ? 'Start' : `Turn ${turn} of ${lastTurn}`}
          // The thumb mustn't move away while it's held.
          onPointerDown={() => {
            playback.pause();
          }}
          onChange={(event) => {
            playback.goTo(event.currentTarget.valueAsNumber);
          }}
        />
      </div>
    </>
  );
}
