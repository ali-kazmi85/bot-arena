import { createHash } from 'node:crypto';
import { arena1, MAX_TURNS } from '@bot-arena/contracts';
import { ENGINE_VERSION, playMatch } from '@bot-arena/engine';
import { CHALLENGE_STARTS, parseScript, rivalPrograms, rivals } from '@bot-arena/script';
import type { Rival } from '@bot-arena/script';
import { readArgs, readNumber, readSeed } from './args.ts';
import { exampleBots } from './rival-examples.ts';
import type { ExampleBot } from './rival-examples.ts';
import { seedList } from './tournament.ts';

/** How an example bot did against a rival, over many challenges. */
export interface Climb {
  matches: number;
  wins: number;
  draws: number;
  turns: number;
  /** Matches that lasted until the turn limit. */
  fullLength: number;
  challenges: number;
  /** Challenges in which it won as many matches as the target asks for. */
  reached: number;
}

/** Plays challenges, each on the next ten seeds, with the example bot as bot A, as in practice. */
export function climb(bot: ExampleBot, { id, target }: Rival, seeds: readonly string[]): Climb {
  const { program } = parseScript(bot.text);
  if (!program) throw new Error(`The example bot ${bot.name} has errors in its script.`);
  const sum = { matches: 0, wins: 0, draws: 0, turns: 0, fullLength: 0, challenges: 0, reached: 0 };
  for (let first = 0; first < seeds.length; first += CHALLENGE_STARTS) {
    let wins = 0;
    for (const seed of seeds.slice(first, first + CHALLENGE_STARTS)) {
      const scripts = { A: program, B: rivalPrograms[id] };
      const { winner, turns } = playMatch({ map: arena1, seed, scripts }).log.result;
      sum.matches += 1;
      sum.turns += turns;
      if (turns === MAX_TURNS) sum.fullLength += 1;
      if (winner === 'A') wins += 1;
      if (winner === null) sum.draws += 1;
    }
    sum.wins += wins;
    sum.challenges += 1;
    if (wins >= target) sum.reached += 1;
  }
  return sum;
}

/** Changes if the rivals, their targets, the examples, the seeds, the map or the engine do. */
const fingerprint = (seeds: string[]) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        ENGINE_VERSION,
        arena1,
        seeds,
        rivals.map(({ id, target, text }) => [id, target, text]),
        exampleBots,
      ]),
    )
    .digest('hex')
    .slice(0, 12);

export const describeClimb = (start: string, seeds: string[]) =>
  `${rivals.length} rivals, ${exampleBots.length} bots, ${seeds.length / CHALLENGE_STARTS} challenges each from list ${start}, map ${arena1.id}, engine ${ENGINE_VERSION}. Fingerprint of all these: ${fingerprint(seeds)}.`;

const percent = (part: number, whole: number) => `${((100 * part) / whole).toFixed(1)}%`;

/** One bot's row in a rival's table. */
export const climbRow = (name: string, result: Climb): string => {
  const { matches, wins, draws, turns, fullLength, challenges, reached } = result;
  return `| ${[
    name,
    percent(wins, matches),
    percent(draws, matches),
    percent(matches - wins - draws, matches),
    (turns / matches).toFixed(0),
    percent(fullLength, matches),
    `**${percent(reached, challenges)}**`,
  ].join(' | ')} |`;
};

/** Plays every example bot against every rival, and prints the rivals' tables in docs/balance.md. */
export function climbLadder(args: string[], play = climb): void {
  const { values } = readArgs(args, ['challenges', 'seed']);
  const range = { min: 1, max: 5000, fallback: 500 };
  const challenges = readNumber('challenges', values.challenges, range);
  // Not random by default, so that the command always prints the same.
  const start = values.seed === undefined ? '000000' : readSeed(values.seed);
  const seeds = seedList(start, challenges * CHALLENGE_STARTS);
  console.log(describeClimb(start, seeds));
  for (const rival of rivals) {
    const rows = exampleBots.map((bot) => climbRow(bot.name, play(bot, rival, seeds)));
    console.log(
      [
        `\n### ${rival.name}: win ${rival.target} of ${CHALLENGE_STARTS}\n`,
        `| Bot | Won | Drawn | Lost | Average turns | Reached turn ${MAX_TURNS} | Reaches the target in one try |`,
        '| --- | --: | --: | --: | --: | --: | --: |',
        ...rows,
      ].join('\n'),
    );
  }
}
