import type { SoundName } from './cues.ts';
import { RECIPES } from './recipes.ts';
import { MAX_SOUNDS, render, SAMPLE_RATE } from './synth.ts';

/** How long a sound takes to stop, in seconds. Any faster, and it clicks. */
const FADE = 0.015;

/** Hearing isn't linear: this way, the middle of the slider sounds like half. */
const gainOf = (volume: number) => (volume / 100) ** 2;

export type Samples = Float32Array<ArrayBuffer>;
/** Made once, when this file loads and before anything plays. Sound files could take their place. */
const samples = Object.fromEntries(
  Object.entries(RECIPES).map(([name, recipe]) => [name, render(recipe)]),
) as Record<SoundName, Samples>;

interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  /** On the context's clock. */
  endsAt: number;
}

/** Plays sounds at once, up to `MAX_SOUNDS` together. */
export class Mixer {
  readonly #context: BaseAudioContext;
  readonly #volume: GainNode;
  #voices: Voice[] = [];

  constructor(context: BaseAudioContext, volume: number) {
    this.#context = context;
    this.#volume = context.createGain();
    this.#volume.gain.value = gainOf(volume);
    this.#volume.connect(context.destination);
  }

  setVolume(volume: number) {
    this.#volume.gain.setTargetAtTime(gainOf(volume), this.#context.currentTime, FADE);
  }

  play(name: SoundName) {
    this.playSamples(samples[name], name === 'win' || name === 'end');
  }

  /** If there are too many already, a new one is left out. The last place is kept for the end. */
  playSamples(sound: Samples, isEnd: boolean) {
    const context = this.#context;
    const { currentTime } = context;
    this.#voices = this.#voices.filter(({ endsAt }) => endsAt > currentTime);
    if (this.#voices.length >= (isEnd ? MAX_SOUNDS : MAX_SOUNDS - 1)) return;
    const buffer = context.createBuffer(1, sound.length, SAMPLE_RATE);
    buffer.copyToChannel(sound, 0);
    const gain = context.createGain();
    gain.connect(this.#volume);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(gain);
    source.start();
    this.#voices.push({ source, gain, endsAt: currentTime + buffer.duration });
  }

  stop() {
    const { currentTime } = this.#context;
    const end = currentTime + FADE;
    for (const voice of this.#voices) {
      // It has ended, or is about to.
      if (voice.endsAt <= end) continue;
      voice.gain.gain.setValueAtTime(1, currentTime);
      voice.gain.gain.linearRampToValueAtTime(0, end);
      voice.source.stop(end);
      voice.endsAt = end;
    }
  }
}
