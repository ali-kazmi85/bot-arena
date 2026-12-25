import {
  MAX_HEALTH,
  MAX_LOOP_COUNT,
  type RadarResult,
  type ScanResult,
} from '@bot-arena/contracts';
import { SENSORS } from '@bot-arena/script';

/** How many cells a shot reaches and a scan sees, as packages/contracts/RULES.md has it. */
export const REACH = 5;

interface Answer {
  answer: string;
  meaning: string;
}

interface Entry {
  /** How the text editor writes it. */
  code: string;
  /** What it's called in the block editor. */
  block: string;
  kind: 'action' | 'sensor' | 'logic';
  about: string;
  /** Only for the text editor. */
  inText?: string;
  /** A sensor's answers, in the order in which they're explained. */
  answers?: Answer[];
  /** What to know after the answers. */
  after?: string;
}

const scanAnswers: Record<ScanResult, string> = {
  enemy: 'The other bot is in view. A shot now would hit it.',
  wall: 'A wall or the edge of the arena is right in front of your bot.',
  energy: 'There is energy to pick up.',
  empty: 'None of these. A wall can still be 2 or more cells away.',
};

const radarAnswers: Record<RadarResult, string> = {
  ahead: 'It’s mostly in front of your bot.',
  behind: 'It’s mostly behind your bot.',
  left: 'It’s mostly to your bot’s left.',
  right: 'It’s mostly to your bot’s right.',
};

/** `values` is in the order of the contract, which for `scan` is also which answer comes first. */
const explain = <Value extends string>(
  values: readonly Value[],
  meanings: Record<Value, string>,
): Answer[] => values.map((answer) => ({ answer, meaning: meanings[answer] }));

/**
 * What every word of the language does, for both editors, in words for someone who has never
 * programmed. It only explains the rules in packages/contracts/RULES.md: `language.test.ts` plays
 * each statement in the engine.
 */
export const language: readonly Entry[] = [
  {
    code: 'move',
    block: 'move',
    kind: 'action',
    about:
      'One cell forward. Your bot stays where it is if a wall or the edge of the arena is in front of it. It also stays if the other bot is there and doesn’t leave, or if both go to the same cell. The turn is still used.',
  },
  {
    code: 'turn left',
    block: 'turn left or right',
    kind: 'action',
    about: 'A quarter turn to that side, on the spot.',
    inText: 'The other way is “turn right”.',
  },
  {
    code: 'shoot',
    block: 'shoot',
    kind: 'action',
    about: `Shoots straight ahead, up to ${REACH} cells. A hit takes 1 health. Walls stop a shot, but energy doesn’t. You never run out of shots.`,
  },
  {
    code: 'scan is',
    block: 'scan is …',
    kind: 'sensor',
    about: `Looks straight ahead, up to ${REACH} cells, which is as far as a shot reaches. It can’t see past a wall. It gives one answer, the first of these that is true:`,
    answers: explain(SENSORS.scan, scanAnswers),
  },
  {
    code: 'radar is',
    block: 'radar is …',
    kind: 'sensor',
    about:
      'Tells which way the other bot is from yours. It works at any distance and through walls. It never tells you about energy.',
    answers: explain(SENSORS.radar, radarAnswers),
    after:
      'If the other bot is as far to the side as it is in front or behind, the answer is ahead or behind. “ahead” doesn’t mean that a shot would hit. Ask scan for that.',
  },
  {
    code: 'if, else',
    block: 'if, else',
    kind: 'logic',
    about:
      'Asks a sensor, and does what is inside only if the answer is the one you chose. It goes from top to bottom and does only the first part that fits. “else” is for when none of them did.',
  },
  {
    code: 'loop 5 { }',
    block: 'loop',
    kind: 'logic',
    about: `Repeats what is inside, 1 to ${MAX_LOOP_COUNT} times or forever.`,
    inText: 'No number means forever.',
  },
];

export const turnsNote =
  'Moving, turning and shooting each use a turn. Sensors are free. If your bot only asks sensors and never acts, it does nothing that turn. A cell is one square of the arena.';

export const energyNote = `Energy gives back 1 health, up to ${MAX_HEALTH}. Move onto it to take it. That uses it up, even at full health.`;
