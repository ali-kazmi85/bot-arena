// The check of a script against a match, on many matches that the real engine played.
import { arena1, programSchema, type BotId, type Program } from '@bot-arena/contracts';
import { builtInPrograms } from '@bot-arena/script';
import type { BuiltInBotId } from '@bot-arena/script/bots';
import { expect, it } from 'vitest';
import { playMatch } from '../../../../packages/engine/src/index.ts';
import { generatedMatches } from '../../../../packages/engine/test/generated.ts';
import {
  layOut,
  randomFrom,
  randomProgram,
  times,
  wordsOf,
} from '../../../../packages/script/test/helpers.ts';
import { openReplay } from './openReplay.ts';
import { oneEditAway } from './testEdits.ts';

const names = { A: 'One', B: 'Two' };
const seedOf = (index: number) => (index * 7919).toString(16).padStart(6, '0');

it('never refuses the player’s own script, as blocks or as text', () => {
  const random = randomFrom(22);
  const wild = times(120, () => randomProgram(random, 4)).filter((program) => {
    return programSchema.safeParse(program).success;
  });
  const inputs = [
    ...generatedMatches.slice(0, 70),
    ...wild.map((A, index) => {
      return { map: arena1, seed: seedOf(index), scripts: { A, B: wild.at(-1 - index) ?? A } };
    }),
  ];
  const seen = { 'ran out of instructions': 0, ended: 0, 'has a counted loop': 0 };
  const refused: string[] = [];
  for (const input of inputs) {
    const { log, traces } = playMatch(input);
    for (const you of ['A', 'B'] satisfies BotId[]) {
      const program = input.scripts[you];
      const text = layOut(wordsOf(program.body), random);
      const { turns } = traces[you];
      if (turns.some(({ steps }) => steps.length === 100)) seen['ran out of instructions'] += 1;
      if (turns.some(({ steps }) => steps.length === 0)) seen.ended += 1;
      if (/"count":\d/.test(JSON.stringify(program))) seen['has a counted loop'] += 1;
      for (const content of [
        { type: 'blocks', program },
        { type: 'text', text },
      ]) {
        const script = { id: 'x', content };
        const { replay, problem } = openReplay(log, { cast: { names, you }, traces, script });
        if (problem !== null || !replay?.scripts[you]) refused.push(text);
      }
    }
  }
  expect(refused).toEqual([]);
  // Or this would prove less than it says.
  for (const count of Object.values(seen)) expect(count).toBeGreaterThan(20);
});

it.each<[BuiltInBotId, BuiltInBotId]>([
  ['charger', 'hunter'],
  ['sentry', 'hunter'],
  ['hunter', 'sentry'],
])('refuses each script one edit away from %s, unless its trace is the same', (id, other) => {
  let different = 0;
  const play = (B: Program, seed: string) =>
    playMatch({ map: arena1, seed, scripts: { A: builtInPrograms[other], B } });
  const shown: string[] = [];
  for (const [index, rival] of oneEditAway(builtInPrograms[id]).entries()) {
    const { log, traces } = play(rival, seedOf(index));
    const real = play(builtInPrograms[id], seedOf(index)).traces.B;
    if (JSON.stringify(traces.B) === JSON.stringify(real)) continue;
    different += 1;
    const { replay, problem } = openReplay(log, { cast: { names, builtIn: { B: id } }, traces });
    if (problem !== null || replay?.traces.B || replay?.scripts.B) {
      shown.push(wordsOf(rival.body).join(' '));
    }
  }
  expect(shown).toEqual([]);
  expect(different).toBeGreaterThan(80);
});
