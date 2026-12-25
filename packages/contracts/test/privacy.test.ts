import { expect, it } from 'vitest';
import { z } from 'zod';
import { eventLogSchema } from '../src/index.ts';
import { fixtureFiles, readFixture } from './helpers.ts';

// Everything the public event log may say. Adding to these lists makes something public, so
// check that it isn't script text, an AST node ID or a sensor result.
const publicFields = [
  ...['logVersion', 'engineVersion', 'mapId', 'seed', 'initialState', 'turns', 'result'],
  ...['bots', 'pickups', 'id', 'x', 'y', 'facing', 'health'],
  ...['turn', 'events', 'state', 'type', 'bot', 'reason', 'winner'],
].sort();
const publicWords = [
  ...['arena-1', 'A', 'B', 'north', 'east', 'south', 'west'],
  ...['shot', 'hit', 'turn', 'move', 'move-failed', 'pickup', 'idle', 'match-end'],
  // `wall` is why a move failed, which anyone can see. It isn't what a scan returned.
  ...['wall', 'same-cell', 'swap', 'occupied', 'instruction-limit', 'script-ended'],
  ...['destroyed', 'turn-limit', 'destroyed-energy', 'turn-limit-energy'],
].sort();

type Json = Record<string, unknown>;

function* objectsIn(value: unknown): Generator<Json> {
  if (typeof value !== 'object' || value === null) return;
  if (!Array.isArray(value)) yield value as Json;
  for (const child of Object.values(value)) yield* objectsIn(child);
}

it('gives the log schema no field or text beyond the public ones', () => {
  const nodes = [...objectsIn(z.toJSONSchema(eventLogSchema))];
  const objects = nodes.filter((node) => node.type === 'object');
  const strings = nodes.filter((node) => node.type === 'string');
  const patterns = strings.filter((node) => 'pattern' in node);
  const words = strings.flatMap((node) =>
    'pattern' in node ? [] : 'const' in node ? [node.const] : node.enum,
  );

  expect(objects.filter((node) => node.additionalProperties !== false)).toEqual([]);
  const fields = objects.flatMap((node) => Object.keys(node.properties as Json));
  expect([...new Set(fields)].sort()).toEqual(publicFields);
  // An unlimited string has neither a pattern nor listed words, and shows up here as undefined.
  expect([...new Set(words)].sort()).toEqual(publicWords);
  expect(patterns).toHaveLength(2); // The engine version and the seed.

  // An ID in the log is a bot's, never a node's.
  const botIds = objects.flatMap((node) => (node.properties as Json).id ?? []) as Json[];
  expect(new Set(botIds.map((id) => id.const))).toEqual(new Set(['A', 'B']));
});

it.each(fixtureFiles.filter((file) => file.endsWith('.log.json')))(
  '%s holds only those',
  (file) => {
    const objects = [...objectsIn(readFixture(file))];
    const { engineVersion, seed } = objects[0] ?? {};
    const strings = objects.flatMap((o) => Object.values(o)).filter((v) => typeof v === 'string');

    expect(['1.0.0', '1.1.0']).toContain(engineVersion);
    expect(seed).toMatch(/^[0-9a-f]{6}$/);
    const allowed = new Set<unknown>([...publicWords, engineVersion, seed]);
    expect(strings.filter((value) => !allowed.has(value))).toEqual([]);
    const fields = new Set(objects.flatMap((object) => Object.keys(object)));
    expect([...fields].filter((field) => !publicFields.includes(field))).toEqual([]);
  },
);
