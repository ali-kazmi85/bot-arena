import type { BotId, EventLog } from '@bot-arena/contracts';
import type { Playback } from '../playback.ts';
import { turnView, type Effect } from '../turnView.ts';
import { phaseIn, type Phase } from '../viewer.ts';

/** What can be heard. `end` is for a draw or a loss. */
export type SoundName = Effect['type'] | 'win' | 'end';

/** What makes the sounds. It knows nothing about matches. */
export interface CuePlayer {
  /** The replay starts to play. */
  start: () => void;
  play: (name: SoundName) => void;
  /** Ends every sound. */
  stop: () => void;
}

/** In a match between others, a bot that wins is worth the same sound. */
const endOf = ({ result: { winner } }: EventLog, you: BotId | undefined): SoundName =>
  winner !== null && winner === (you ?? winner) ? 'win' : 'end';

/** Whether an effect is on the screen by now. The phase is the one that both viewers draw. */
function isShown({ type }: Effect, { act, hasActed, hasArrived }: Phase): boolean {
  switch (type) {
    case 'shot':
      return act > 0;
    case 'hit':
      return hasActed;
    case 'pickup':
      return hasArrived;
    // Its bar is there for the whole turn.
    case 'move-failed':
      return true;
  }
}

/**
 * Says when to play what: an effect when it first shows in its turn, so that whatever is heard can be
 * seen at that moment. Effects of one kind come together, and are one sound. Parts that are played
 * through quickly are silent, or their shots and failed moves would run into each other. The end is
 * heard once the last turn has been played to its end.
 *
 * It gets the log alone and never a trace, so no sound can tell what a script did.
 */
export function followCues(
  playback: Playback,
  log: EventLog,
  you: BotId | undefined,
  isStill: () => boolean,
  player: CuePlayer,
): () => void {
  let { turn, isPlaying: wasPlaying } = playback;
  let view = turnView({ log, traces: {} }, turn);
  const heard = new Set<SoundName>();

  /** The kinds of effect that have come since the last time. */
  const newEffects = () => {
    const phase = phaseIn(playback, isStill());
    const shown = view.effects.filter((effect) => isShown(effect, phase));
    const names = new Set(shown.map(({ type }) => type));
    const news = [...names].filter((name) => !heard.has(name) && heard.add(name));
    return playback.isSkimming ? [] : news;
  };
  // What is on the screen already isn't news.
  if (wasPlaying) newEffects();

  return playback.subscribe(() => {
    const { isPlaying, hasEnded } = playback;
    const isStarting = isPlaying && !wasPlaying;
    const isEnding = hasEnded && wasPlaying;
    wasPlaying = isPlaying;
    if (isStarting) player.start();
    if (isStarting || playback.turn !== turn) {
      ({ turn } = playback);
      view = turnView({ log, traces: {} }, turn);
      heard.clear();
    }
    if (isPlaying || isEnding) {
      for (const name of newEffects()) player.play(name);
      if (isEnding) player.play(endOf(log, you));
    } else if (!hasEnded) player.stop();
  });
}
