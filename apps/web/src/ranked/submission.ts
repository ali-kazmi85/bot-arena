import { submitRequestSchema, type SubmitRequest, type Version } from '@bot-arena/contracts';
import type { Ask, Refusal } from './api.ts';

export type SubmitResult =
  /** The version to go to. It's this script, submitted now or by a try whose answer got lost. */
  | { kind: 'submitted'; id: string }
  /** Nothing was submitted: the active version already is this script, under this name. */
  | { kind: 'same'; id: string; number: number }
  /** Another script of the player's is still being ranked. */
  | { kind: 'in-progress'; id: string }
  /** The browser has another sign-in now than the screen is about. Nothing was submitted. */
  | { kind: 'other-player' }
  /** The same, but it happened while the script was on its way. */
  | { kind: 'unsure' }
  | { kind: 'signed-out' }
  | { kind: 'daily-limit'; resetsAt: string }
  | { kind: 'rate-limited'; retryAfter: number | undefined }
  /** It never left, because the server didn't answer an earlier question. */
  | { kind: 'not-sent' }
  /** It left, and nobody knows whether the server stored it. */
  | { kind: 'unknown' }
  /** The server doesn't accept what this release of the page sends. */
  | { kind: 'refused' };

export interface Submission {
  /** Who the screen says is submitting. */
  playerId: string;
  /** Whether the browser still has the sign-in from when the button was pressed. */
  isStill: () => boolean;
  request: SubmitRequest;
  /** A version that the player was told is the same as this script, and wants to go past. */
  past: string | null;
  /** Whether the answer to the last try got lost, so that it may have been stored. */
  isRetry: boolean;
}

/** Whether a version is exactly this script and name, in whatever order its fields are. */
export function isSame({ botName, script }: Version, request: SubmitRequest): boolean {
  const written = (value: SubmitRequest) => JSON.stringify(submitRequestSchema.parse(value));
  return written({ botName, script }) === written(request);
}

type Known = Refusal<'getMe' | 'getVersion' | 'submitVersion'>;

function read(refusal: Known, wasSent: boolean): SubmitResult {
  switch (refusal.error) {
    case 'signed-out':
      return { kind: 'signed-out' };
    case 'daily-limit':
      return { kind: 'daily-limit', resetsAt: refusal.resetsAt };
    case 'rate-limited':
      return { kind: 'rate-limited', retryAfter: refusal.retryAfter };
    // A write can fail and still happen.
    case 'internal':
    case 'no-answer':
      return { kind: wasSent ? 'unknown' : 'not-sent' };
    default:
      return { kind: 'refused' };
  }
}

/** Submits a script, once, and only for the player who pressed the button. */
export async function submit(ask: Ask, submission: Submission): Promise<SubmitResult> {
  const result = await send(ask, submission);
  // The rest is about a version of someone who isn't signed in any more.
  if (submission.isStill() || result.kind === 'signed-out') return result;
  const mayBeStored = result.kind === 'submitted' || result.kind === 'unknown';
  return { kind: mayBeStored ? 'unsure' : 'other-player' };
}

/**
 * It first looks at the player's active version, because the server takes
 * the same script again as soon as the first one is ranked: after an answer that got lost, that
 * would be a second version of the same.
 */
async function send(
  ask: Ask,
  { playerId, isStill, request, past, isRetry }: Submission,
): Promise<SubmitResult> {
  const me = await ask('getMe');
  if (me.refusal) return read(me.refusal, false);
  if (me.value.id !== playerId) return { kind: 'other-player' };

  const { activeVersion } = me.value;
  if (activeVersion?.botName === request.botName && activeVersion.id !== past) {
    const { id, number, status } = activeVersion;
    const version = await ask('getVersion', { id });
    if (version.refusal) return read(version.refusal, false);
    if (isSame(version.value, request)) {
      return isRetry || status === 'ranking'
        ? { kind: 'submitted', id }
        : { kind: 'same', id, number };
    }
  }

  // Both answers can have taken a while. The server stores it for whoever is signed in by now.
  if (!isStill()) return { kind: 'other-player' };
  const sent = await ask('submitVersion', { body: request });
  if (!sent.refusal) return { kind: 'submitted', id: sent.value.id };
  if (sent.refusal.error !== 'ranking-in-progress') return read(sent.refusal, true);
  // Such as the same button in another tab, a moment ago.
  const { versionId: id } = sent.refusal;
  const other = await ask('getVersion', { id });
  const isThis = !other.refusal && isSame(other.value, request);
  return { kind: isThis ? 'submitted' : 'in-progress', id };
}
