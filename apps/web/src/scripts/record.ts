import { botNameSchema, programSchema } from '@bot-arena/contracts';
import { z } from 'zod';
import type { Script } from './content.ts';

/** Raise this when the stored shape changes, and turn the older formats into the new one here. */
export const FORMAT = 1;

/** Far more than a script within the game's limits needs. Longer data isn't parsed at all. */
export const MAX_RECORD_LENGTH = 200_000;

const recordSchema = z.strictObject({
  format: z.literal(FORMAT),
  name: botNameSchema,
  content: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('blocks'), program: programSchema }),
    z.strictObject({ type: z.literal('text'), text: z.string() }),
  ]),
});

const newerSchema = z.object({ format: z.int().min(FORMAT + 1) });
const namedSchema = z.object({ name: botNameSchema });

export type ReadResult =
  | { ok: true; script: Script }
  /** `newer` data comes from a later release than the one this tab runs. */
  | { ok: false; reason: 'newer' | 'damaged'; name: string | null };

export function writeRecord({ name, content }: Script): string {
  return JSON.stringify({ format: FORMAT, name, content } satisfies z.input<typeof recordSchema>);
}

/** Reads what storage holds, which can be anything. It never throws. */
export function readRecord(raw: string): ReadResult {
  const damaged = { ok: false, reason: 'damaged', name: null } as const;
  if (raw.length > MAX_RECORD_LENGTH) return damaged;
  try {
    const value: unknown = JSON.parse(raw);
    const record = recordSchema.safeParse(value);
    if (record.success) {
      const { name, content } = record.data;
      return { ok: true, script: { name, content } };
    }
    return {
      ok: false,
      reason: newerSchema.safeParse(value).success ? 'newer' : 'damaged',
      name: namedSchema.safeParse(value).data?.name ?? null,
    };
  } catch {
    return damaged;
  }
}
