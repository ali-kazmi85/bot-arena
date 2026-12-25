import { expect, it } from 'vitest';
import { expectSoft } from '../src/replay/sound/expectSoft.ts';
import { RECIPES } from '../src/replay/sound/recipes.ts';
import { VERSIONS } from './versions.ts';

const every = Object.entries(VERSIONS).flatMap(([name, versions]) =>
  versions.map(({ words, recipe }) => ({ name, words, recipe })),
);

it.each(every)('$name, “$words”, could be in the game as it is', ({ name, recipe }) => {
  expectSoft(name, recipe);
});

it('there are three versions of each sound, and the first is the game’s', () => {
  expect(Object.keys(VERSIONS).sort()).toEqual(Object.keys(RECIPES).sort());
  for (const [name, versions] of Object.entries(VERSIONS)) {
    expect(versions).toHaveLength(3);
    expect(versions[0]?.recipe).toBe(RECIPES[name as keyof typeof RECIPES]);
    expect(new Set(versions.map(({ words }) => words)).size).toBe(3);
  }
});
