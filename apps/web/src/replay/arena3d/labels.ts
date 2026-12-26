import type { Cell, MatchState } from '@bot-arena/contracts';
import type { OrthographicCamera } from 'three';
import { OVERHEAD } from '../cameraModel.ts';
import type { Box, Situation } from '../labels.ts';
import { asideOf, NOT_ASIDE } from './aside.ts';
import { project, type Size } from './camera.ts';
import { MIDDLE } from './effects.ts';
import { placeOf } from './place.ts';

/**
 * How far the rays of a hit and their dark edge go to each side of a bot's middle, in cells. A name
 * leaves them their room at any time. Otherwise it would move for a hit, even before that is told. The
 * energy that rises beside a bot which has just taken it fits in there too.
 */
const RAYS = { across: 0.985, down: 0.945 };
/** What energy covers on the screen, in cells from the middle of its own, at the overhead angle. */
const ENERGY: Box = { left: -0.33, top: -0.82, right: 0.33, bottom: 0 };

/** From the middle of a bot's health to its end, and from the bot's middle to over its health. */
const HEALTH = { across: 0.42, up: 1.25 };

interface Picture {
  camera: OrthographicCamera;
  stage: Size;
  /** How many pixels a cell is. */
  cell: number;
  /** The tilt of the orbit camera. The others are at the overhead angle. */
  orbit?: number | undefined;
}

/** What names have to stay clear of, in pixels from the middle of the arena. */
export function situationOf(
  { bots: [a, b], pickups }: MatchState,
  { camera, stage, cell, orbit }: Picture,
): Situation {
  const [leftmost, topmost] = [camera.left * cell, -camera.top * cell];
  const around = (at: Cell, { left, top, right, bottom }: Box): Box => {
    const { x, y } = project(camera, placeOf(at), stage);
    return {
      left: leftmost + x + left * cell,
      top: topmost + y + top * cell,
      right: leftmost + x + right * cell,
      bottom: topmost + y + bottom * cell,
    };
  };
  const tilt = orbit ?? OVERHEAD.tilt;
  const asides =
    orbit === undefined
      ? { A: NOT_ASIDE, B: NOT_ASIDE }
      : { A: asideOf(a, b, camera.quaternion), B: asideOf(b, a, camera.quaternion) };
  const boxOf = (bot: MatchState['bots'][number]) => {
    const { health } = asides[bot.id];
    const up = MIDDLE * Math.cos(tilt);
    return around(bot, {
      left: Math.min(-RAYS.across, health - HEALTH.across),
      right: Math.max(RAYS.across, health + HEALTH.across),
      top: -Math.max(up + RAYS.down, HEALTH.up),
      bottom: RAYS.down - up,
    });
  };
  // From higher up, what floats over the floor is closer to its cell on the screen.
  const sunk = (Math.cos(OVERHEAD.tilt) - Math.cos(tilt)) / 2;
  const gem = { ...ENERGY, top: ENERGY.top + sunk, bottom: ENERGY.bottom + sunk };
  return {
    bots: [boxOf(a), boxOf(b)],
    energy: pickups.map((pickup) => around(pickup, gem)),
    stage: {
      left: leftmost,
      top: topmost,
      right: leftmost + stage.width,
      bottom: topmost + stage.height,
    },
  };
}
