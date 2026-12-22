import { z } from 'zod';
import { eventLogSchema, programSchema, traceSchema } from '../src/index.ts';
import fullMatchLog from './full-match.log.json' with { type: 'json' };
import fullMatchPrivate from './full-match.private.json' with { type: 'json' };
import instructionLimitLog from './instruction-limit.log.json' with { type: 'json' };
import instructionLimitPrivate from './instruction-limit.private.json' with { type: 'json' };
import moveFailuresLog from './move-failures.log.json' with { type: 'json' };
import moveFailuresPrivate from './move-failures.private.json' with { type: 'json' };
import mutualDestructionLog from './mutual-destruction.log.json' with { type: 'json' };
import mutualDestructionPrivate from './mutual-destruction.private.json' with { type: 'json' };
import turnLimitDrawLog from './turn-limit-draw.log.json' with { type: 'json' };
import turnLimitDrawPrivate from './turn-limit-draw.private.json' with { type: 'json' };
import turnLimitWinLog from './turn-limit-win.log.json' with { type: 'json' };
import turnLimitWinPrivate from './turn-limit-win.private.json' with { type: 'json' };

/** What belongs to the bots' owners, and so is kept apart from the public event log. */
export const privateFixtureSchema = z.strictObject({
  scripts: z.strictObject({ A: programSchema, B: programSchema }),
  traces: z.strictObject({ A: traceSchema, B: traceSchema }),
});

const fixture = (log: unknown, owned: unknown) => ({
  log: eventLogSchema.parse(log),
  ...privateFixtureSchema.parse(owned),
});
export type MatchFixture = ReturnType<typeof fixture>;

/**
 * Whole matches that follow RULES.md on every turn. Their setups were chosen by hand, so an
 * engine won't reach the same starting positions from their seeds.
 */
export const matchFixtures = {
  /** The PRD's example match, played to its end. Bot B runs the PRD's Hunter script. */
  'full-match': fixture(fullMatchLog, fullMatchPrivate),
  /** Every reason a move can fail, and shots that miss. */
  'move-failures': fixture(moveFailuresLog, moveFailuresPrivate),
  /** A draw: both bots are destroyed on the same turn. */
  'mutual-destruction': fixture(mutualDestructionLog, mutualDestructionPrivate),
  /** Bot B wins on health after turn 200. Bot A regains health from a pickup. */
  'turn-limit-win': fixture(turnLimitWinLog, turnLimitWinPrivate),
  /** Two empty scripts: 200 idle turns and equal health. */
  'turn-limit-draw': fixture(turnLimitDrawLog, turnLimitDrawPrivate),
  /** Bot A moves as its 100th instruction, idles at the limit, then reaches its end. */
  'instruction-limit': fixture(instructionLimitLog, instructionLimitPrivate),
} satisfies Record<string, MatchFixture>;
