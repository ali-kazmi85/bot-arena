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
  blocked: 'The browser is holding back the sound. Press “Sound off” to turn it on.',
  unavailable: 'This browser can’t play sound. The replay goes on without it.',
  'not-loaded': 'The sounds couldn’t be loaded. Check your connection and try again.',
};

/** Why nothing can be heard. It takes the place of the line below the controls, so nothing moves. */
export function SoundNote({ sound, children }: { sound: SoundModel; children: ReactNode }) {
  const problem = useSyncExternalStore(sound.subscribe, () => sound.problem);
  const isSilent = useVolume(sound) === 0;
  const isOn = useIsOn(sound);
  if (problem) {
    return (
      <p className={styles.note} role="alert">
        {PROBLEMS[problem]}
      </p>
    );
  }
  if (isOn && isSilent) return <p className={styles.note}>Sound is on, but its volume is 0.</p>;
  return children;
}
