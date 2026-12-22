import { randomInt } from 'node:crypto';
import { parseArgs } from 'node:util';
import { seedSchema } from '@bot-arena/contracts';
import { CliError, show } from './errors.ts';

interface Args<Name extends string> {
  files: string[];
  values: Partial<Record<Name, string>>;
  force: boolean;
}

/** Reads a command's arguments. `names` are its options that take a value. */
export function readArgs<Name extends string>(
  args: string[],
  names: readonly Name[],
  { files = 0, force = false } = {},
): Args<Name> {
  const options = Object.fromEntries(names.map((name) => [name, { type: 'string' as const }]));
  let parsed;
  try {
    parsed = parseArgs({
      args,
      options: force ? { ...options, force: { type: 'boolean' } } : options,
      allowPositionals: true,
      tokens: true,
    });
  } catch (error) {
    // Its message says what is wrong with which argument.
    throw new CliError(error instanceof Error ? error.message : String(error));
  }

  const { positionals, tokens } = parsed;
  const values: Args<Name>['values'] = {};
  const seen = new Set<string>();
  for (const token of tokens) {
    if (token.kind !== 'option') continue;
    if (seen.has(token.name)) throw new CliError(`--${token.name} is given more than once.`);
    seen.add(token.name);
    const name = names.find((known) => known === token.name);
    if (name !== undefined && token.value !== undefined) values[name] = token.value;
  }
  if (positionals.length !== files) {
    const needed = files === 0 ? 'no files' : `${files} script files`;
    throw new CliError(`This command takes ${needed}, but got ${positionals.length}.`);
  }
  return { files: positionals, values, force: seen.has('force') };
}

export function readSeed(text: string): string {
  if (seedSchema.safeParse(text).success) return text;
  throw new CliError(
    `--seed must be six lowercase hexadecimal digits, like 8f3a2c, not “${show(text)}”.`,
  );
}

export const randomSeed = () =>
  randomInt(2 ** 24)
    .toString(16)
    .padStart(6, '0');

/** A whole number from an option, or `fallback` if the option isn't given. */
export function readNumber(
  option: string,
  text: string | undefined,
  { min, max, fallback }: { min: number; max: number; fallback: number },
): number {
  if (text === undefined) return fallback;
  const number = /^\d{1,9}$/.test(text) ? Number(text) : NaN;
  if (number >= min && number <= max) return number;
  throw new CliError(
    `--${option} must be a whole number from ${min} to ${max}, not “${show(text)}”.`,
  );
}
