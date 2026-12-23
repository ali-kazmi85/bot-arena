import type { Size } from './camera.ts';

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const GAP = 2;
/** Pixels of overlap are worse than any less usual place. Hiding a bot is worse than energy. */
const COVERS = { edge: 1000, name: 1000, bot: 1000, energy: 10 };

const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

/** The places for a name around its bot, from the best. Each is moved to be inside the stage. */
function placesFor(bot: Box, { width, height }: Size, stage: Size): Box[] {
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
  return corners.map(([x, y]) => {
    const left = Math.max(0, Math.min(x, stage.width - width));
    const top = Math.max(0, Math.min(y, stage.height - height));
    return { left, top, right: left + width, bottom: top + height };
  });
}

/**
 * Where to write the two names, so that they don't cover each other, a bot or, if it can be helped,
 * energy. Mostly that's above each bot.
 */
export function placeNames(
  bots: readonly [Box, Box],
  names: readonly [Size, Size],
  energy: readonly Box[],
  stage: Size,
): [Box, Box] {
  const cost = (place: Box, order: number) => {
    const covered = bots.reduce((sum, bot) => sum + overlap(place, bot), 0) * COVERS.bot;
    return energy.reduce((sum, gem) => sum + overlap(place, gem) * COVERS.energy, covered) + order;
  };
  const [first, second] = [0, 1].map((index) =>
    placesFor(bots[index as 0 | 1], names[index as 0 | 1], stage).map((place, order) => ({
      place,
      cost: cost(place, order),
    })),
  ) as [{ place: Box; cost: number }[], { place: Box; cost: number }[]];
  const pairs = first.flatMap((a) =>
    second.map((b) => ({
      places: [a.place, b.place] as [Box, Box],
      cost: a.cost + b.cost + overlap(a.place, b.place) * COVERS.name,
    })),
  );
  return pairs.reduce((best, pair) => (pair.cost < best.cost ? pair : best)).places;
}
