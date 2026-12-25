import { seedSchema } from '@bot-arena/contracts';

const SEED_LENGTH = 6;

/** The button that runs a match from a random start. */
export const NEW_START = 'Run match, new start';

/**
 * Reads a seed as a player types or pastes it. Spaces around it and capital letters can only mean
 * one seed, so they're accepted. For anything else, `problem` says what is wrong.
 */
export function readSeed(typed: string): { seed: string } | { problem: string } {
  const text = typed.trim();
  const seed = text.toLowerCase();
  // Checked as typed too, since a few foreign letters turn into plain ones in lower case.
  if (seedSchema.safeParse(seed).success && /^[\da-f]+$/i.test(text)) return { seed };
  if (text === '') return { problem: `Type a seed, or press “${NEW_START}”.` };
  const characters = Array.from(text);
  const wrong = characters.find((character) => !/^[\da-f]$/i.test(character));
  if (wrong !== undefined) {
    const isVisible = /[\p{L}\p{N}\p{P}\p{S}]/u.test(wrong);
    const culprit = isVisible ? `“${wrong}”` : wrong === ' ' ? 'spaces' : 'hidden characters';
    return { problem: `A seed has only the digits 0 to 9 and the letters a to f, not ${culprit}.` };
  }
  return {
    problem: `A seed has exactly ${SEED_LENGTH} digits or letters, but this one has ${characters.length}.`,
  };
}

/** Any of the 16,777,216 seeds, all equally likely. Works without a secure context. */
export const randomSeed = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(SEED_LENGTH / 2)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');

/** Random seeds that are all different, and none of `others`. */
export function newSeeds(count: number, others: readonly string[] = []): string[] {
  const seeds = new Set<string>();
  while (seeds.size < count) {
    const seed = randomSeed();
    if (!others.includes(seed)) seeds.add(seed);
  }
  return [...seeds];
}
