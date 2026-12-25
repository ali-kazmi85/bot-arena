// What the tests of the rivals share: challenges and progress to put in the browser's storage.
import type { Page } from '@playwright/test';
import type { Outcome } from '../../../packages/contracts/src/index.ts';
import { ENGINE_VERSION } from '../../../packages/engine/src/index.ts';
import { findRival, type RivalId } from '../../../packages/script/src/index.ts';
import { newMatch } from '../src/practice/match.ts';
import { textScript } from './practicePage.ts';

export const CHALLENGE_KEY = 'bot-arena:challenge:';
export const PROGRESS_KEY = 'bot-arena:rivals';
export const RIVALS = '/workshop/rivals?script=a';

/** Hunter with its last `move` changed to `shoot`, which beats Patrol nearly always. */
export const WAITING = `loop {
  if scan is enemy {
    shoot
  } else if scan is wall {
    turn right
    move
  } else if radar is left {
    turn left
  } else if radar is right {
    turn right
  } else if radar is behind {
    turn right
  } else {
    shoot
  }
}`;
export const mine = { a: textScript('Mine', WAITING) };

const letters: Record<string, Outcome> = { W: 'win', D: 'draw', L: 'loss' };

/** What the browser stores for a challenge with these results. Its matches can't be watched. */
export function challenge(results: string, shown = 0, opponent: RivalId = 'patrol') {
  const starts = results.split('').map((letter, index) => ({
    ...{ seed: `00000${index}`, checksum: '00000000', outcome: letters[letter] },
    ...{ reason: letter === 'D' ? 'turn-limit' : 'destroyed', turns: letter === 'D' ? 200 : 20 },
  }));
  const script = { id: 'a', content: { type: 'text', text: WAITING } };
  const match = { opponent, name: 'Mine', script, engineVersion: ENGINE_VERSION, starts, shown };
  return JSON.stringify({ format: 1, playedAt: 5, match });
}

/** The same with matches that were really played, so that they can be watched. */
export function playedChallenge(shown: number, opponent: RivalId) {
  const content = { type: 'text', text: WAITING } as const;
  const starts = Array.from({ length: 10 }, (_, index) => {
    const setup = { seed: `0000a${index}`, opponent };
    const played = newMatch('a', { name: 'Mine', content }, setup);
    if (!played) throw new Error('The match can’t be played.');
    const { winner, reason, turns } = played.result;
    const outcome = winner === null ? 'draw' : winner === 'A' ? 'win' : 'loss';
    return { seed: setup.seed, checksum: played.match.checksum, outcome, reason, turns };
  });
  const script = { id: 'a', content };
  const match = { opponent, name: 'Mine', script, engineVersion: ENGINE_VERSION, starts, shown };
  return JSON.stringify({ format: 1, playedAt: 5, match });
}

export const progress = (...beaten: string[]) => JSON.stringify({ format: 1, beaten });

/** Puts things in storage, without opening the game. */
export async function put(page: Page, entries: Record<string, string>) {
  await page.goto('/fonts/barlow-OFL.txt');
  await page.evaluate((all) => {
    for (const [key, value] of all) localStorage.setItem(key, value);
  }, Object.entries(entries));
}

/** Makes the starts the same in every run of a test. */
export const fixSeeds = (page: Page) =>
  page.addInitScript(() => {
    let state = 105;
    crypto.getRandomValues = <T extends ArrayBufferView | null>(array: T): T => {
      if (array instanceof Uint8Array) {
        for (const index of array.keys()) {
          state = (state * 48_271) % 2_147_483_647;
          array[index] = state >> 8;
        }
      }
      return array;
    };
  });

/** Lines of a rival's script that no starter and no text of the page has. */
export function linesOf(rival: RivalId): string[] {
  const text = findRival(rival)?.text;
  if (text === undefined) throw new Error('There is no such rival.');
  return text.split('\n').map((line) => line.trim());
}
