import type { NameResult } from './store.ts';

/** Why a display name can't be used, or `null`. The server checks it again (`displayNameSchema`). */
export function displayNameProblem(name: string): string | null {
  if (name === '') return 'Type a name.';
  if (!/^[A-Za-z0-9_-]*$/.test(name)) {
    return 'Use only the letters A to Z, digits, _ and -. Spaces and other characters don’t work.';
  }
  if (name.length < 3) return 'This is too short. Use at least 3 characters.';
  if (name.length > 20) return 'This is too long. Use at most 20 characters.';
  if (!/[A-Za-z]/.test(name)) return 'Use at least one letter.';
  return null;
}

/** Why the server didn't save a name. */
export const nameRefusals: Record<
  Exclude<NameResult, 'saved' | 'signed-out' | 'other-player'>,
  (name: string) => string
> = {
  'name-taken': (name) => `“${name}” is already taken. Try another name.`,
  'name-reserved': (name) => `“${name}” belongs to a built-in bot. Try another name.`,
  'invalid-request': () => 'This name can’t be used. Try another one.',
  'rate-limited': () =>
    'The server is getting too many requests right now, so the name wasn’t saved. Wait about a minute, then try again.',
  failed: () => 'The name couldn’t be saved. Check your connection and try again.',
};
