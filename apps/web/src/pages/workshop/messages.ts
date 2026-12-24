import { MAX_PROBLEMS, parseScript } from '@bot-arena/script';
import type { Content } from '../../scripts/content.ts';
import type { SaveProblem, UnreadableScript } from '../../scripts/store.ts';
import type { EditRequest } from './workshopLink.ts';

export const typeName = (type: Content['type']) =>
  type === 'blocks' ? 'Block script' : 'Text script';

export const saveProblems: Record<Exclude<SaveProblem, 'too-big'>, string> = {
  full: 'This browser has no room left for the game, so your changes aren’t being saved. Delete scripts you don’t need, or export a script to keep it.',
  unavailable:
    'This browser doesn’t let the game store anything, so your changes aren’t being saved. Export a script to keep it.',
};

export const unreadableReasons: Record<UnreadableScript['reason'], string> = {
  newer: 'A newer version of the game saved it. Refresh the page to get that version.',
  damaged: 'Its stored data is damaged or from an old version of the game.',
};

export const lostDraft =
  'The latest changes to this script can’t be read, so this is its last finished version. If you change it, that replaces them.';

export const unfinishedFile =
  'The file has the last finished version of this script, without your latest changes. Fix the problems with the blocks, then export it again.';

export const unfinishedCopy =
  'Fix the problems with the blocks first. Then the script can be copied as text.';

export const tooBigToCopy = (bytes: number, limit: number) =>
  `This script is too long to copy to a text script. As text it’s ${bytes.toLocaleString('en-US')} bytes, and the limit is ${limit.toLocaleString('en-US')}.`;

export const tooManyBytes = (bytes: number) =>
  `The file has the whole script, but at ${bytes.toLocaleString('en-US')} bytes it’s over the 10 KB limit, so it can’t be used as a text script.`;

/**
 * Why a script can't run, or be submitted, which needs the same. `null` if it can. `blockProblems`
 * is how many problems the blocks have, or 0 if nobody counted them.
 */
export function whyNotRun(
  content: Content,
  blockProblems: number,
  goal: 'run' | 'submit' = 'run',
): string | null {
  const end = `to ${goal} this bot.`;
  if (content.type === 'text') {
    const { errors, nodes } = parseScript(content.text);
    if (errors.length === 1) return `Fix the error ${end}`;
    // The parser stops listing them at a limit, so then the number would be wrong.
    const count = errors.length < MAX_PROBLEMS ? ` ${errors.length}` : '';
    if (errors.length > 0) return `Fix the${count} errors ${end}`;
    return nodes === 0 ? `Type at least one command ${end}` : null;
  }
  if (content.draft) {
    if (blockProblems === 1) return `Fix the problem with the blocks ${end}`;
    const count = blockProblems > 0 ? ` ${blockProblems}` : '';
    return `Fix the${count} problems with the blocks ${end}`;
  }
  return content.program.body.length === 0 ? `Add at least one block ${end}` : null;
}

export const changedSince = ({ line, was }: Pick<EditRequest, 'line' | 'was'>) =>
  `This script has changed since the match. In the match, line ${line} was “${was}”.`;
