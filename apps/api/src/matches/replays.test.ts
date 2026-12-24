import { createHash } from 'node:crypto';
import { setImmediate } from 'node:timers/promises';
import { playMatch, serializeLog } from '@bot-arena/engine';
import { arena1 } from '@bot-arena/contracts';
import { builtInPrograms } from '@bot-arena/script';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Database } from '../database/client.ts';
import { playSeries } from '../ranking/play.ts';
import type { StoredMatch } from './read.ts';
import { createReplays, MAX_WAITING } from './replays.ts';

vi.mock('@bot-arena/engine', async (original) => {
  const engine = await original<typeof import('@bot-arena/engine')>();
  return { ...engine, playMatch: vi.fn(engine.playMatch) };
});
const played = vi.mocked(playMatch);

const { hunter, sentry } = builtInPrograms;
const SCRIPTS = [
  { id: 'a', script: hunter },
  { id: 'b', script: sentry },
];

/** A match between Hunter and Sentry, with the seed that is this number. */
function matchOf(number: number): StoredMatch {
  const seed = number.toString(16).padStart(6, '0');
  const { log } = playMatch({ map: arena1, seed, scripts: { A: hunter, B: sentry } });
  const player = { id: '', name: 'someone', builtIn: false };
  return {
    ...{ id: String(number), seed, engineVersion: log.engineVersion, mapId: log.mapId },
    ...log.result,
    logHash: createHash('sha256').update(serializeLog(log)).digest('hex'),
    playedAt: new Date(0),
    sides: { A: { player, versionId: 'a' }, B: { player, versionId: 'b' } },
  };
}
const matches = (count: number) => Array.from({ length: count }, (_, index) => matchOf(index));

/** A database that has only the two scripts, and gives them when `answer` says so. */
const databaseWith = (answer: () => Promise<typeof SCRIPTS>) =>
  ({
    select: () => ({ from: () => ({ where: answer }) }),
  }) as unknown as Database['db'];

beforeEach(() => {
  played.mockClear();
});

it('plays a match once, however many ask for it, and keeps only its log', async () => {
  const [match] = matches(1);
  if (!match) throw new Error('There is no match.');
  const answer = vi.fn(() => Promise.resolve(SCRIPTS));
  const replays = createReplays(databaseWith(answer));
  played.mockClear();
  const logs = await Promise.all(Array.from({ length: 200 }, () => replays.logOf(match)));
  expect(new Set(logs.map((log) => JSON.stringify(log))).size).toBe(1);
  expect(Object.keys(logs[0] ?? {})).toEqual(['log']);
  expect(played).toHaveBeenCalledTimes(1);
  expect(await replays.logOf(match)).toEqual(logs[0]);
  expect(played).toHaveBeenCalledTimes(1);

  // A trace is never kept, so it takes the scripts and a match each time.
  for (const times of [2, 3]) {
    const runs = await Promise.all([replays.runOf(match, 'A'), replays.runOf(match, 'B')]);
    expect(runs.map((run) => 'script' in run && (JSON.parse(run.script) as unknown))).toEqual([
      hunter,
      sentry,
    ]);
    expect(played).toHaveBeenCalledTimes(times);
    expect(answer).toHaveBeenCalledTimes(times);
  }
  // Another row with the same ID isn't the same match.
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  expect(await replays.logOf({ ...match, turns: 1 })).toEqual({ error: 'replay-mismatch' });
  log.mockRestore();
});

it('refuses more matches than can wait, and nothing that is on its way or kept', async () => {
  const [kept, extra, ...waiting] = matches(MAX_WAITING + 2);
  if (!kept || !extra || !waiting[0]) throw new Error('There are no matches.');
  let release: (() => void) | undefined;
  let gate = Promise.resolve();
  const replays = createReplays(databaseWith(() => gate.then(() => SCRIPTS)));
  expect(await replays.logOf(kept)).toHaveProperty('log');
  gate = new Promise((resolve) => (release = resolve));
  const all = waiting.map((match) => replays.logOf(match));
  const joined = replays.runOf(waiting[0], 'A');
  // At once, although nothing else gets an answer.
  for (const asked of [replays.logOf(extra), replays.runOf(extra, 'A')]) {
    const answer = await Promise.race([asked, setImmediate('waiting')]);
    expect(answer).toEqual({ error: 'rate-limited' });
  }
  expect(await replays.logOf(kept)).toHaveProperty('log');
  release?.();
  for (const result of await Promise.all(all)) expect(result).toHaveProperty('log');
  expect(await joined).toHaveProperty('trace');
  expect(await replays.logOf(extra)).toHaveProperty('log');
});

it('gives everyone who waits the error of the database, and then tries again', async () => {
  const [match] = matches(1);
  if (!match) throw new Error('There is no match.');
  let answer = () => Promise.reject<typeof SCRIPTS>(new Error('gone'));
  const replays = createReplays(databaseWith(() => answer()));
  const results = await Promise.allSettled([replays.logOf(match), replays.runOf(match, 'A')]);
  expect(results.map(({ status }) => status)).toEqual(['rejected', 'rejected']);
  answer = () => Promise.resolve(SCRIPTS);
  expect(await replays.logOf(match)).toHaveProperty('log');
});

it('leaves ranking every other turn, however many are asked for', async () => {
  const wanted = matches(100);
  const replays = createReplays(databaseWith(() => Promise.resolve(SCRIPTS)));
  played.mockClear();
  const all = wanted.map((match) => replays.logOf(match));
  while (played.mock.calls.length === 0) await setImmediate();
  // Whoever comes now finds nearly all of them still waiting.
  const before = played.mock.calls.length;
  expect(before).toBeLessThanOrEqual(2);
  await playSeries({
    ...{ id: '', playerId: '', opponentId: '', script: hunter, opponentScript: sentry },
    matches: Array.from({ length: 10 }, (_, index) => ({
      ...{ id: String(index), seed: `00000${index}`, playerBot: 'A' as const },
    })),
  });
  // Ten of its own, and one of the others before each. One more can have been under way.
  expect(played.mock.calls.length - before).toBeLessThanOrEqual(21);
  await Promise.all(all);
  expect(played).toHaveBeenCalledTimes(110);
});
