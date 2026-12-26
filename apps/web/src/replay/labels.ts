/*
 * Where the bots' names are, in both viewers. It depends on the match only up to a turn, so a pause,
 * a step or a jump puts them in the same place. The one exception is the orbit camera: names stay on
 * their side of the bot while it's turned, so after that it also depends on how the camera got there.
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

/** A bot and what belongs to it, in the same pixels as all of a situation. */
export interface Surroundings {
  /** The middle of the bot. */
  x: number;
  y: number;
  /** How far from there the rays of a hit go, whether or not there is one. The bot is inside. */
  reach: number;
  /** Its health, and rays that go further. */
  parts: readonly Box[];
}

/** What is on the screen at the end of a turn, in pixels from any point that stays in place. */
export interface Situation {
  bots: Two<Surroundings>;
  energy: readonly Box[];
  /** What can be seen. No name is cut off by its edge. */
  stage: Box;
}

/** From the middle of a bot to the middle of its name. */
interface Offset {
  x: number;
  y: number;
}

/**
 * How bad things are, next to a name that is one pixel further from its bot than it could be. The
 * first three are far worse than all the others.
 */
const COSTS = {
  /** For each pixel that the name isn't clearly nearer to its own bot. */
  unclear: 1000,
  /** For each square pixel over the other name, or over the health of a bot. */
  covered: 2000,
  /** For each pixel into the room for the rays of a hit. */
  inRays: 300,
  /** For two names that meet on the way to their places, at each of the moments looked at. */
  meeting: 100,
  /** For each square pixel over energy. */
  energy: 0.15,
  /** For each pixel away from the place right above the bot. */
  notAbove: 0.12,
  /** For leaving a place around the bot, and for each pixel on the way to another. */
  leaving: 60,
  moving: 0.3,
};
/** How many times as far a name has to be from the other bot as from its own. */
const CLEARLY = 1.2;
/** Moments on the way, as shares of it. */
const ON_THE_WAY = [0.25, 0.5, 0.75];
/** Between the two names. */
const GAP = 3;
/** How many places around a bot are looked at, and how far out, as a share of the nearest ones. */
const PLACES = 36;
const RINGS = [1, 1.3, 1.7, 2.3];

const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

/** From a point to the nearest one of a box. It can be too short if that is `enough`. */
export function distanceTo({ left, top, right, bottom }: Box, { x, y }: Offset, enough = Infinity) {
  const across = Math.max(left - x, 0, x - right);
  const down = Math.max(top - y, 0, y - bottom);
  // `hypot` would say the same, but takes far longer.
  const least = Math.max(across, down);
  return across === 0 || down === 0 || least >= enough ? least : Math.hypot(across, down);
}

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
  const width = box.right - box.left;
  const height = box.bottom - box.top;
  const left = Math.max(stage.left, Math.min(box.left, stage.right - width));
  const top = Math.max(stage.top, Math.min(box.top, stage.bottom - height));
  return { left, top, right: left + width, bottom: top + height };
}

/**
 * Places for the middle of a name, evenly spread around its bot from right above it. All are as far
 * from the bot, so that the name just leaves the rays of a hit their room.
 */
function ring({ width, height }: Size, reach: number): Offset[] {
  const [across, down] = [width / 2, height / 2];
  const corner = (Math.PI / 2) * reach;
  const around = 4 * (across + down + corner);
  return Array.from({ length: PLACES }, (_, index) => {
    // Along a quarter: over the name's half, around its corner, and down its side.
    const along = (index / PLACES) * around;
    const quarter = Math.floor(along / (around / 4));
    const rest = along - quarter * (around / 4);
    const way = quarter % 2 === 0 ? rest : around / 4 - rest;
    const turn = Math.min(Math.max((way - across) / reach, 0), Math.PI / 2);
    const x = Math.min(way, across) + Math.sin(turn) * reach;
    const y = -Math.cos(turn) * reach - down + Math.max(way - across - corner, 0);
    return { x: quarter < 2 ? x : -x, y: quarter === 0 || quarter === 3 ? y : -y };
  });
}

/** The places around a bot at every distance. They're the same all match, so the last ones are kept. */
function placesAround(name: Size, reach: number): Offset[] {
  const known = lastPlaces.get(name);
  if (known?.reach === reach) return known.places;
  const places = RINGS.flatMap((share) => ring(name, reach * share));
  lastPlaces.set(name, { reach, places });
  return places;
}
const lastPlaces = new WeakMap<Size, { reach: number; places: Offset[] }>();

type Settled = Two<Offset>;

/** A place for one name, and how bad it is without regard to the other name. */
interface Option {
  place: Offset;
  box: Box;
  cost: number;
}

const boxAt = (bot: Offset, { width, height }: Size, { x, y }: Offset): Box => ({
  left: bot.x + x - width / 2,
  top: bot.y + y - height / 2,
  right: bot.x + x + width / 2,
  bottom: bot.y + y + height / 2,
});

/**
 * The best places for both names. `last` is where they were before, if they were anywhere: a name
 * goes to another side only if that is clearly better. `from` is where they glide from, if they do.
 */
function settle(
  { bots, energy, stage }: Situation,
  names: Two<Size>,
  last?: Settled,
  from?: Two<Box>,
): Settled {
  /** Goes through the places for a name, and finds those that are worth it at their cost. */
  const look = (
    which: 0 | 1,
    isWorth: (cost: number) => boolean,
    find: (option: Option) => void,
  ) => {
    const [bot, other, name] = [bots[which], bots[which === 0 ? 1 : 0], names[which]];
    const before = last?.[which];
    const parts = [...bot.parts, ...other.parts];
    const above = -bot.reach - name.height / 2;
    const places = placesAround(name, bot.reach);
    for (const place of before ? [before, ...places] : places) {
      const box = inside(boxAt(bot, name, place), stage);
      const x = (box.left + box.right) / 2 - bot.x;
      const y = (box.top + box.bottom) / 2 - bot.y;
      // The rest only adds to this, which saves most of the work.
      const farther = Math.max(Math.abs(x), Math.abs(y - above));
      const atLeast = Math.max(distanceTo(box, bot, 0) - bot.reach, 0);
      if (!isWorth(atLeast + farther * COSTS.notAbove)) continue;
      const own = distanceTo(box, bot);
      const away = Math.max(own - bot.reach, 0);
      // From so far on, the other bot doesn't matter.
      const others = distanceTo(box, other, Math.max(own * CLEARLY, other.reach));
      const covered = parts.reduce((sum, part) => sum + overlap(box, part), 0);
      const moved = before ? Math.hypot(x - before.x, y - before.y) : 0;
      const cost =
        Math.max(own * CLEARLY - others, 0) * COSTS.unclear +
        covered * COSTS.covered +
        (Math.max(bot.reach - own - 0.01, 0) + Math.max(other.reach - others - 0.01, 0)) *
          COSTS.inRays +
        energy.reduce((sum, gem) => sum + overlap(box, gem), 0) * COSTS.energy +
        away +
        Math.hypot(x, y - above) * COSTS.notAbove +
        (moved > 1 ? COSTS.leaving + moved * COSTS.moving : 0);
      if (isWorth(cost)) find({ place: { x, y }, box, cost });
    }
  };
  const cheapest = (which: 0 | 1): Option => {
    let best: Option | undefined;
    look(
      which,
      (cost) => !best || cost < best.cost,
      (option) => (best = option),
    );
    if (!best) throw new Error('A name has no place.');
    return best;
  };
  const costOf = (a: Option, b: Option) => {
    const wide = {
      left: a.box.left - GAP,
      top: a.box.top - GAP,
      right: a.box.right + GAP,
      bottom: a.box.bottom + GAP,
    };
    const meetings = from
      ? ON_THE_WAY.filter(
          (share) => overlap(between(from[0], a.box, share), between(from[1], b.box, share)) > 0,
        ).length
      : 0;
    return a.cost + b.cost + overlap(wide, b.box) * COSTS.covered + meetings * COSTS.meeting;
  };
  // Nearly always, the best place for each name is also the best for both. If not, only those can be
  // better that are cheaper with the other name's best place, so few are left to sort and to pair.
  const [bestA, bestB] = [cheapest(0), cheapest(1)];
  let best = [bestA, bestB] as const;
  let least = costOf(bestA, bestB);
  if (least > bestA.cost + bestB.cost) {
    const [forA, forB] = [[], []] as [Option[], Option[]];
    const limit = least;
    look(
      0,
      (cost) => cost + bestB.cost < limit,
      (option) => forA.push(option),
    );
    look(
      1,
      (cost) => bestA.cost + cost < limit,
      (option) => forB.push(option),
    );
    for (const options of [forA, forB]) options.sort((a, b) => a.cost - b.cost);
    for (const a of forA) {
      if (a.cost + bestB.cost >= least) break;
      for (const b of forB) {
        if (a.cost + b.cost >= least) break;
        const cost = costOf(a, b);
        if (cost < least) [best, least] = [[a, b], cost];
      }
    }
  }
  return [best[0].place, best[1].place];
}

type SituationAt = (turn: number) => Situation;

/**
 * Finds where to write the two names after each turn. A name is clearly nearer to its own bot than to
 * the other one, unless it's so wide that a small arena has no such place. It doesn't cover the other
 * name, health or the rays of a hit and, if it can be helped, no energy. It stays where it is around
 * its bot until that wouldn't do any more. It never knows what comes after a turn, which could give
 * away something that is still a secret.
 */
export function placeNames(
  situationAt: SituationAt,
  names: Two<Size>,
  /** Places that are known already, by turn. */
  settled = new Map<number, Settled>(),
) {
  const boxesAt = (turn: number, [a, b]: Settled): Two<Box> => {
    const { bots } = situationAt(turn);
    return [boxAt(bots[0], names[0], a), boxAt(bots[1], names[1], b)];
  };
  const placesAfter = (turn: number): Settled => {
    let known = turn;
    while (known > 0 && !settled.has(known)) known -= 1;
    let places = settled.get(known) ?? settle(situationAt(known), names);
    settled.set(known, places);
    for (let next = known + 1; next <= turn; next += 1) {
      places = settle(situationAt(next), names, places, boxesAt(next - 1, places));
      settled.set(next, places);
    }
    return places;
  };
  return {
    after: (turn: number): Two<Box> => boxesAt(turn, placesAfter(turn)),
    /**
     * The same names seen in another way, while this turn is shown. They stay where they are around
     * their bots if they can, so they don't jump about while a player turns the camera.
     */
    turned: (turn: number, seenAt: SituationAt) =>
      placeNames(
        seenAt,
        names,
        new Map(
          [turn - 1, turn]
            .filter((shown) => shown >= 0)
            .map((shown) => [shown, settle(seenAt(shown), names, settled.get(shown))]),
        ),
      ),
  };
}
