import { createHash } from 'node:crypto';
import { arena1 } from '@bot-arena/contracts';
import type { BotId, Program } from '@bot-arena/contracts';
import { ENGINE_VERSIONS } from '@bot-arena/engine';
import { parseScript } from '@bot-arena/script';
import { describe, expect, it } from 'vitest';
import { generatedMatches } from '../../../packages/engine/test/generated.ts';
import recorded from '../test/recorded/engine-1.0.0.json' with { type: 'json' };
import { current, play } from './play.ts';

// What version 1.0.0 gave, recorded with its own code before 1.1.0 was made (#90). Stored matches
// have these hashes, so a line that no longer fits is a bug in the engine, never a reason to record
// again (ADR-004). The scripts are in the file, because the tournament's bots can change. For the
// generated matches, it has a hash of what they were played from.

const programs = new Map<string, Program>(
  Object.entries(recorded.scripts).map(([name, text]) => {
    const { program } = parseScript(text);
    if (!program) throw new Error(`${name} has errors in its script.`);
    return [name, program];
  }),
);
const programOf = (name = '') => programs.get(name) ?? { astVersion: 1 as const, body: [] };

/** Each match with what it's played from, and how it went: the winner, the reason, turns and hash. */
const botMatches = recorded.matches.map((line) => {
  const [a, b, seed = '', ...went] = line.split(' ');
  return { seed, scripts: { A: programOf(a), B: programOf(b) }, went: went.join(' ') };
});
/** Fails if these aren't the matches that were recorded, which says nothing about the engine. */
function generatedAsRecorded() {
  const inputs = generatedMatches.map(({ seed, scripts }) => ({ seed, scripts }));
  const hash = createHash('sha256').update(JSON.stringify(inputs)).digest('hex');
  const changed =
    'packages/engine/test/generated.ts makes other matches than those recorded, so they can’t be compared. The engine may be fine. Keep a copy of the old generator for this test.';
  expect(hash, changed).toBe(recorded.generatedInputs);
  return inputs.map((input, index) => ({ ...input, went: recorded.generated[index] }));
}

function playAs(
  engineVersion: string,
  { seed, scripts }: Pick<(typeof botMatches)[number], 'seed' | 'scripts'>,
) {
  const played = play({ engineVersion, mapId: arena1.id, seed, scripts });
  if (!played) throw new Error('There is no such engine.');
  return played;
}
const wentOf = ({ log: { result }, hash }: ReturnType<typeof playAs>) =>
  `${result.winner ?? 'nobody'} ${result.reason} ${result.turns} ${hash}`;

describe('matches from version 1.0.0', () => {
  it('are 1,300, from ten bots and from generated scripts', () => {
    const counts = [programs.size, botMatches.length, generatedAsRecorded().length];
    expect(counts).toEqual([10, 300, 1_000]);
    expect(recorded.generated).toHaveLength(1_000);
  });

  it.each([
    ['of the ten bots', () => botMatches],
    ['from generated scripts', generatedAsRecorded],
  ])('%s are played again with the same result and the same hash', (_, matches) => {
    expect(matches().filter((match) => wentOf(playAs('1.0.0', match)) !== match.went)).toEqual([]);
  });

  it('include both kinds of tie that energy would break now, and are still draws', () => {
    const broken = new Map<string, number>();
    for (const match of [...botMatches, ...generatedAsRecorded()]) {
      const { winner, reason } = playAs(current.engineVersion, match).log.result;
      if (!reason.endsWith('-energy')) continue;
      expect(match.went).toMatch(new RegExp(`^nobody ${reason.replace('-energy', '')} `));
      const key = `${reason} ${winner}`;
      broken.set(key, (broken.get(key) ?? 0) + 1);
    }
    const kinds = ['destroyed-energy', 'turn-limit-energy'].flatMap((reason) =>
      (['A', 'B'] satisfies BotId[]).map((winner) => `${reason} ${winner}`),
    );
    expect([...broken.keys()].sort()).toEqual(kinds);
    expect(Math.min(...broken.values())).toBeGreaterThanOrEqual(5);
  });
});

it('has every released version, and plays new matches with the latest', () => {
  const [match] = botMatches;
  if (!match) throw new Error('There is no match.');
  for (const version of ENGINE_VERSIONS) {
    expect(playAs(version, match).log.engineVersion).toBe(version);
  }
  expect(current.engineVersion).toBe(ENGINE_VERSIONS.at(-1));
});

it.each(['1.0.1', '9.9.9', '', 'toString', '__proto__'])('has no version %j', (engineVersion) => {
  const setup = { mapId: arena1.id, seed: '8f3a2c', scripts: { A: programOf(), B: programOf() } };
  expect(play({ ...setup, engineVersion })).toBeUndefined();
});
