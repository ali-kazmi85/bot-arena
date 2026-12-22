import type { EventLog } from '@bot-arena/contracts';

// The format is documented in docs/architecture.md, under "Canonical event log". Stored matches
// keep a hash of these bytes, so changing it makes every stored match fail its check.

/**
 * Compact JSON with each object's keys in alphabetical order, whatever order they were added in.
 * It takes plain JSON data only.
 */
export function canonicalJson(value: unknown): string {
  if (typeof value !== 'object' || value === null) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const members = Object.entries(value)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, member]) => `${JSON.stringify(key)}:${canonicalJson(member)}`);
  return `{${members.join(',')}}`;
}

/** The one way to write a log out for storing, hashing or comparing. The text is plain ASCII. */
export const serializeLog = (log: EventLog): string => canonicalJson(log);
