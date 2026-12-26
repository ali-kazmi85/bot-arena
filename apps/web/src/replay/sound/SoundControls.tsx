import { useSyncExternalStore, type ReactNode } from 'react';
import type { SoundModel, SoundProblem } from './soundModel.ts';
import styles from './SoundControls.module.css';

const SPEAKER = 'M1.5 5.5H4.5L8 2.5v11L4.5 10.5H1.5z';
const WAVES = 'M10.5 5.5q2 2.5 0 5M12.5 3.5q3.5 4.5 0 9';
const CROSS = 'M10.5 5.5l4 5M14.5 5.5l-4 5';

const useIsOn = (sound: SoundModel) => useSyncExternalStore(sound.subscribe, () => sound.isOn);
const useVolume = (sound: SoundModel) => useSyncExternalStore(sound.subscribe, () => sound.volume);

/**
 * Turns sound on and off. The volume is there only while it's on, because it would do nothing. It's
 * on the left, so that the button stays under the pointer.
 */
export function SoundControls({ sound }: { sound: SoundModel }) {
  const isOn = useIsOn(sound);
  const volume = useVolume(sound);
  return (
    <div className={styles.sound}>
      <button
        type="button"
        role="switch"
        aria-label="Sound"
        aria-checked={isOn}
        onClick={() => {
          sound.toggle();
        }}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path className={styles.speaker} d={SPEAKER} />
          <path d={isOn && volume > 0 ? WAVES : CROSS} />
        </svg>
        Sound {isOn ? 'on' : 'off'}
      </button>
      {isOn && (
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={volume}
          aria-label="Volume"
          aria-valuetext={volume === 0 ? '0%, silent' : `${volume}%`}
          data-replay-volume
          onChange={(event) => {
            sound.setVolume(event.currentTarget.valueAsNumber);
          }}
        />
      )}
    </div>
  );
}

const PROBLEMS: Record<SoundProblem, string> = {
  blocked: 'The browser is holding back the sound. Press the sound button to hear it.',
  unavailable: 'This browser can’t play sound. The replay goes on without it.',
  'not-loaded': 'The sounds couldn’t be loaded. Check your connection and try again.',
};

interface NoteProps {
  sound: SoundModel;
  /** Something that is only true for a moment, so it comes before what is about the sound. */
  now: string | null;
  /** All that `now` can be. */
  others: readonly (string | null)[];
  children: ReactNode;
}

const SILENT = 'Sound is on, but its volume is 0.';

/**
 * Why nothing can be heard. It takes the place of the line above the timeline, which has room for
 * the longest text at any time, so that nothing moves.
 */
export function SoundNote({ sound, now, others, children }: NoteProps) {
  const problem = useSyncExternalStore(sound.subscribe, () => sound.problem);
  const isSilent = useVolume(sound) === 0;
  const isOn = useIsOn(sound);
  const texts = [...others, ...Object.values(PROBLEMS), SILENT].map((text) => text ?? '');
  const longest = texts.reduce((one, other) => (other.length > one.length ? other : one));
  return (
    <div className={styles.line} data-room={longest}>
      {now !== null && <p>{now}</p>}
      {problem && <p role="alert">{PROBLEMS[problem]}</p>}
      {isOn && isSilent && <p>{SILENT}</p>}
      {children}
    </div>
  );
}
