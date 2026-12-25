import { isWonByEnergy, type BotId, type EventLog } from '@bot-arena/contracts';
import { isTriangle, labelOf, type Cast } from './cast.ts';
import { otherBot } from './turnView.ts';

export type Mark = 'triangle' | 'block' | 'gem' | 'cross' | 'flag';

export interface Moment {
  turn: number;
  /** The shape of the bot that hit, a gem for a pickup, and a cross or a flag for the end. */
  marks: { mark: Mark; tone: 'you' | 'opponent' | 'energy' | 'neutral' }[];
  words: string;
}

/** The turns worth jumping to: every hit, every pickup and the end. */
export function keyMoments({ turns }: EventLog, cast: Cast): Moment[] {
  const toneOf = (bot: BotId) => (isTriangle(cast, bot) ? 'you' : 'opponent');
  const object = (bot: BotId) => (bot === cast.you ? 'you' : labelOf(cast, bot));
  const moments: Moment[] = [];
  for (const { turn, events } of turns) {
    const marks: Moment['marks'] = [];
    const words: string[] = [];
    for (const event of events) {
      if (event.type === 'hit') {
        const by = otherBot(event.bot);
        marks.push({ mark: isTriangle(cast, by) ? 'triangle' : 'block', tone: toneOf(by) });
        words.push(`${labelOf(cast, by)} hit ${object(event.bot)}`);
      } else if (event.type === 'pickup') {
        marks.push({ mark: 'gem', tone: 'energy' });
        words.push(`${labelOf(cast, event.bot)} took energy`);
      } else if (event.type === 'match-end') {
        const { winner, reason } = event;
        const isDestroyed = reason === 'destroyed' || reason === 'destroyed-energy';
        const byEnergy = isWonByEnergy(reason);
        // As in the design, the cross takes the place of the hit that caused it.
        if (isDestroyed) marks.length = 0;
        const tone = winner === null ? 'neutral' : toneOf(winner);
        marks.push({ mark: isDestroyed ? 'cross' : 'flag', tone });
        if (!isDestroyed) words.push('the turn limit ended the match');
        else if (winner === null || byEnergy) words.push('both bots were destroyed');
        else {
          const loser = otherBot(winner);
          words.push(`${object(loser)} ${loser === cast.you ? 'were' : 'was'} destroyed`);
        }
        if (winner !== null && byEnergy) words.push(`${object(winner)} won with more energy`);
      }
    }
    if (marks.length) moments.push({ turn, marks, words: words.join(', ') });
  }
  return moments;
}

/**
 * Places boxes in a row as near as possible to where they belong, in order and without overlaps.
 * If they don't all fit, they become narrower.
 */
export function placeInRow(boxes: readonly { center: number; width: number }[], room: number) {
  const total = boxes.reduce((sum, { width }) => sum + width, 0);
  const scale = Math.min(1, room / total);
  let end = 0;
  const placed = boxes.map(({ center, width: full }) => {
    const width = full * scale;
    const left = Math.max(center - width / 2, end);
    end = left + width;
    return { left, width };
  });
  let limit = room;
  for (const box of placed.toReversed()) {
    box.left = Math.min(box.left, limit - box.width);
    limit = box.left;
  }
  return placed;
}
