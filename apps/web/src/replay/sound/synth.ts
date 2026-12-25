/** One tone, or a burst of noise, within a sound. Times are in seconds, and pitches in hertz. */
export interface Part {
  /** From the start of the sound. */
  at: number;
  length: number;
  /** The pitch glides from the first to the second. For noise, it's how bright it is. */
  pitch: readonly [from: number, to: number];
  /** How loud the pitch itself and each multiple of it are. Without it, the part is noise. */
  overtones?: readonly number[];
  /** Compared with the sound's other parts. */
  loudness: number;
}

export interface Recipe {
  /** How far its loudest moment goes, from 0 to 1. High tones seem louder, so they get less. */
  level: number;
  parts: readonly Part[];
}

/** Enough for pitches up to 11,000 Hz, which is above all of these, and half the work of the usual one. */
export const SAMPLE_RATE = 22_050;

/** The most sounds at once. */
export const MAX_SOUNDS = 4;
/** The loudest a sound can be, so that as many as there can be together are never cut off. */
export const LOUDEST = 1 / MAX_SOUNDS;

/** Soft edges, because a tone that starts or stops at once clicks. */
const RISE = 0.004;
const FALL = 0.03;
const smooth = (part: number) => (1 - Math.cos(Math.PI * Math.min(Math.max(part, 0), 1))) / 2;

/** Adds one part to the samples. The noise is the same every time. */
function add(samples: Float32Array, { at, length, pitch, overtones, loudness }: Part) {
  const [from, to] = pitch;
  const start = Math.round(at * SAMPLE_RATE);
  const count = Math.round(length * SAMPLE_RATE);
  let turns = 0;
  let noise = 0;
  let random = 1;
  for (let index = 0; index < count; index += 1) {
    const time = index / SAMPLE_RATE;
    const now = (from * (to / from) ** (index / count)) / SAMPLE_RATE;
    let value = 0;
    if (overtones) {
      turns += now;
      for (const [order, amount] of overtones.entries()) {
        if (amount > 0) value += amount * Math.sin(2 * Math.PI * (order + 1) * turns);
      }
    } else {
      random = (random * 48_271) % 2_147_483_647;
      noise += (1 - Math.exp(-2 * Math.PI * now)) * ((2 * random) / 2_147_483_647 - 1 - noise);
      value = noise;
    }
    const fade = Math.exp((-4 * index) / count);
    const edges = smooth(time / RISE) * smooth((length - time) / Math.min(FALL, length / 2));
    samples[start + index] = (samples[start + index] ?? 0) + loudness * value * fade * edges;
  }
}

/** The sound as samples from -`LOUDEST` to `LOUDEST`. It starts and ends in silence. */
export function render({ level, parts }: Recipe): Float32Array<ArrayBuffer> {
  const end = Math.max(...parts.map(({ at, length }) => at + length));
  // One more for rounding, and so that the last one is silent.
  const samples = new Float32Array(Math.ceil(end * SAMPLE_RATE) + 1);
  for (const part of parts) add(samples, part);
  const peak = samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);
  return samples.map((sample) => (sample / peak) * level * LOUDEST);
}
