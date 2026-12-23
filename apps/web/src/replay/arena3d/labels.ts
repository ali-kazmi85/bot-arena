import type { BotId, Cell, MatchState } from '@bot-arena/contracts';
import type { OrthographicCamera } from 'three';
import { OVERHEAD } from '../cameraModel.ts';
import { asideOf, NOT_ASIDE } from './aside.ts';
import { project, type Size } from './camera.ts';
import { placeOf } from './place.ts';

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * What a bot with its health and energy cover on the screen, in cells from the middle of their own,
 * at the overhead angle.
 */
const BOT: Box = { left: -0.55, top: -1.16, right: 0.55, bottom: 0.4 };
const ENERGY: Box = { left: -0.33, top: -0.82, right: 0.33, bottom: 0 };

/** The same for the energy that rises beside a bot which has just taken it. */
const TAKEN: Box = { left: 0.5, top: -1.05, right: 1.06, bottom: 0 };

/** From the middle of a bot's health to its end, with some room. */
const HEALTH = 0.42;
/** From the middle of a bot to its farthest corner. */
const CORNER = 0.56;

const GAP = 2;
/** How bad each pixel of a name over these is. One step down the list of places is 1. */
const COVERS = { name: 1000, bot: 1000, energy: 10 };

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

interface Picture {
  camera: OrthographicCamera;
  stage: Size;
  /** How many pixels a cell is. */
  cell: number;
  /** The tilt of the orbit camera. The others are at the overhead angle. */
  orbit?: number | undefined;
}

/**
 * Where to write the two names, so that they don't cover each other, a bot or, if it can be helped,
 * energy. Mostly that's above each bot. `taken` is where bots have just taken energy.
 */
export function placeNames(
  { bots: [a, b], pickups }: MatchState,
  names: readonly [Size, Size],
  { camera, stage, cell, orbit }: Picture,
  taken: { bot: BotId; cell: Cell }[] = [],
): [Box, Box] {
  const around = (at: Cell, { left, top, right, bottom }: Box): Box => {
    const { x, y } = project(camera, placeOf(at), stage);
    return {
      left: x + left * cell,
      top: y + top * cell,
      right: x + right * cell,
      bottom: y + bottom * cell,
    };
  };
  const tilt = orbit ?? OVERHEAD.tilt;
  const asides =
    orbit === undefined
      ? { A: NOT_ASIDE, B: NOT_ASIDE }
      : { A: asideOf(a, b, camera.quaternion), B: asideOf(b, a, camera.quaternion) };
  const [boxA, boxB] = [a, b].map((bot) => {
    const { health } = asides[bot.id];
    return around(bot, {
      left: Math.min(BOT.left, health - HEALTH),
      top: BOT.top,
      right: Math.max(BOT.right, health + HEALTH),
      bottom: Math.max(BOT.bottom, CORNER * Math.sin(tilt)),
    });
  }) as [Box, Box];
  // From higher up, what floats over the floor is closer to its cell on the screen.
  const sunk = (Math.cos(OVERHEAD.tilt) - Math.cos(tilt)) / 2;
  const sink = ({ left, top, right, bottom }: Box): Box => ({
    left,
    top: top + sunk,
    right,
    bottom: bottom + sunk,
  });
  const energy = [
    ...pickups.map((pickup) => around(pickup, sink(ENERGY))),
    ...taken.map(({ bot, cell: at }) => {
      const { left, right, ...rest } = sink(TAKEN);
      const isRight = asides[bot].energy === 1;
      return around(at, {
        ...rest,
        left: isRight ? left : -right,
        right: isRight ? right : -left,
      });
    }),
  ];
  const options = (bot: Box, name: Size) =>
    placesFor(bot, name, stage).map((place, order) => {
      const onBots = overlap(place, boxA) + overlap(place, boxB);
      const onEnergy = energy.reduce((sum, gem) => sum + overlap(place, gem), 0);
      return { place, cost: order + onBots * COVERS.bot + onEnergy * COVERS.energy };
    });
  const forB = options(boxB, names[1]);
  const pairs = options(boxA, names[0]).flatMap((first) =>
    forB.map((second) => ({
      places: [first.place, second.place] satisfies [Box, Box],
      cost: first.cost + second.cost + overlap(first.place, second.place) * COVERS.name,
    })),
  );
  return pairs.reduce((best, pair) => (pair.cost < best.cost ? pair : best)).places;
}
