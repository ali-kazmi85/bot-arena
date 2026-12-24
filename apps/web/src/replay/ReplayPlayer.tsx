import { useId, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Button } from '../ui/Button.tsx';
import { resultHeading } from './account.ts';
import { CameraModel, type CameraName } from './cameraModel.ts';
import { Health } from './Health.tsx';
import { keyMoments } from './moments.ts';
import { SPEEDS } from './playback.ts';
import styles from './ReplayPlayer.module.css';
import { useShortcuts } from './shortcuts.ts';
import { SoundControls, SoundNote } from './sound/SoundControls.tsx';
import { useSound } from './sound/useSound.ts';
import { Timeline } from './Timeline.tsx';
import { TurnAccount } from './TurnAccount.tsx';
import { TurnScript, type EditPlace } from './TurnScript.tsx';
import type { ViewerProps } from './viewer.ts';
import { Viewers } from './Viewers.tsx';
import { ViewerSwitch } from './ViewerSwitch.tsx';
import { useViewerChoice } from './useViewerChoice.ts';
import { Words } from './Words.tsx';

export const MATCH_KINDS = { practice: 'Practice match', ranked: 'Ranked match' };

interface Props extends Omit<ViewerProps, 'showSensors'> {
  kind: keyof typeof MATCH_KINDS;
  /** What is below the player's own script, in place of the link to one in this browser. */
  editLink?: ((place: EditPlace) => ReactNode) | undefined;
}

/** What the keyboard does. Each fits in one line at 1280 pixels, so that the arena keeps its size. */
const KEYS: Record<CameraName, string> = {
  overhead:
    'Space plays or pauses, left and right arrows step, Home and End jump to the start or finish.',
  orbit:
    'Space plays or pauses, arrows step, Home and End jump, Shift+arrows orbit, Escape ends orbit.',
  follow:
    'Space plays or pauses, left and right arrows step, Home and End jump, Escape goes overhead.',
};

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

/** The result, the arena and the controls, with an account of each turn beside them. */
export function ReplayPlayer({ replay, playback, cast, kind, editLink }: Props) {
  const turn = useSyncExternalStore(playback.subscribe, () => playback.turn);
  const isPlaying = useSyncExternalStore(playback.subscribe, () => playback.isPlaying);
  const speed = useSyncExternalStore(playback.subscribe, () => playback.speed);
  const [showSensors, setShowSensors] = useState(true);
  const moments = useMemo(() => keyMoments(replay.log, cast), [replay, cast]);
  const speedId = useId();
  const choice = useViewerChoice();
  const [camera] = useState(() => new CameraModel());
  const cameraName = useSyncExternalStore(camera.subscribe, () => camera.name);
  const sound = useSound(replay.log, cast.you, playback);
  useShortcuts(playback, camera);
  const { lastTurn } = playback;

  return (
    <section
      className={styles.player}
      aria-label="Replay"
      onClick={({ detail }) => {
        // After a click with the mouse, Space plays or pauses instead of pressing that button again.
        const { activeElement } = document;
        if (detail > 0 && activeElement?.matches('button, [type=checkbox], [data-replay-volume]')) {
          (activeElement as HTMLElement).blur();
        }
      }}
    >
      <div className={styles.main}>
        <div className={styles.header}>
          <div>
            <h1>
              <Words sentence={resultHeading(replay.log, cast)} cast={cast} />
            </h1>
            <p>
              {MATCH_KINDS[kind]}, seed <code>{replay.log.seed}</code>
            </p>
          </div>
          <div className={styles.view}>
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
            <ViewerSwitch choice={choice} />
          </div>
        </div>
        <div className={styles.play}>
          <Viewers {...{ choice, camera, replay, playback, cast, showSensors }} />
          <div className={styles.controls}>
            <Timeline {...{ playback, turn, moments }}>
              <SoundControls sound={sound} />
            </Timeline>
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
              <div className={styles.speed} data-replay-speed>
                <label htmlFor={speedId}>Speed</label>
                <select
                  id={speedId}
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
              <p className={styles.turn}>
                <strong>{turn === 0 ? 'Start' : `Turn ${turn}`}</strong>{' '}
                {turn === 0
                  ? `of ${lastTurn} ${lastTurn === 1 ? 'turn' : 'turns'}`
                  : `of ${lastTurn}`}
              </p>
            </div>
            <SoundNote sound={sound}>
              <p className={styles.keys}>Keyboard: {KEYS[cameraName]}</p>
            </SoundNote>
          </div>
        </div>
      </div>
      <div className={styles.side}>
        <div className={styles.health}>
          <Health {...{ replay, playback, cast }} />
        </div>
        <div className={styles.turnPanel}>
          <TurnAccount {...{ log: replay.log, turn, isPlaying, cast }} />
          <TurnScript {...{ replay, turn, cast, editLink }} />
        </div>
      </div>
    </section>
  );
}
