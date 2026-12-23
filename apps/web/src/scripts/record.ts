import { botNameSchema, programSchema } from '@bot-arena/contracts';
import { z } from 'zod';
import type { Content, Script } from './content.ts';
import { readDraft } from './draft.ts';

/**
 * Raise this when the stored shape changes, and turn the older formats into the new one here.
 * Format 2 added `draft` to block scripts. A script without one is still written as format 1, so
 * that a tab with an older release can go on reading it.
 */
export const FORMAT = 2;

/** Far more than a script within the game's limits needs. Longer data isn't parsed at all. */
export const MAX_RECORD_LENGTH = 200_000;

const recordSchema = z.strictObject({
  format: z.literal([1, FORMAT]),
  name: botNameSchema,
  content: z.discriminatedUnion('type', [
    z.strictObject({
      type: z.literal('blocks'),
      program: programSchema,
      // Read on its own, so that a damaged draft doesn't take the program with it.
      draft: z.unknown().optional(),
    }),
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
  let format: 1 | 2 = 1;
  let stored: z.input<typeof recordSchema>['content'] = content;
  if (content.type === 'blocks') {
    const { type, program, draft = content.lostDraft } = content;
    stored = { type, program };
    if (draft !== undefined) {
      format = FORMAT;
      stored.draft = draft;
    }
  }
  return JSON.stringify({ format, name, content: stored } satisfies z.input<typeof recordSchema>);
}

/** The value itself, or `null` if it's nested too deeply to be written again. */
function writable(value: unknown): unknown {
  try {
    JSON.stringify(value);
    return value;
  } catch {
    return null;
  }
}

function readContent(stored: z.output<typeof recordSchema>['content']): Content {
  if (stored.type === 'text') return stored;
  const { draft: found, ...finished } = stored;
  if (found === undefined) return finished;
  const draft = readDraft(found);
  return draft ? { ...finished, draft } : { ...finished, lostDraft: writable(found) };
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
      return { ok: true, script: { name, content: readContent(content) } };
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
