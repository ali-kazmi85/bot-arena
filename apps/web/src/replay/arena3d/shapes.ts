import {
  BoxGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  OctahedronGeometry,
  PlaneGeometry,
} from 'three';

/*
 * The simple shapes of the arena, with heights read from the design. A cell is 1 wide, and a bot
 * stands on the origin and faces north, which is towards negative z.
 */

export const BLOCK_HEIGHT = 0.8;
export const TRIANGLE_HEIGHT = 0.62;
/** How thick the floor is. */
export const FLOOR = 0.45;

type Point = readonly [x: number, y: number, z: number];

/** Flat faces from triangles, whose corners go counterclockwise as seen from outside. */
function faceted(...corners: Point[]): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(corners.flat(), 3));
  geometry.computeVertexNormals();
  return geometry;
}

const box = (side: number, height: number) =>
  new BoxGeometry(side, height, side).translate(0, height / 2, 0);

export const wall = () => box(0.95, 0.68);
export const block = () => box(0.69, BLOCK_HEIGHT);
export const slab = (side: number) => box(side, FLOOR).translate(0, -FLOOR, 0);
/** With its corners to the sides of the screen, so that it looks like the design's diamond. */
export const gem = () => new OctahedronGeometry(0.31).rotateY(Math.PI / 4).scale(1, 1.6, 1);
/** A square that lies on the floor. */
export const tile = (side: number) => new PlaneGeometry(side, side).rotateX(-Math.PI / 2);

/** The 2D grid's triangle, standing up. */
export function triangle(): BufferGeometry {
  const front: Point = [0, TRIANGLE_HEIGHT, -0.5];
  const left: Point = [-0.43, TRIANGLE_HEIGHT, 0.34];
  const right: Point = [0.43, TRIANGLE_HEIGHT, 0.34];
  const side = (a: Point, b: Point): Point[] => {
    const belowA: Point = [a[0], 0, a[2]];
    const belowB: Point = [b[0], 0, b[2]];
    return [a, belowA, belowB, a, belowB, b];
  };
  return faceted(
    ...[front, left, right],
    ...side(front, left),
    ...side(left, right),
    ...side(right, front),
  );
}

/** The arrow on top of a bot, which shows where its front is. A shot starts in front of it. */
export function arrow(height: number): BufferGeometry {
  const y = height + 0.01;
  const tip: Point = [0, y, -0.21];
  const inside: Point = [0, y, 0.18];
  return faceted(
    ...([tip, [-0.19, y, 0.29], inside] as Point[]),
    ...([tip, inside, [0.19, y, 0.29]] as Point[]),
  );
}
