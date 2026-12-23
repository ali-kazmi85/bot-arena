import { useId, useMemo, useState, useSyncExternalStore } from 'react';
import { Button } from '../ui/Button.tsx';
import { GridViewer } from './GridViewer.tsx';
import { keyMoments } from './moments.ts';
import { SPEEDS } from './playback.ts';
import styles from './ReplayPlayer.module.css';
import { useShortcuts } from './shortcuts.ts';
import { Timeline } from './Timeline.tsx';
import type { ViewerProps } from './viewer.ts';

const ICONS = {
  back: 'M1.5 2v12M14 2L5 8l9 6z',
  play: 'M3 1.5L14.5 8L3 14.5z',
  pause: 'M3 2h3.5v12H3zM9.5 2H13v12H9.5z',
  forward: 'M14.5 2v12M2 2l9 6l-9 6z',
};

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg className={styles.icon} viewBox="0 0 16 16" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

/** The 2D grid and the controls. */
export function ReplayPlayer({ replay, playback, cast }: Omit<ViewerProps, 'showSensors'>) {
  const turn = useSyncExternalStore(playback.subscribe, () => playback.turn);
  const isPlaying = useSyncExternalStore(playback.subscribe, () => playback.isPlaying);
  const speed = useSyncExternalStore(playback.subscribe, () => playback.speed);
  const [showSensors, setShowSensors] = useState(true);
  const moments = useMemo(() => keyMoments(replay.log, cast), [replay, cast]);
  const speedId = useId();
  useShortcuts(playback);
  const { lastTurn } = playback;

  return (
    <section
      className={styles.player}
      aria-label="Replay"
      onClick={({ detail }) => {
        // After a click with the mouse, Space plays or pauses instead of pressing that button again.
        const { activeElement } = document;
        if (detail > 0 && activeElement?.matches('button, [type=checkbox]')) {
          (activeElement as HTMLElement).blur();
        }
      }}
    >
      {Object.keys(replay.traces).length > 0 && (
        <label className={styles.sensors}>
          <input
            type="checkbox"
            checked={showSensors}
            onChange={(event) => {
              setShowSensors(event.currentTarget.checked);
            }}
          />
          Show sensors
        </label>
      )}
      <GridViewer {...{ replay, playback, cast, showSensors }} />
      <div className={styles.controls}>
        <Timeline {...{ playback, turn, moments }} />
        <div className={styles.row}>
          {/* A disabled button would lose the focus, and with it the keyboard. */}
          <Button
            variant="secondary"
            aria-disabled={turn === 0}
            onClick={() => {
              playback.goTo(turn - 1);
            }}
          >
            <Icon name="back" />
            Step back
          </Button>
          <Button
            variant="solid"
            onClick={() => {
              playback.toggle();
            }}
          >
            <span className={styles.toggle}>
              <Icon name={isPlaying ? 'pause' : 'play'} />
              {isPlaying ? 'Pause' : 'Play'}
            </span>
          </Button>
          <Button
            variant="secondary"
            aria-disabled={turn === lastTurn}
            onClick={() => {
              playback.goTo(turn + 1);
            }}
          >
            Step forward
            <Icon name="forward" />
          </Button>
          <div className={styles.speed}>
            <label htmlFor={speedId}>Speed</label>
            <select
              id={speedId}
              data-replay-speed
              value={speed}
              onChange={({ currentTarget: { value } }) => {
                const chosen = SPEEDS.find((option) => String(option) === value);
                if (chosen) playback.setSpeed(chosen);
              }}
            >
              {SPEEDS.map((option) => (
                <option key={option} value={option}>
                  {option}x
                </option>
              ))}
            </select>
          </div>
          <p className={styles.turn} aria-live={isPlaying ? 'off' : 'polite'} aria-atomic="true">
            <strong>{turn === 0 ? 'Start' : `Turn ${turn}`}</strong>{' '}
            {turn === 0 ? `of ${lastTurn} ${lastTurn === 1 ? 'turn' : 'turns'}` : `of ${lastTurn}`}
          </p>
        </div>
        <p className={styles.keys}>
          Keyboard: Space plays or pauses, left and right arrows step, Home and End jump to the
          start or finish.
        </p>
      </div>
    </section>
  );
}
