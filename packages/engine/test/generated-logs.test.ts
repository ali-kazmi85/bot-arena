import { eventLogSchema, traceSchema } from '@bot-arena/contracts';
import { describe, expect, it } from 'vitest';
import { playMatch, serializeLog } from '../src/index.ts';
import { generatedMatches } from './generated.ts';

// Apart from generated.test.ts, so that the two run in parallel.

const matches = generatedMatches.map((input) => ({ input, output: playMatch(input) }));

describe('1,000 generated matches', { timeout: 60_000 }, () => {
  it('all have a valid log and valid traces', () => {
    const invalid = matches.flatMap(({ output: { log, traces } }, index) =>
      [
        eventLogSchema.safeParse(log),
        traceSchema.safeParse(traces.A),
        traceSchema.safeParse(traces.B),
      ].flatMap(({ error }) => (error ? `match ${index}: ${error.message}` : [])),
    );
    expect(matches).toHaveLength(1_000);
    expect(invalid).toEqual([]);
  });

  it('give identical bytes when played again', () => {
    const changed = matches.flatMap(({ input, output }, index) =>
      serializeLog(playMatch(input).log) === serializeLog(output.log) ? [] : `match ${index}`,
    );
    expect(changed).toEqual([]);
  });
});
