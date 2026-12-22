import { arena1 } from '@bot-arena/contracts';
import type { Statement } from '@bot-arena/contracts';
import type { MatchInput } from '../src/index.ts';
import { loop, move, program, randomFrom, shoot, times, turn, when } from './helpers.ts';

type Random = (limit: number) => number;

const pick = <T>(random: Random, items: readonly T[]) => items[random(items.length)] as T;

const tests = [
  ...(['scan enemy', 'scan wall', 'scan energy', 'scan empty'] as const),
  ...(['radar ahead', 'radar behind', 'radar left', 'radar right'] as const),
];

const side = (random: Random) => turn(pick(random, ['left', 'right']));

/** Any statements at all, up to `depth` levels. */
function anything(random: Random, depth: number): Statement[] {
  return times(random(5), () => {
    const kind = random(depth > 0 ? 9 : 6);
    if (kind < 3) return move();
    if (kind === 3) return shoot();
    if (kind < 6) return side(random);
    if (kind === 6) {
      return loop(random(3) ? 1 + random(9) : null, anything(random, depth - 1));
    }
    const branches = times(
      1 + random(3),
      () =>
        [pick(random, tests), anything(random, depth - 1)] as [(typeof tests)[number], Statement[]],
    );
    return when(branches, random(2) ? anything(random, depth - 1) : null);
  });
}

/** Shoots an enemy it scans and otherwise looks for one, in one of many ways. */
function fighter(random: Random): Statement[] {
  const branches: Parameters<typeof when>[0] = [['scan enemy', [shoot()]]];
  if (random(2)) branches.push(['scan energy', [move()]]);
  if (random(4)) branches.push(['scan wall', [side(random), ...(random(5) ? [move()] : [])]]);
  if (random(4)) {
    branches.push(['radar left', [turn('left')]], ['radar right', [turn('right')]]);
    if (random(3)) branches.push(['radar behind', [side(random)]]);
  }
  const otherwise = random(5) ? [move()] : random(2) ? [side(random)] : anything(random, 1);
  // One that stops early can lose health and still last until the turn limit.
  const count = random(3) ? null : 1 + random(99);
  return [loop(count, [...(random(4) ? [] : anything(random, 1)), when(branches, otherwise)])];
}

/** Mostly fighters. The rest reach what fighters avoid: wild shots, idling and the turn limit. */
function script(random: Random): Statement[] {
  const kind = random(10);
  if (kind < 6) return fighter(random);
  if (kind < 8) return [loop(null, [...anything(random, 2), move()])];
  return anything(random, 4);
}

/** The inputs of 1,000 matches, the same ones every time. */
export const generatedMatches: MatchInput[] = times(1_000, (index) => {
  const random = randomFrom(index);
  return {
    map: arena1,
    seed: random(2 ** 24)
      .toString(16)
      .padStart(6, '0'),
    scripts: { A: program(script(random)), B: program(script(random)) },
  };
});
