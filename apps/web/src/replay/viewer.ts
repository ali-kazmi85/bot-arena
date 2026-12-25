import type { BotId } from '@bot-arena/contracts';
import type { Cast } from './cast.ts';
import { TURN_MS, type Playback } from './playback.ts';
import type { Replay } from './openReplay.ts';
import { botIn, type TurnView } from './turnView.ts';

/**
 * What every viewer gets. It draws `pictureOf(turnView(replay, playback.turn), phaseIn(playback, …))`,
 * and must show exactly the `after` state when `playback.progress` is 1.
 */
export interface ViewerProps {
  replay: Replay;
  playback: Playback;
  cast: Cast;
  showSensors: boolean;
}

/**
 * When things happen within a turn, as `progress`: first shots and sensors, then moves. A bot takes
 * energy as it crosses into the cell, halfway through its move.
 */
const ACTED = 0.3;
const ENTERED = 0.5;
const MOVED = 0.7;
const RISEN = 0.8;

/**
 * If a turn is shorter than this, its shots and sensors are there from its start. Otherwise those of
 * a bot that shoots on every turn would go out between turns, three times within a second.
 */
const SHORT_MS = 500;

export interface Phase {
  /** How far shots, sensors and hits have come, from 0 to 1. */
  act: number;
  /** How far bots have moved or turned, from 0 to 1, starting and stopping gently. */
  move: number;
  /** How far a taken pickup has risen, from 0 to 1. */
  rise: number;
  /** Whether hits have landed. */
  hasActed: boolean;
  /** Whether bots have entered their new cells and have the energy there. */
  hasArrived: boolean;
}

export function phaseOf(progress: number, speed: number): Phase {
  const part = (start: number, end: number) =>
    Math.min(Math.max((progress - start) / (end - start), 0), 1);
  const act = TURN_MS / speed < SHORT_MS ? 1 : part(0, ACTED);
  const move = part(ACTED, MOVED);
  return {
    act,
    move: move * move * (3 - 2 * move),
    rise: part(ENTERED, RISEN),
    hasActed: act === 1,
    hasArrived: progress >= ENTERED,
  };
}

/** The phase that the turn on the screen is in now. With less motion, a turn is over at once. */
export const phaseIn = ({ progress, turnSpeed }: Playback, isStill: boolean) =>
  phaseOf(isStill ? 1 : progress, turnSpeed);

/**
 * Whether to draw what the sensors saw. In the parts that are played through quickly, that would
 * flicker up to 20 times a second.
 */
export const drawsSensors = ({ isPlaying, isSkimming }: Playback, showSensors: boolean) =>
  showSensors && !(isPlaying && isSkimming);

/** A bot's health partway through a turn. It changes when a hit lands, and again with energy. */
export function healthAt(
  { before, after, effects }: TurnView,
  bot: BotId,
  { hasActed, hasArrived }: Pick<Phase, 'hasActed' | 'hasArrived'>,
): number {
  if (hasArrived) return botIn(after, bot).health;
  const hit = effects.find((effect) => effect.type === 'hit' && effect.bot === bot);
  return hasActed && hit?.type === 'hit' ? hit.health : botIn(before, bot).health;
}
