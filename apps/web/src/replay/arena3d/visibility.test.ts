import { arena1, facingSchema, GRID_SIZE, type BotId, type Cell } from '@bot-arena/contracts';
import { Raycaster, Vector3, type Mesh, type Object3D } from 'three';
import { expect, it } from 'vitest';
import { otherBot } from '../turnView.ts';
import { at } from '../testMatch.ts';
import type { Angle } from '../cameraModel.ts';
import { placeOf } from './place.ts';
import { named, ORBITS, solids, testArena } from './testArena.ts';

/*
 * How much of each bot can be seen, for every place, facing and place of the other bot. Points on
 * the screen around a bot are followed from the camera into the real scene. What hides a bot there
 * is a wall or the other bot, so each is measured once and then combined for every pair of cells.
 */

const steps = (from: number, to: number) =>
  Array.from({ length: Math.round((to - from) / 0.04) + 1 }, (_, index) => from + index * 0.04);
const facings = facingSchema.options;
const middle = { x: 5, y: 5 };
/** Bots further apart than this can't hide each other. */
const REACH = 3;
const PARTS = ['body', 'arrow', 'health'];

const isWall = ({ x, y }: Cell) => arena1.walls.some((wall) => wall.x === x && wall.y === y);
const isOpen = (cell: Cell) =>
  [cell.x, cell.y].every((place) => place >= 0 && place < GRID_SIZE) && !isWall(cell);
const cells = Array.from({ length: GRID_SIZE ** 2 }, (_, index) => ({
  x: index % GRID_SIZE,
  y: Math.floor(index / GRID_SIZE),
}));
const near = cells
  .map(({ x, y }) => ({ x: x - REACH, y: y - REACH }))
  .filter(({ x, y }) => x <= REACH && y <= REACH);

const raycaster = new Raycaster();
interface Look {
  /** For each point around a cell, how far away the first of the things there is. */
  far: Float64Array;
  /** Which of `PARTS` that is, or -1 for none. */
  part: number[];
}
/** What share of each part is in front of everything in `hiding`. */
function shares({ far, part }: Look, hiding: Look[]): number[] {
  const [all, seen] = [new Uint16Array(PARTS.length), new Uint16Array(PARTS.length)];
  part.forEach((index, point) => {
    if (index < 0) return;
    all[index] = (all[index] ?? 0) + 1;
    const isHidden = hiding.some((other) => (other.far[point] ?? 0) < (far[point] ?? 0));
    if (!isHidden) seen[index] = (seen[index] ?? 0) + 1;
  });
  return Array.from(seen, (count, index) => count / (all[index] ?? 0));
}

const key = (bot: BotId, facing: number, { x, y }: Cell) => `${bot} ${facing} ${x} ${y}`;

const nameOf = (angle?: Angle) =>
  angle ? `${angle.turn.toFixed(1)} around and ${angle.tilt.toFixed(1)} up` : 'overhead';

/** The arena from overhead or from an angle of orbit, and what can be seen there. */
function look3D(angle?: Angle) {
  const arena = testArena();
  if (angle) arena.orbit(angle);
  const { camera, scene, show } = arena;
  const [right, up, toCamera] = [0, 1, 2].map((axis) =>
    new Vector3().setFromMatrixColumn(camera.matrixWorld, axis),
  ) as [Vector3, Vector3, Vector3];
  /** Around the middle of a cell on the screen, in cells. */
  const points = steps(-0.7, 0.7).flatMap((across) =>
    steps(-0.5, 1.3).map((high) =>
      new Vector3()
        .addScaledVector(right, across)
        .addScaledVector(up, high)
        .addScaledVector(toCamera, 30),
    ),
  );
  /** For each point around a cell, how far away the first of the things is, and which one it is. */
  function look(cell: Cell, things: Object3D[]) {
    const meshes: Mesh[] = things.flatMap(solids);
    const center = placeOf(cell);
    const found = points.map((point) => {
      raycaster.set(center.clone().add(point), toCamera.clone().negate());
      return raycaster.intersectObjects(meshes, false)[0];
    });
    return {
      far: Float64Array.from(found, (hit) => hit?.distance ?? Infinity),
      part: found.map((hit) => {
        if (!hit) return -1;
        const index = PARTS.indexOf(hit.object.name);
        return index < 0 ? PARTS.length - 1 : index;
      }),
    };
  }

  const place = (facing: number) => {
    const bot = at(middle.x, middle.y, facings[facing]);
    show({
      bots: [
        { id: 'A', ...bot },
        { id: 'B', ...bot },
      ],
      pickups: [middle],
    });
  };
  const bots: Record<BotId, Object3D> = { A: named(scene, 'bot-A'), B: named(scene, 'bot-B') };
  return { scene, bots, look, place };
}

/** The share of a body that can be seen at least, which is less if a wall or a bot is right in front. */
for (const [angle, body] of [
  [undefined, 0.45],
  [ORBITS[0], 0.38],
  [ORBITS[1], 0.38],
] as const) {
  it(`shows enough of both bots and all of their arrows, wherever they are, from ${nameOf(angle)}`, () => {
    const { scene, bots, look, place } = look3D(angle);
    // In orbit, health makes way for the other bot. `orbit.test.ts` has that.
    const hiding = (bot: BotId) => [angle ? named(bots[bot], 'body') : bots[bot]];
    place(0);
    const walls = scene.children.filter(({ name }) => name === 'wall');
    expect(walls).toHaveLength(arena1.walls.length);
    const behind = new Map(cells.filter(isOpen).map((cell) => [cell, look(cell, walls)]));
    const [alone, beside] = [new Map<string, Look>(), new Map<string, Look>()];
    for (const [facing] of facings.entries()) {
      place(facing);
      for (const bot of ['A', 'B'] as const) {
        const own = look(middle, [bots[bot]]);
        // Each part is there at all, in a size that these points can measure.
        for (const [index] of PARTS.entries()) {
          expect(own.part.filter((part) => part === index).length).toBeGreaterThan(25);
        }
        alone.set(key(bot, facing, middle), own);
        for (const from of near) {
          const cell = { x: middle.x - from.x, y: middle.y - from.y };
          beside.set(key(bot, facing, from), look(cell, hiding(bot)));
        }
      }
    }

    const least = PARTS.map(() => ({ share: 1, where: '' }));
    let pairs = 0;
    for (const [cell, wallsThere] of behind) {
      for (const from of near) {
        const other = { x: cell.x + from.x, y: cell.y + from.y };
        if (!isOpen(other) || (from.x === 0 && from.y === 0)) continue;
        for (const [id, own] of alone) {
          const bot = id.startsWith('A') ? 'A' : 'B';
          for (const [facing, name] of facings.entries()) {
            pairs += 1;
            const inFront = beside.get(key(otherBot(bot), facing, from));
            if (!inFront) throw new Error('It was not measured.');
            shares(own, [wallsThere, inFront]).forEach((share, part) => {
              const where = `${id} at ${cell.x},${cell.y}, other ${name} at ${other.x},${other.y}`;
              if (share < (least[part]?.share ?? 0)) least[part] = { share, where };
            });
          }
        }
      }
    }
    expect(pairs).toBeGreaterThan(100_000);
    const [seen, arrow, health] = least;
    expect(seen?.share, seen?.where).toBeGreaterThan(body);
    expect(arrow?.share, arrow?.where).toBe(1);
    expect(health?.share, health?.where).toBe(1);
  });
}

it('shows most of the energy behind a wall and beside a bot', () => {
  const { scene, bots, look, place } = look3D();
  place(0);
  const gem = look(middle, [named(scene, 'pickup')]);
  const walls = scene.children.filter(({ name }) => name === 'wall');
  const hiding = cells.filter(isOpen).map((cell) => look(cell, walls));
  for (const [facing] of facings.entries()) {
    place(facing);
    for (const from of near.filter(({ x, y }) => x !== 0 || y !== 0)) {
      const cell = { x: middle.x - from.x, y: middle.y - from.y };
      hiding.push(look(cell, [bots.A]), look(cell, [bots.B]));
    }
  }
  // The gem is one part without a name, which counts as the last one.
  const least = Math.min(...hiding.map((other) => shares(gem, [other]).at(-1) ?? 0));
  expect(least).toBeGreaterThan(0.6);
});
