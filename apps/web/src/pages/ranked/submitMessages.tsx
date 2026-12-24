import { MAX_VERSIONS_PER_DAY } from '@bot-arena/contracts';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { SubmitResult } from '../../ranked/submission.ts';
import { waitText, whenText } from '../../ranked/words.ts';
import { versionLink } from './rankedLink.ts';

export type SubmitProblem = Exclude<SubmitResult, { kind: 'submitted' }>;

/** Says why a script wasn't submitted, and what the player can do. It never has to be typed again. */
export function submitMessage(problem: SubmitProblem, now: Date): ReactNode {
  switch (problem.kind) {
    case 'same':
      return (
        <>
          Your active bot is already exactly this script, as version {problem.number}.{' '}
          <Link to={versionLink(problem.id)}>See how it did</Link>, or play new matches with it,
          which counts as another submission.
        </>
      );
    case 'in-progress':
      return (
        <>
          Another version of yours is still being ranked, so this one has to wait until that’s done.{' '}
          <Link to={versionLink(problem.id)}>Watch its progress</Link>
        </>
      );
    case 'other-player':
      return 'Who is signed in to this browser has changed, so nothing was submitted. Check who it is, then submit again.';
    case 'unsure':
      return 'Who is signed in to this browser changed while the script was on its way, so it may have been submitted or not. Check who it is before you go on.';
    case 'signed-out':
      return 'Your session has expired or was ended, so nothing was submitted. Sign in again to go on. Your script is still here.';
    case 'daily-limit':
      return `You’ve submitted ${MAX_VERSIONS_PER_DAY} versions today, and that’s the limit. You can submit again at ${whenText(new Date(problem.resetsAt), now)}, your time. Your script is still here.`;
    case 'rate-limited':
      return `That was too many tries in a short time. Wait ${waitText(problem.retryAfter)}, then submit again.`;
    case 'not-sent':
      return 'The server can’t be reached, so nothing was submitted. Check your connection, then submit again. Your script is still here.';
    case 'unknown':
      return 'No answer came back, so your script may have been submitted or not. Submit it again to find out: if it did arrive, you’ll go to that version, and it won’t count twice.';
    case 'refused':
      return 'The server didn’t accept this script. Refresh the page to get the latest version of the game, then submit again. Your script is still here.';
  }
}
