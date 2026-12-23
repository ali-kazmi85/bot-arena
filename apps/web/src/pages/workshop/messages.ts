import type { Content } from '../../scripts/content.ts';
import type { SaveProblem, UnreadableScript } from '../../scripts/store.ts';

export const typeName = (type: Content['type']) =>
  type === 'blocks' ? 'Block script' : 'Text script';

export const saveProblems: Record<SaveProblem, string> = {
  full: 'This browser has no room left for the game, so your changes aren’t being saved. Delete scripts you don’t need, or export a script to keep it.',
  unavailable:
    'This browser doesn’t let the game store anything, so your changes aren’t being saved. Export a script to keep it.',
  'too-big':
    'This script is too big to save, so your changes aren’t being saved. Make it shorter, or export it to keep it.',
};

export const unreadableReasons: Record<UnreadableScript['reason'], string> = {
  newer: 'A newer version of the game saved it. Refresh the page to get that version.',
  damaged: 'Its stored data is damaged or from an old version of the game.',
};

export const tooManyBytes = (bytes: number) =>
  `The file has the whole script, but at ${bytes.toLocaleString('en-US')} bytes it’s over the 10 KB limit, so it can’t be used as a text script.`;
