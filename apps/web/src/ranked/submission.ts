import { submitRequestSchema, type SubmitRequest, type Version } from '@bot-arena/contracts';
import type { Ask, Refusal } from './api.ts';

export type SubmitResult =
  /** The version to go to. It's this script, submitted now or by a try whose answer got lost. */
  | { kind: 'submitted'; id: string }
  /** Nothing was submitted: the active version already is this script, under this name. */
  | { kind: 'same'; id: string; number: number }
  /** Another script of the player's is still being ranked. */
  | { kind: 'in-progress'; id: string }
  /** Someone else is signed in now than the screen says. */
  | { kind: 'other-player' }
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

/**
 * Submits a script, once. It first looks at the player's active version, because the server takes
 * the same script again as soon as the first one is ranked: after an answer that got lost, that
 * would be a second version of the same.
 */
export async function submit(
  ask: Ask,
  { playerId, request, past, isRetry }: Submission,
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

  const sent = await ask('submitVersion', { body: request });
  if (!sent.refusal) return { kind: 'submitted', id: sent.value.id };
  if (sent.refusal.error !== 'ranking-in-progress') return read(sent.refusal, true);
  // Such as the same button in another tab, a moment ago.
  const { versionId: id } = sent.refusal;
  const other = await ask('getVersion', { id });
  const isThis = !other.refusal && isSame(other.value, request);
  return { kind: isThis ? 'submitted' : 'in-progress', id };
}
