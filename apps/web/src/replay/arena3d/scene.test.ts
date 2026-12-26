import {
  arena1,
  facingSchema,
  GRID_SIZE,
  type Facing,
  type MatchState,
} from '@bot-arena/contracts';
import { matchFixtures } from '@bot-arena/contracts/fixtures';
import { Mesh, type BufferGeometry, type Material, type Vector3Like } from 'three';
import { expect, it } from 'vitest';
import { at } from '../testMatch.ts';
import { fit, project } from './camera.ts';
import { placeOf } from './place.ts';
import { readArena } from './readArena.ts';
import { named, solids, testArena, token as valueOf } from './testArena.ts';

const token = (name: string) => valueOf(`--color-${name}`).trim();
const read = ({ scene, camera }: ReturnType<typeof testArena>) => readArena(scene, camera, token);

for (const [name, { log }] of Object.entries(matchFixtures)) {
  it(`has every logged state of ${name}, in any order`, () => {
    const arena = testArena();
    const states = [log.initialState, ...log.turns.map(({ state }) => state)];
    const mixed = states.map((_, turn) => states[(turn * 7) % states.length] ?? log.initialState);
    for (const state of [...states, ...states.toReversed(), ...mixed]) {
      arena.show(state);
      expect(read(arena).state).toEqual(state);
    }
  });
}

/** States that a match may not have, from a small generator that always gives the same ones. */
function* randomStates(count: number): Generator<MatchState> {
  let seed = 23;
  const next = (limit: number) => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed % limit;
  };
  const cell = () => ({ x: next(GRID_SIZE), y: next(GRID_SIZE) });
  const bot = () => {
    const { x, y } = cell();
    return at(x, y, facingSchema.options[next(4)], next(4));
  };
  for (let index = 0; index < count; index += 1) {
    yield {
      bots: [
        { id: 'A', ...bot() },
        { id: 'B', ...bot() },
      ],
      pickups: Array.from({ length: next(5) }, cell),
    };
  }
}

it('shows any other state too, with the yellow triangle and the pink block on either side', () => {
  for (const yellow of ['A', 'B'] as const) {
    const arena = testArena(yellow);
    for (const state of randomStates(300)) {
      arena.show(state);
      const { state: shown, walls, bots } = read(arena);
      expect(shown).toEqual(state);
      expect(walls).toEqual(arena1.walls);
      bots.forEach(({ cornersInFront, barColors }, index) => {
        const isYellow = (yellow === 'A') === (index === 0);
        expect(cornersInFront).toBe(isYellow ? 1 : 2);
        const health = state.bots[index]?.health ?? 0;
        const color = token(isYellow ? 'you' : 'opponent');
        const bars = [0, 1, 2].map((bar) => (bar < health ? color : token('background')));
        expect(barColors).toEqual(bars);
      });
    }
  }
});

it('makes a destroyed bot an outline, and a whole one again when the replay goes back', () => {
  const arena = testArena();
  const look = (health: number) => {
    arena.show({
      bots: [
        { id: 'A', ...at(1, 1, 'north', health) },
        { id: 'B', ...at(5, 5, 'north', health) },
      ],
      pickups: [],
    });
    return ['bot-A', 'bot-B'].map((name) => {
      const [body] = solids(named(named(arena.scene, name), 'body'));
      const { uniforms } = body?.material as unknown as {
        uniforms: Record<string, { value: { getHexString: () => string } }>;
      };
      return ['up', 'left', 'right'].map((side) => `#${uniforms[side]?.value.getHexString()}`);
    });
  };
  const [you, block] = [
    ['you', 'you-shade', 'you-shade'].map(token),
    ['opponent-top', 'opponent-left', 'opponent-right'].map(token),
  ];
  const outline = ['arena-floor', 'arena-floor', 'arena-floor'].map(token);
  expect(look(1)).toEqual([you, block]);
  expect(look(0)).toEqual([outline, outline]);
  expect(look(3)).toEqual([you, block]);
});

const SIZES = [
  { width: 1180, height: 660 },
  { width: 796, height: 380 },
  { width: 640, height: 320 },
  { width: 360, height: 388 },
  { width: 300, height: 900 },
];

it('is seen as in the design, and wholly, in a place of any size', () => {
  const { camera, scene, show } = testArena();
  const corners = [0, GRID_SIZE - 1].flatMap((x) => [0, GRID_SIZE - 1].map((y) => ({ x, y })));
  for (const size of SIZES) {
    const cell = fit(camera, size);
    const where = (point: Vector3Like) => {
      const { x, y } = project(camera, placeOf({ x: 0, y: 0 }).copy(point), size);
      return { x, y };
    };
    // A cell is 80 wide and 50 high there, with north at the top right.
    const unit = (cell * Math.SQRT2) / 80;
    const origin = where(placeOf({ x: 0, y: 0 }));
    for (const { x, y } of [...arena1.walls, ...corners]) {
      const seen = where(placeOf({ x, y }));
      expect(seen.x - origin.x).toBeCloseTo((x - y) * 40 * unit, 6);
      expect(seen.y - origin.y).toBeCloseTo((x + y) * 25 * unit, 6);
    }
    for (const [index, corner] of corners.entries()) {
      const facing = facingSchema.options[index] as Facing;
      const other = corners[(index + 1) % 4] ?? corner;
      show({
        bots: [
          { id: 'A', ...at(corner.x, corner.y, facing) },
          { id: 'B', ...at(other.x, other.y, facing) },
        ],
        pickups: [],
      });
      for (const { geometry, matrixWorld } of solids(scene)) {
        const position = geometry.getAttribute('position');
        for (let vertex = 0; vertex < position.count; vertex += 1) {
          const at3d = placeOf(corner).fromBufferAttribute(position, vertex);
          const { x, y } = where(at3d.applyMatrix4(matrixWorld));
          expect(x).toBeGreaterThan(0);
          expect(x).toBeLessThan(size.width);
          // A name has to fit above.
          expect(y).toBeGreaterThan(28);
          expect(y).toBeLessThan(size.height);
        }
      }
    }
  }
});

it('makes health at least 4 pixels high in a small arena, and never puts it over its bot', () => {
  const { scene, camera, show, setCell } = testArena();
  show({
    bots: [
      { id: 'A', ...at(5, 5) },
      { id: 'B', ...at(7, 5) },
    ],
    pickups: [],
  });
  for (const width of [360, 390, 640, 1020, 1600]) {
    const stage = { width, height: width / 2 };
    const cell = fit(camera, stage);
    setCell(cell);
    const { bots } = readArena(scene, camera, valueOf);
    for (const { outlines } of bots) {
      // From -1 to 1. The dark plate behind the bars is half as high again as they are.
      const plate = ((outlines.health.top - outlines.health.bottom) / 2) * stage.height;
      expect(plate / 1.5).toBeGreaterThan(Math.max(3.99, 0.119 * cell));
    }
    const [a] = bots;
    if (!a) throw new Error('There is no bot.');
    const bottom = ((a.outlines.health.bottom - a.screen.y) / 2) * stage.height;
    // As far over the bot as in a big arena.
    expect(bottom / cell).toBeGreaterThan(0.85);
  }
});

it('frees every shape and material, also those that weren’t on the screen', () => {
  const arena = testArena();
  const parts = new Set<object>();
  const freed = new Set<object>();
  const collect = (health: number) => {
    const bot = at(1, 1, 'north', health);
    arena.show({
      bots: [
        { id: 'A', ...bot },
        { id: 'B', ...bot },
      ],
      pickups: [],
    });
    arena.scene.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      const { geometry, material } = object as Mesh<BufferGeometry, Material>;
      for (const part of [geometry, material]) {
        if (parts.has(part)) continue;
        parts.add(part);
        (part as BufferGeometry).addEventListener('dispose', () => freed.add(part));
      }
    });
  };
  collect(0);
  collect(3);
  expect(parts.size).toBeGreaterThan(30);
  arena.dispose();
  expect(freed).toEqual(parts);
});
