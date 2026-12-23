import { GRID_SIZE, type Cell } from '@bot-arena/contracts';
import { OrthographicCamera, type Vector3 } from 'three';
import { OVERHEAD, type Angle } from '../cameraModel.ts';
import { placeOf } from './place.ts';

const DISTANCE = 40;

/** How far the picture goes over the middle of a corner's cell and under the floor, in cells. */
const HEADROOM = 1.5 * Math.cos(OVERHEAD.tilt);
const FOOTROOM = 0.45;
/** What happens beside a bot in the left or right corner goes this far over the floor's, in cells. */
const SIDEROOM = 0.35;
/** Around all that, in pixels. A name fits above the highest bot. */
const SIDE = 16;
const ABOVE = 32;
const BELOW = 10;

/** How much closer the follow camera is. A shot's five cells still fit on every side of the bot. */
const CLOSER = 1.6;
/** The middle of a bot. */
const MIDDLE = 0.4;

export interface Size {
  width: number;
  height: number;
}

/** Stands the camera at an angle, looking at the middle of the arena. */
export function stand(camera: OrthographicCamera, { turn, tilt }: Angle) {
  camera.position
    .set(Math.cos(tilt) * Math.sin(turn), Math.sin(tilt), Math.cos(tilt) * Math.cos(turn))
    .multiplyScalar(DISTANCE);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
}

/** A camera at the overhead angle. As in the design, north is at the top right. */
export function createCamera(): OrthographicCamera {
  const camera = new OrthographicCamera();
  camera.far = 2 * DISTANCE;
  stand(camera, OVERHEAD);
  return camera;
}

/**
 * Shows the whole arena as big as it can be, in the middle. Returns how many pixels a cell is. That
 * depends on the tilt, but not on how far the camera has turned, so turning never changes the size.
 */
export function fit(
  camera: OrthographicCamera,
  { width, height }: Size,
  tilt = OVERHEAD.tilt,
): number {
  // Seen from over a corner. From everywhere else the arena takes less room.
  const across = GRID_SIZE * Math.SQRT2;
  const down = across * Math.sin(tilt);
  const top = down / 2 - Math.SQRT1_2 * Math.sin(tilt) + HEADROOM;
  const bottom = down / 2 + FOOTROOM * Math.cos(tilt);
  const [roomAcross, roomDown] = [width - 2 * SIDE, height - ABOVE - BELOW];
  const cell = Math.max(
    Math.min(roomAcross / (across + 2 * SIDEROOM), roomDown / (top + bottom)),
    1,
  );
  const spare = (roomDown / cell - top - bottom) / 2;
  camera.right = width / 2 / cell;
  camera.left = -camera.right;
  camera.top = top + spare + ABOVE / cell;
  camera.bottom = camera.top - height / cell;
  camera.updateProjectionMatrix();
  return cell;
}

/**
 * Goes closer to a bot, which is in the middle unless it's near the edge of the arena: nothing is
 * shown that `fit` doesn't show. Returns how many pixels a cell is.
 */
export function follow(camera: OrthographicCamera, size: Size, bot: Cell): number {
  const cell = fit(camera, size) * CLOSER;
  const { left, right, top, bottom } = camera;
  const at = placeOf(bot, MIDDLE).applyQuaternion(camera.quaternion.clone().invert());
  const [width, height] = [size.width / cell, size.height / cell];
  camera.left = Math.min(Math.max(at.x - width / 2, left), right - width);
  camera.right = camera.left + width;
  camera.bottom = Math.min(Math.max(at.y - height / 2, bottom), top - height);
  camera.top = camera.bottom + height;
  camera.updateProjectionMatrix();
  return cell;
}

/** Where the camera shows a point, in pixels from the top left. */
export function project(camera: OrthographicCamera, point: Vector3, { width, height }: Size) {
  const { x, y } = point.clone().project(camera);
  return { x: ((x + 1) / 2) * width, y: ((1 - y) / 2) * height };
}
