import type { SoundName } from '../src/replay/sound/cues.ts';
import { RECIPES } from '../src/replay/sound/recipes.ts';
import type { Part, Recipe } from '../src/replay/sound/synth.ts';

export interface Version {
  words: string;
  recipe: Recipe;
}

const tone = (
  at: number,
  length: number,
  from: number,
  to = from,
  overtones: readonly number[] = [1],
): Part => ({ at, length, pitch: [from, to], overtones, loudness: 1 });
const noise = (at: number, length: number, from: number, to: number, loudness = 1): Part => ({
  at,
  length,
  pitch: [from, to],
  loudness,
});

/** For each sound, first the version that the game has, and then the others. */
export const VERSIONS: Record<SoundName, readonly Version[]> = {
  shot: [
    { words: 'A falling chirp', recipe: RECIPES.shot },
    {
      words: 'A short, bright zap',
      recipe: {
        level: 0.55,
        parts: [tone(0, 0.11, 2200, 700, [1, 0.4, 0.2]), noise(0, 0.03, 6000, 3000, 0.5)],
      },
    },
    {
      words: 'A round, deep pulse',
      recipe: { level: 0.85, parts: [tone(0, 0.17, 620, 180, [1, 0.5, 0.2, 0.1])] },
    },
  ],
  hit: [
    { words: 'A thump with a crunch', recipe: RECIPES.hit },
    {
      words: 'A soft, low thump',
      recipe: { level: 1, parts: [tone(0, 0.2, 200, 90, [1, 0.4, 0.15])] },
    },
    {
      words: 'A burst of static',
      recipe: {
        level: 0.8,
        parts: [noise(0, 0.16, 3500, 300), tone(0, 0.12, 330, 110, [0.4, 0.2])],
      },
    },
  ],
  pickup: [
    { words: 'Two notes up', recipe: RECIPES.pickup },
    {
      words: 'A gliding rise',
      recipe: { level: 0.6, parts: [tone(0, 0.24, 520, 1240, [1, 0.15])] },
    },
    {
      words: 'Three quick sparkles',
      recipe: {
        level: 0.5,
        parts: [tone(0, 0.1, 1047), tone(0.05, 0.1, 1319), tone(0.1, 0.16, 1568)],
      },
    },
  ],
  'move-failed': [
    { words: 'Two dull knocks', recipe: RECIPES['move-failed'] },
    {
      words: 'One low buzz',
      recipe: { level: 0.75, parts: [tone(0, 0.16, 130, 115, [1, 0.6, 0.5, 0.4, 0.3])] },
    },
    {
      words: 'A muffled bump',
      recipe: {
        level: 1,
        parts: [tone(0, 0.13, 210, 120, [1, 0.3]), noise(0, 0.05, 700, 200, 1.2)],
      },
    },
  ],
  win: [
    { words: 'Four notes up', recipe: RECIPES.win },
    {
      words: 'A short fanfare',
      recipe: {
        level: 0.75,
        parts: [
          tone(0, 0.12, 784, 784, [1, 0.3, 0.15]),
          tone(0.13, 0.12, 784, 784, [1, 0.3, 0.15]),
          tone(0.26, 0.6, 1047, 1047, [1, 0.3, 0.15]),
        ],
      },
    },
    {
      words: 'A warm chord',
      recipe: {
        level: 0.8,
        parts: [
          tone(0, 0.8, 523, 523, [1, 0.2]),
          tone(0.04, 0.8, 659, 659, [1, 0.2]),
          tone(0.08, 0.8, 784, 784, [1, 0.2]),
        ],
      },
    },
  ],
  end: [
    { words: 'Two notes down', recipe: RECIPES.end },
    {
      words: 'A slow fall',
      recipe: { level: 0.8, parts: [tone(0, 0.7, 440, 220, [1, 0.25, 0.08])] },
    },
    {
      words: 'One low, plain bell',
      recipe: { level: 0.85, parts: [tone(0, 0.8, 262, 262, [1, 0.15, 0.25, 0, 0.08])] },
    },
  ],
};
