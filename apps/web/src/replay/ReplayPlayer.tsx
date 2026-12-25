import {
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import { Button } from '../ui/Button.tsx';
import { resultHeading } from './account.ts';
import { CameraModel, type CameraName } from './cameraModel.ts';
import { Health } from './Health.tsx';
import { keyMoments } from './moments.ts';
import { openingTurn, type Pace } from './pace.ts';
import { SPEEDS } from './playback.ts';
import styles from './ReplayPlayer.module.css';
import { useShortcuts } from './shortcuts.ts';
import { SoundControls, SoundNote } from './sound/SoundControls.tsx';
import { useSound } from './sound/useSound.ts';
import { steadySetting } from './steadySetting.ts';
import { momentsUntil, versusHeading } from './suspense.ts';
import { Timeline } from './Timeline.tsx';
import { TurnAccount } from './TurnAccount.tsx';
import { TurnScript, type EditPlace } from './TurnScript.tsx';
import type { ViewerProps } from './viewer.ts';
import { Viewers } from './Viewers.tsx';
import { ViewerSwitch } from './ViewerSwitch.tsx';
import { useTurn } from './useTurn.ts';
import { useViewerChoice } from './useViewerChoice.ts';
import { Words } from './Words.tsx';

export const MATCH_KINDS = { practice: 'Practice match', ranked: 'Ranked match' };

interface Props extends Omit<ViewerProps, 'showSensors'> {
  kind: keyof typeof MATCH_KINDS;
  /** What is below the player's own script, in place of the link to one in this browser. */
  editLink?: ((place: EditPlace) => ReactNode) | undefined;
  /** Where to go after it. */
  next?: ReactNode;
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

/** Why the replay is faster than the player asked for. */
const NOTES: Record<Pace, string | null> = {
  chosen: null,
  quiet: 'Nothing much happens for a while, so this part plays faster.',
  ending: 'No more hits or energy before the end, so the rest plays quickly.',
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
export function ReplayPlayer({ replay, playback, cast, kind, editLink, next }: Props) {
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
  const isHidden = useSyncExternalStore(playback.subscribe, () => playback.isHidden);
  const [wasHidden] = useState(isHidden);
  const seen = useSyncExternalStore(playback.subscribe, () => playback.seen);
  const isSteady = useSyncExternalStore(playback.subscribe, () => playback.isSteady);
  const pace = useSyncExternalStore(playback.subscribe, () => playback.pace);
  const now = useTurn(replay, playback);
  const heading = useRef<HTMLHeadingElement>(null);
  const note = NOTES[pace];

  const onHeaderButton = ({ detail }: MouseEvent) => {
    // By the second click of a double click, the button is the other one.
    if (detail > 1) return;
    if (isHidden) {
      flushSync(() => {
        playback.reveal();
      });
      // So that a screen reader says the result.
      heading.current?.focus();
    } else {
      playback.goTo(0);
      playback.play();
    }
  };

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
            <h1 ref={heading} tabIndex={-1}>
              <Words
                sentence={isHidden ? versusHeading(cast) : resultHeading(replay.log, cast)}
                cast={cast}
              />
            </h1>
            <div className={styles.about}>
              <p>
                {MATCH_KINDS[kind]}, seed <code>{replay.log.seed}</code>
              </p>
              {/* One button, so that the focus stays on it when the match ends. */}
              {(wasHidden || openingTurn(replay.log) > 0) && (
                <button type="button" onClick={onHeaderButton}>
                  {isHidden ? 'Show result' : 'Watch from the beginning'}
                </button>
              )}
              {/* Its room is kept, so that the arena doesn't jump when the match ends. */}
              {next && <span className={isHidden ? styles.later : undefined}>{next}</span>}
            </div>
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
            <Timeline
              {...{ playback, turn, isHidden }}
              moments={isHidden ? momentsUntil(moments, seen) : moments}
            >
              <label className={styles.steady}>
                <input
                  type="checkbox"
                  checked={isSteady}
                  onChange={({ currentTarget: { checked } }) => {
                    steadySetting.save(checked);
                    playback.setSteady(checked);
                  }}
                />
                Steady speed
              </label>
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
                // While the length is hidden, this mustn't tell that the last turn has begun.
                aria-disabled={!isHidden && turn === lastTurn}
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
                {isHidden
                  ? null
                  : turn === 0
                    ? `of ${lastTurn} ${lastTurn === 1 ? 'turn' : 'turns'}`
                    : `of ${lastTurn}`}
              </p>
            </div>
            <SoundNote sound={sound} now={note}>
              <p className={styles.keys}>Keyboard: {KEYS[cameraName]}</p>
            </SoundNote>
          </div>
        </div>
      </div>
      <div className={styles.side}>
        <div className={styles.health}>
          <Health {...{ cast, now }} />
        </div>
        <div className={styles.turnPanel}>
          <TurnAccount
            {...{ log: replay.log, turn, isPlaying, cast, isHidden }}
            phase={now}
            note={pace === 'ending' ? note : null}
          />
          <TurnScript
            {...{ replay, turn, cast, editLink }}
            isUndecided={isHidden && !now.hasActed}
          />
        </div>
      </div>
    </section>
  );
}
