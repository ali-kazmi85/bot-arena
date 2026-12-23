import type { BotId } from '@bot-arena/contracts';
import type { Cast } from './cast.ts';
import type { Playback } from './playback.ts';
import type { Replay } from './openReplay.ts';
import { botIn, type TurnView } from './turnView.ts';

/**
 * What every viewer gets. It draws `turnView(replay, playback.turn)` at `playback.progress`, and
 * must show exactly the `after` state when that is 1.
 */
export interface ViewerProps {
  replay: Replay;
  playback: Playback;
  cast: Cast;
  showSensors: boolean;
}

/** When things happen within a turn, as `progress`. Shots and sensors come before moves. */
const ACTED = 0.35;
const ARRIVED = 0.7;

export interface Phase {
  /** How far shots, sensors and hits have come, from 0 to 1. */
  act: number;
  /** How far bots have moved or turned, from 0 to 1, starting and stopping gently. */
  move: number;
  /** How far a taken pickup has risen, from 0 to 1. */
  rise: number;
  /** Whether a bot that took a pickup has it yet, and the others their new health. */
  hasActed: boolean;
  hasArrived: boolean;
}

export function phaseOf(progress: number): Phase {
  const part = (start: number, end: number) =>
    Math.min(Math.max((progress - start) / (end - start), 0), 1);
  const move = part(ACTED, 1);
  return {
    act: part(0, ACTED),
    move: move * move * (3 - 2 * move),
    rise: part(ARRIVED, 1),
    hasActed: progress >= ACTED,
    hasArrived: progress >= ARRIVED,
  };
}

/** A bot's health partway through a turn. It changes when the hit or the pickup is drawn. */
export function healthAt(
  { before, after, effects }: TurnView,
  bot: BotId,
  { hasActed, hasArrived }: Pick<Phase, 'hasActed' | 'hasArrived'>,
): number {
  const takes = effects.some(({ type, bot: id }) => type === 'pickup' && id === bot);
  return botIn((takes ? hasArrived : hasActed) ? after : before, bot).health;
}
