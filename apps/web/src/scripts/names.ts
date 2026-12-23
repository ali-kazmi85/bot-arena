import { botNameSchema } from '@bot-arena/contracts';

/** The longest name `botNameSchema` takes, in characters. */
export const MAX_NAME_LENGTH = 40;

/** What is wrong with a name the player typed, or `null`. Spaces around it don't count. */
export function nameProblem(typed: string): string | null {
  const name = typed.trim();
  if (botNameSchema.safeParse(name).success) return null;
  const { length } = Array.from(name);
  if (length > MAX_NAME_LENGTH) {
    return `A name can have at most ${MAX_NAME_LENGTH} characters, but this one has ${length}.`;
  }
  return /[\p{L}\p{N}\p{P}\p{S}]/u.test(name)
    ? 'This name has a character that can’t be used. Type it again without it.'
    : 'Type a name with at least one letter or digit.';
}

const plain = (name: string) => name.normalize('NFC').toLowerCase();

export function isNameTaken(name: string, taken: readonly string[]): boolean {
  return taken.some((other) => plain(other) === plain(name));
}

/** The name itself, or the first of “Hunter 2”, “Hunter 3” and so on that isn't taken. */
export function freeName(name: string, taken: readonly string[]): string {
  let free = name;
  for (let number = 2; isNameTaken(free, taken); number += 1) {
    const suffix = ` ${number}`;
    const start = Array.from(name).slice(0, MAX_NAME_LENGTH - suffix.length);
    free = start.join('').trimEnd() + suffix;
  }
  return free;
}

/** Windows keeps these for devices, whatever comes after a dot. */
const reserved = /^(?:con|prn|aux|nul|conin\$|conout\$|com[\d¹²³]|lpt[\d¹²³]) *(?:\.|$)/i;

/** A name for an exported file that every system accepts. `name` can be anything. */
export function fileName(name: string): string {
  const safe = Array.from(name.replace(/\p{C}/gu, '').replace(/[<>:"/\\|?*]/g, '-'))
    .slice(0, MAX_NAME_LENGTH)
    .join('')
    .replace(/^[\s.]+|[\s.]+$/gu, '');
  if (safe === '') return 'script.txt';
  return `${reserved.test(safe) ? '_' : ''}${safe}.txt`;
}
