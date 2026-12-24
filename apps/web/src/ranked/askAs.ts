import type { Ask } from './api.ts';

/**
 * Asks only for the player that a screen is about. Once someone else is signed in to the browser,
 * nothing more is sent, and an answer still on its way is dropped. `onChange` has to take the
 * screen away.
 */
export const askAs =
  (ask: Ask, isStill: () => boolean, onChange: () => void): Ask =>
  async (name, request) => {
    if (isStill()) {
      const answer = await ask(name, request);
      if (isStill()) return answer;
    }
    onChange();
    return { refusal: { error: 'no-answer' } };
  };
