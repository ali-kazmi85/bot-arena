/*
 * Where the bots' names are, in both viewers. It depends on nothing but what the replay has shown up
 * to a turn, so a pause, a step or a jump always puts them in the same place.
 */

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export interface Size {
  width: number;
  height: number;
}
type Two<T> = readonly [T, T];

/** What is on the screen at the end of a turn, in pixels from any point that stays in place. */
export interface Situation {
  /** Around each bot, its health and the rays of a hit, whether or not there is one. */
  bots: Two<Box>;
  energy: readonly Box[];
  /** What can be seen. No name is cut off by its edge. */
  stage: Box;
}

/** The place of each name around its bot, as an index in the list of `placesAround`. */
type Places = Two<number>;

const GAP = 2;
/**
 * How bad each square pixel of a name over these is. One step down the list of places is 1. Nothing
 * outweighs a name or a bot, and a name may be over a corner of some energy.
 */
const COVERS = { name: 100_000, bot: 100_000, energy: 5 };
/** The same on the way from one turn to the next, which is over in a moment. */
const PASSES = 100;
/** Going to another place around the bot. Names only do that if they would be in the way. */
const CHANGE = 500;
/** When to look between two turns, as a share of the way. */
const BETWEEN = [0.25, 0.5, 0.75];

const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

/** Part of the way from one box to another. */
export function between(from: Box, to: Box, share: number): Box {
  const mix = (a: number, b: number) => b - (b - a) * (1 - share);
  return {
    left: mix(from.left, to.left),
    top: mix(from.top, to.top),
    right: mix(from.right, to.right),
    bottom: mix(from.bottom, to.bottom),
  };
}

/** Moved by as little as it takes to be inside, if there is room. */
export function inside(box: Box, stage: Box): Box {
  const [width, height] = [box.right - box.left, box.bottom - box.top];
  const left = Math.max(stage.left, Math.min(box.left, stage.right - width));
  const top = Math.max(stage.top, Math.min(box.top, stage.bottom - height));
  return { left, top, right: left + width, bottom: top + height };
}

/** The places for a name around its bot, from the best. */
function placesAround(bot: Box, { width, height }: Size, stage: Box): Box[] {
  const [middle, center] = [(bot.left + bot.right) / 2, (bot.top + bot.bottom) / 2];
  const above = bot.top - GAP - height;
  const below = bot.bottom + GAP;
  const [before, after] = [bot.left - GAP - width, bot.right + GAP];
  const corners: [left: number, top: number][] = [
    [middle - width / 2, above],
    [before, center - height / 2],
    [after, center - height / 2],
    [middle - width / 2, below],
    [before, above],
    [after, above],
    [before, below],
    [after, below],
  ];
  return corners.map(([left, top]) =>
    inside({ left, top, right: left + width, bottom: top + height }, stage),
  );
}

interface Settled {
  situation: Situation;
  places: Places;
  boxes: Two<Box>;
}

/** The best places at the end of a turn, after those at its start. */
function settle(situation: Situation, names: Two<Size>, last: Settled | undefined): Settled {
  const { bots, energy, stage } = situation;
  const onBots = (box: Box, around: Two<Box>) => overlap(box, around[0]) + overlap(box, around[1]);
  const midway = BETWEEN.map((share) => ({
    share,
    bots:
      last && ([0, 1] as const).map((bot) => between(last.situation.bots[bot], bots[bot], share)),
  }));
  const optionsFor = (bot: 0 | 1) =>
    placesAround(bots[bot], names[bot], stage).map((box, place) => {
      const passed = midway.flatMap(({ share, bots: around }) => {
        const [a, b] = around ?? [];
        return last && a && b
          ? [{ box: between(last.boxes[bot], box, share), around: [a, b] as const }]
          : [];
      });
      const isMoved = last !== undefined && last.places[bot] !== place;
      const cost =
        place +
        (isMoved ? CHANGE : 0) +
        onBots(box, bots) * COVERS.bot +
        energy.reduce((sum, gem) => sum + overlap(box, gem), 0) * COVERS.energy +
        passed.reduce((sum, way) => sum + onBots(way.box, way.around), 0) * PASSES;
      return { box, place, cost, passed };
    });
  const forB = optionsFor(1);
  let best: { cost: number; settled: Settled } | null = null;
  for (const a of optionsFor(0)) {
    for (const b of forB) {
      let cost = a.cost + b.cost;
      if (best && cost >= best.cost) continue;
      cost += overlap(a.box, b.box) * COVERS.name;
      a.passed.forEach(({ box }, index) => {
        const other = b.passed[index];
        if (other) cost += overlap(box, other.box) * PASSES;
      });
      if (best && cost >= best.cost) continue;
      best = {
        cost,
        settled: { situation, places: [a.place, b.place], boxes: [a.box, b.box] },
      };
    }
  }
  if (!best) throw new Error('A name has no place.');
  return best.settled;
}

/**
 * Finds where to write the two names after each turn, so that they don't cover each other, a bot, its
 * health or, if it can be helped, energy. A name stays where it is around its bot until it would be
 * in the way there, so that it doesn't jump from side to side as the bots move. It never knows what
 * comes after a turn, which could give away something that is still a secret.
 */
export function placeNames(situationAt: (turn: number) => Situation, names: Two<Size>) {
  const settled: Settled[] = [];
  return (turn: number): Two<Box> => {
    for (let next = settled.length; next <= turn; next += 1) {
      settled.push(settle(situationAt(next), names, settled[next - 1]));
    }
    const found = settled[turn];
    if (!found) throw new RangeError(`There is no turn ${turn}.`);
    return found.boxes;
  };
}
