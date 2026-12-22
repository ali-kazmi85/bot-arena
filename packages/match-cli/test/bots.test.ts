import { arena1 } from '@bot-arena/contracts';
import type { BotId, EventLog, Program } from '@bot-arena/contracts';
import { playMatch } from '@bot-arena/engine';
import { builtInBots, builtInPrograms } from '@bot-arena/script';
import type { BuiltInBotId } from '@bot-arena/script';
import { describe, expect, it } from 'vitest';
import { times } from './helpers.ts';

// 100 seeds spread evenly over all of them.
const seeds = times(100, (index) => (index * 167_772).toString(16).padStart(6, '0'));

const playAll = (A: Program, B: Program): EventLog[] =>
  seeds.map((seed) => playMatch({ map: arena1, seed, scripts: { A, B } }).log);

const winsOf = (bot: BotId, logs: EventLog[]) =>
  logs.filter(({ result }) => result.winner === bot).length;

const ids = builtInBots.map(({ id }) => id);

describe('over 100 seeds', () => {
  it.each(ids)('%s wins at least one match against another built-in bot', (id) => {
    const others = ids.filter((other) => other !== id);
    const wins = others.map((other) =>
      winsOf('A', playAll(builtInPrograms[id], builtInPrograms[other])),
    );
    expect(Math.max(...wins)).toBeGreaterThan(0);
  });
});

describe('each bot does what the home page says', () => {
  const still: Program = { astVersion: 1, body: [] };
  const againstAll = (id: BuiltInBotId) =>
    ids.flatMap((other) => playAll(builtInPrograms[id], builtInPrograms[other]));

  it('Charger closes the distance and shoots on sight', () => {
    // It has to reach an enemy that never moves, wherever that is.
    expect(winsOf('A', playAll(builtInPrograms.charger, still))).toBeGreaterThan(75);
  });

  it('Sentry holds its ground and turns to cover every side', () => {
    for (const { initialState, turns } of againstAll('sentry')) {
      const [start] = initialState.bots;
      const bots = turns.map(({ state }) => state.bots[0]);
      expect(bots.filter(({ x, y }) => x !== start.x || y !== start.y)).toEqual([]);
    }
    for (const { turns } of playAll(builtInPrograms.sentry, still)) {
      const first = turns.slice(0, 4).map(({ state }) => state.bots[0].facing);
      expect(new Set(first).size).toBe(4);
    }
  });

  it('Hunter uses radar to track the enemy down', () => {
    expect(JSON.stringify(builtInPrograms.hunter)).toContain('radar');
    expect(winsOf('A', playAll(builtInPrograms.hunter, still))).toBeGreaterThan(50);
  });
});
