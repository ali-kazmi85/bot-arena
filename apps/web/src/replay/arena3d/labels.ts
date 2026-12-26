import type { Cell, MatchState } from '@bot-arena/contracts';
import type { OrthographicCamera } from 'three';
import { OVERHEAD } from '../cameraModel.ts';
import type { Box, Situation } from '../labels.ts';
import { asideOf, NOT_ASIDE } from './aside.ts';
import { project, type Size } from './camera.ts';
import { MIDDLE } from './effects.ts';
import { placeOf } from './place.ts';

/**
 * How far the rays of a hit go from a bot's middle, in cells. A name leaves them their room at any
 * time. Otherwise it would move for a hit, even before that is told.
 */
const REACH = 0.94;
/** The two rays beside a bot's health go further. From the bot's middle, on either side. */
const UPPER_RAY = { from: 0.38, to: 0.7, bottom: -0.57, top: -0.91 };
/** What energy covers on the screen, in cells from the middle of its own, at the overhead angle. */
const ENERGY: Box = { left: -0.33, top: -0.82, right: 0.33, bottom: 0 };

/** A bot's health, from the middle of the bot's floor and of the health itself. */
const HEALTH = { across: 0.42, bottom: -1, top: -1.25 };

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
  const up = MIDDLE * Math.cos(tilt);
  const surroundingsOf = (bot: MatchState['bots'][number]) => {
    const { health } = asides[bot.id];
    const { x, y } = project(camera, placeOf(bot), stage);
    const { from, to } = UPPER_RAY;
    const ray = { top: UPPER_RAY.top - up, bottom: UPPER_RAY.bottom - up };
    return {
      x: leftmost + x,
      y: topmost + y - up * cell,
      reach: REACH * cell,
      parts: [
        { ...HEALTH, left: health - HEALTH.across, right: health + HEALTH.across },
        { ...ray, left: from, right: to },
        { ...ray, left: -to, right: -from },
      ].map((part) => around(bot, part)),
    };
  };
  // From higher up, what floats over the floor is closer to its cell on the screen.
  const sunk = (Math.cos(OVERHEAD.tilt) - Math.cos(tilt)) / 2;
  const gem = { ...ENERGY, top: ENERGY.top + sunk, bottom: ENERGY.bottom + sunk };
  return {
    bots: [surroundingsOf(a), surroundingsOf(b)],
    energy: pickups.map((pickup) => around(pickup, gem)),
    stage: {
      left: leftmost,
      top: topmost,
      right: leftmost + stage.width,
      bottom: topmost + stage.height,
    },
  };
}
