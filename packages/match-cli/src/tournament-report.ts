import type { Pairing, Tally } from './tournament.ts';

// The limits in docs/balance.md, which were set before the first tournament.
/** The average share of points, in percent, from which a bot without a counter dominates. */
const DOMINANT_SHARE = 65;
/** The highest acceptable percentage of draws between different bots. */
const MOST_DRAWS = 25;

export interface Standing {
  name: string;
  /** Averages over the other bots, in percent. A draw is half a point. */
  share: number;
  won: number;
  lost: number;
  drawn: number;
  /** The bots whose share against this one is clearly above 50%. */
  counters: string[];
}

const percent = (part: number, whole: number) => (100 * part) / whole;
const show = (value: number) => `${value.toFixed(1)}%`;
const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

const drawsOf = ({ bothDestroyed, noHits, evenAfterHits }: Tally) =>
  bothDestroyed + noHits + evenAfterHits;

const shareOf = (tally: Tally) => percent(tally.wins + drawsOf(tally) / 2, tally.matches);

/**
 * The 95% margin of error in percentage points, for any figure that averages one number from 0% to
 * 100% per seed. It is the largest it can be, so it holds for all of them. Playing a seed from both
 * positions adds no information, so only seeds count.
 */
export const marginOf = (seedCount: number) => (1.96 * 50) / Math.sqrt(seedCount);

/** Every bot's results against the others, best first. */
export function standings(pairings: Pairing[], margin: number): Standing[] {
  const names = [...new Set(pairings.flatMap(({ first, second }) => [first, second]))];
  const rows = names.map((name): Standing => {
    const results = pairings.flatMap(({ first, second, tally }) => {
      if (first === second || (first !== name && second !== name)) return [];
      const isFirst = first === name;
      const [won, lost] = isFirst ? [tally.wins, tally.losses] : [tally.losses, tally.wins];
      return {
        other: isFirst ? second : first,
        share: isFirst ? shareOf(tally) : 100 - shareOf(tally),
        won: percent(won, tally.matches),
        lost: percent(lost, tally.matches),
        drawn: percent(drawsOf(tally), tally.matches),
      };
    });
    return {
      name,
      share: average(results.map(({ share }) => share)),
      won: average(results.map(({ won }) => won)),
      lost: average(results.map(({ lost }) => lost)),
      drawn: average(results.map(({ drawn }) => drawn)),
      counters: results.filter(({ share }) => 100 - share > 50 + margin).map(({ other }) => other),
    };
  });
  return rows.sort((a, b) => b.share - a.share);
}

/** The bots that dominate: no counter, and a high average share. */
export const dominant = (rows: Standing[]) =>
  rows.filter(({ share, counters }) => counters.length === 0 && share >= DOMINANT_SHARE);

const table = (head: string[], rows: string[][]) =>
  [head, head.map((_, index) => (index === 0 ? '---' : '--:')), ...rows]
    .map((cells) => `| ${cells.join(' | ')} |`)
    .join('\n');

/** One pairing's row in the table of pairings. */
export const pairingRow = ({ first, second, tally }: Pairing): string[] => [
  `${first} v ${second}`,
  show(percent(tally.wins, tally.matches)),
  show(percent(tally.losses, tally.matches)),
  show(percent(drawsOf(tally), tally.matches)),
  show(shareOf(tally)),
  (tally.turns / tally.matches).toFixed(0),
];

function endings(different: Tally[], mirrors: Tally[]): string {
  const row = (name: string, count: (tally: Tally) => number) => [
    name,
    ...[different, mirrors].map((tallies) =>
      show(average(tallies.map((tally) => percent(count(tally), tally.matches)))),
    ),
  ];
  return table(
    ['How it ended', 'Different bots', 'A bot against itself'],
    [
      row(
        'Win: the other bot was destroyed',
        (t) => t.wins + t.losses - t.decidedOnHealth - t.decidedOnEnergy - t.destroyedOnEnergy,
      ),
      row('Win: more health after turn 200', (t) => t.decidedOnHealth),
      row('Win: more energy, equal health after turn 200', (t) => t.decidedOnEnergy),
      row('Win: more energy, both destroyed on the same turn', (t) => t.destroyedOnEnergy),
      row('Draw: both destroyed on the same turn', (t) => t.bothDestroyed),
      row('Draw: turn 200, and no shot ever hit', (t) => t.noHits),
      row('Draw: turn 200, equal health after hits', (t) => t.evenAfterHits),
      row('**All draws**', drawsOf),
      [
        '**Average turns**',
        ...[different, mirrors].map((tallies) =>
          average(tallies.map(({ turns, matches }) => turns / matches)).toFixed(0),
        ),
      ],
    ],
  );
}

/** Every table and verdict of a tournament, as Markdown. */
export function report(pairings: Pairing[], seedCount: number): string {
  const margin = marginOf(seedCount);
  const different = pairings.filter(({ first, second }) => first !== second);
  const mirrors = pairings.filter(({ first, second }) => first === second);
  const rows = standings(pairings, margin);
  const best = dominant(rows).map(({ name }) => name);
  const tallies = different.map(({ tally }) => tally);
  const draws = average(tallies.map((tally) => percent(drawsOf(tally), tally.matches)));
  const total = pairings.reduce((sum, { tally }) => sum + tally.matches, 0);
  const swaps = tallies.reduce((sum, { changedBySwap }) => sum + changedBySwap, 0);

  return [
    `${total} matches. The margin of error of each percentage is at most ${margin.toFixed(1)} points (95% confidence).`,
    `- One bot dominates: **${best.length === 0 ? 'no' : `yes, ${best.join(' and ')}`}**.`,
    `- Draws are too common: **${draws > MOST_DRAWS ? 'yes' : 'no'}**, ${show(draws)} between different bots, with a limit of ${MOST_DRAWS}%.`,
    `- Swapping the starting positions changed ${swaps} of ${different.length * seedCount} results.`,
    '### Standings',
    table(
      ['Bot', 'Share of points', 'Won', 'Lost', 'Drawn', 'Clearly beaten by'],
      rows.map(({ name, share, won, lost, drawn, counters }) => [
        name,
        ...[share, won, lost, drawn].map(show),
        counters.join(', ') || 'none',
      ]),
    ),
    '### How matches ended',
    endings(
      tallies,
      mirrors.map(({ tally }) => tally),
    ),
    '### Every pairing',
    table(
      ['Pairing', 'First won', 'Second won', 'Drawn', 'First’s share', 'Average turns'],
      different.map(pairingRow),
    ),
  ]
    .join('\n\n')
    .replaceAll('\n\n- ', '\n- ');
}
