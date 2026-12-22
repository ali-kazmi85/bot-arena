import { expect, it } from 'vitest';
import { eventLogSchema, programSchema, traceSchema } from '../src/index.ts';
import { fixtureFiles, prdExample, readFixture } from './helpers.ts';

// Reads the files directly. `fixtures/index.ts` parses them on import, so importing it here would
// stop these tests before they could say which file is wrong.

it.each(fixtureFiles.filter((file) => file.endsWith('.log.json')))('%s validates', (file) => {
  expect(eventLogSchema.safeParse(readFixture(file)).error).toBeUndefined();
});

it.each(fixtureFiles.filter((file) => file.endsWith('.private.json')))('%s validates', (file) => {
  const { scripts, traces, ...rest } = readFixture(file) as Record<string, Record<string, unknown>>;
  expect(rest).toEqual({});
  expect([Object.keys(scripts ?? {}), Object.keys(traces ?? {})]).toEqual([
    ['A', 'B'],
    ['A', 'B'],
  ]);
  for (const script of Object.values(scripts ?? {})) {
    expect(programSchema.safeParse(script).error).toBeUndefined();
  }
  for (const trace of Object.values(traces ?? {})) {
    expect(traceSchema.safeParse(trace).error).toBeUndefined();
  }
});

it("accepts the PRD's AST example", () => {
  expect(programSchema.safeParse(JSON.parse(prdExample('AST'))).error).toBeUndefined();
});
