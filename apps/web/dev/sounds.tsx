// A page to compare versions of each sound. `pnpm dev` serves it at /dev/sounds.html, and no build
// has it, because nothing in the game leads here.
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { SoundName } from '../src/replay/sound/cues.ts';
import { Mixer } from '../src/replay/sound/mixer.ts';
import { DEFAULT_VOLUME } from '../src/replay/sound/settings.ts';
import { render, SAMPLE_RATE, type Recipe } from '../src/replay/sound/synth.ts';
import '../src/styles/global.css';
import { Button } from '../src/ui/Button.tsx';
import styles from './sounds.module.css';
import { VERSIONS } from './versions.ts';

const TITLES: Record<SoundName, string> = {
  shot: 'Shot',
  hit: 'Hit',
  pickup: 'Pickup',
  'move-failed': 'Failed move',
  win: 'Win',
  end: 'Draw or loss',
};
const names = Object.keys(TITLES) as SoundName[];

let audio: { context: AudioContext; mixer: Mixer } | null = null;

/** The browser allows sound only after a click, so nothing is made before the first one. */
function hear(recipe: Recipe, volume: number) {
  if (!audio) {
    const context = new AudioContext();
    audio = { context, mixer: new Mixer(context, volume) };
  }
  void audio.context.resume();
  audio.mixer.stop();
  audio.mixer.playSamples(render(recipe), true);
}

function Sounds() {
  const [volume, setVolume] = useState(DEFAULT_VOLUME);
  return (
    <main className={styles.page}>
      <h1>Compare the sounds</h1>
      <p>
        Version A of each is the one in the game. This page is only for development. The recipes are
        in <code>apps/web/dev/versions.ts</code>, and the game’s own in{' '}
        <code>apps/web/src/replay/sound/recipes.ts</code>.
      </p>
      <label className={styles.volume}>
        Volume {volume}%
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={volume}
          onChange={({ currentTarget }) => {
            setVolume(currentTarget.valueAsNumber);
            audio?.mixer.setVolume(currentTarget.valueAsNumber);
          }}
        />
      </label>
      {names.map((name) => (
        <section key={name} className={styles.sound} aria-label={TITLES[name]}>
          <h2>{TITLES[name]}</h2>
          <ul>
            {VERSIONS[name].map(({ words, recipe }, index) => (
              <li key={words}>
                <Button
                  variant="secondary"
                  onClick={() => {
                    hear(recipe, volume);
                  }}
                >
                  {'ABC'[index]}: {words}
                </Button>
                <span>
                  {(render(recipe).length / SAMPLE_RATE).toFixed(2)} s
                  {index === 0 && ', in the game'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('sounds.html has no #root element');
createRoot(root).render(
  <StrictMode>
    <Sounds />
  </StrictMode>,
);
