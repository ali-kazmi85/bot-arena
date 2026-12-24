import type { SoundName } from './cues.ts';
import type { Part, Recipe } from './synth.ts';

const ROUND = [1, 0.25, 0.08];
const BELL = [1, 0.1, 0.22, 0, 0.06];
const HOLLOW = [1, 0, 0.35, 0, 0.12];

const note = (at: number, length: number, pitch: number, overtones: readonly number[]): Part => ({
  at,
  length,
  pitch: [pitch, pitch],
  overtones,
  loudness: 1,
});

/**
 * How each sound is made. The four within a turn are short, so that at 4x, where a turn takes 0.2
 * seconds, they don't run into the next ones. Each has a length of its own, which tests know it by.
 */
export const RECIPES: Record<SoundName, Recipe> = {
  /** A falling chirp, like a beam. */
  shot: {
    level: 0.75,
    parts: [{ at: 0, length: 0.15, pitch: [1500, 320], overtones: ROUND, loudness: 1 }],
  },
  /** A low thump with a crunch on top. */
  hit: {
    level: 1,
    parts: [
      { at: 0, length: 0.19, pitch: [330, 110], overtones: [1, 0.7, 0.4], loudness: 1 },
      { at: 0, length: 0.09, pitch: [2400, 500], loudness: 0.8 },
    ],
  },
  /** Two quick notes upwards, as the gem rises. */
  pickup: {
    level: 0.8,
    parts: [note(0, 0.1, 659, BELL), note(0.07, 0.18, 988, BELL)],
  },
  /** Two dull knocks on the same note. */
  'move-failed': {
    level: 1,
    parts: [note(0, 0.08, 196, HOLLOW), note(0.09, 0.08, 196, HOLLOW)],
  },
  /** Four notes upwards, of which the last one rings. */
  win: {
    level: 0.9,
    parts: [
      note(0, 0.2, 523, BELL),
      note(0.1, 0.2, 659, BELL),
      note(0.2, 0.2, 784, BELL),
      note(0.3, 0.6, 1047, BELL),
    ],
  },
  /** Two slow notes downwards, for a draw as well as a loss. */
  end: {
    level: 1,
    parts: [note(0, 0.35, 392, ROUND), note(0.22, 0.55, 294, ROUND)],
  },
};
