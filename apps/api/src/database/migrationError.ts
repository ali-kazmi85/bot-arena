import { DrizzleQueryError } from 'drizzle-orm/errors';
import { DatabaseError } from 'pg';
import type { Client } from 'pg';

/** A reason in our own words, which has nothing of the database's address in it. */
export class Refusal extends Error {}

/** Postgres shortens longer names, and repeats what is left. */
const LONGEST_NAME = 63;

const decoded = (decode: (text: string) => string, text: string): string => {
  try {
    return decode(text);
  } catch {
    return text;
  }
};

/** The start of `name` that Postgres keeps. If it cuts a letter in two, `�` can be in its place. */
function shortened(name: string): string[] {
  const start = Buffer.from(name).subarray(0, LONGEST_NAME).toString();
  return [start, start.replace(/\uFFFD$/, '')];
}

/** Everything in an address that an error could repeat, the longest first. */
function partsOf(address: URL, client: Client | undefined): string[] {
  const { href, host, hostname, username, password, pathname, searchParams } = address;
  const written = [href, host, hostname, username, password, pathname.slice(1)];
  const parts = [
    ...written,
    ...written.map((part) => decoded(decodeURIComponent, part)),
    ...searchParams.values(),
    // The server's settings in `options`, which it names one by one.
    ...(searchParams.get('options') ?? '').split(/[\s=]+/).filter((part) => part.length > 2),
    // In a hosted address, the database's own name.
    hostname.replace(/\..*/, ''),
    // What `pg` read, and sends. It decodes some addresses in its own way.
    client?.host ?? '',
    client?.user ?? '',
    client?.database ?? '',
  ];
  return [...new Set(parts.flatMap((part) => [part, ...shortened(part)]))]
    .filter((part) => part !== '')
    .sort((a, b) => b.length - a.length);
}

/** What went wrong, without any part of the database's address. */
export function explain(error: unknown, address: URL, client: Client | undefined): string {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  if (!(cause instanceof Error)) return 'unknown error';
  if (cause instanceof Refusal) return cause.message;
  // A network error's message can have the server's IP address, which isn't in the URL.
  if (!(cause instanceof DatabaseError) && 'code' in cause) return String(cause.code);

  const message = partsOf(address, client).reduce(
    (text, part) => text.replaceAll(part, '[hidden]'),
    cause.message,
  );
  return cause instanceof DatabaseError ? `${message} (${cause.code ?? 'no code'})` : message;
}
