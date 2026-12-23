import { GRID_SIZE } from '@bot-arena/contracts';
import { OrthographicCamera, type Vector3 } from 'three';

/** In the design, a cell is drawn 80 wide and 50 high. This is the camera's height that does that. */
const TILT = Math.asin(50 / 80);
const DISTANCE = 40;

/** How far the picture goes over the middle of a corner's cell and under the floor, in cells. */
const HEADROOM = 1.5;
const FOOTROOM = 0.45;
/** What happens beside a bot in the left or right corner goes this far over the floor's, in cells. */
const SIDEROOM = 0.35;
/** Around all that, in pixels. A name fits above the highest bot. */
const SIDE = 16;
const ABOVE = 32;
const BELOW = 10;

export interface Size {
  width: number;
  height: number;
}

/** The fixed camera, over the south-east corner. As in the design, north is at the top right. */
export function createCamera(): OrthographicCamera {
  const camera = new OrthographicCamera();
  camera.position
    .set(Math.cos(TILT) * Math.SQRT1_2, Math.sin(TILT), Math.cos(TILT) * Math.SQRT1_2)
    .multiplyScalar(DISTANCE);
  camera.far = 2 * DISTANCE;
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  return camera;
}

/** Shows the whole arena as big as it can be, in the middle. Returns how many pixels a cell is. */
export function fit(camera: OrthographicCamera, { width, height }: Size): number {
  const across = GRID_SIZE * Math.SQRT2;
  const down = across * Math.sin(TILT);
  const top = down / 2 - Math.SQRT1_2 * Math.sin(TILT) + HEADROOM * Math.cos(TILT);
  const bottom = down / 2 + FOOTROOM * Math.cos(TILT);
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

/** Where the camera shows a point, in pixels from the top left. */
export function project(camera: OrthographicCamera, point: Vector3, { width, height }: Size) {
  const { x, y } = point.clone().project(camera);
  return { x: ((x + 1) / 2) * width, y: ((1 - y) / 2) * height };
}
