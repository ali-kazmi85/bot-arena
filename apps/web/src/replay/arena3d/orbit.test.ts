import { facingSchema } from '@bot-arena/contracts';
import { matchFixtures } from '@bot-arena/contracts/fixtures';
import { Box3, Mesh, Quaternion, Vector3, type Object3D } from 'three';
import { expect, it } from 'vitest';
import { HIGHEST, OVERHEAD } from '../cameraModel.ts';
import { STEP } from '../grid.ts';
import { stateAt } from '../openReplay.ts';
import { pictureOf } from '../picture.ts';
import { at } from '../testMatch.ts';
import { turnView } from '../turnView.ts';
import { phaseOf } from '../viewer.ts';
import { linesOf, readArena } from './readArena.ts';
import { named, ORBITS, testArena, token } from './testArena.ts';

/*
 * What was made for the overhead camera, from all around. `labels.test.ts`, `visibility.test.ts` and
 * `effects.test.ts` have the names, the bots and the size of the effects from other angles.
 */

const arena = testArena();
/** Across the screen and up, in cells. */
const onScreen = (point: Vector3) => {
  const [right, up] = [0, 1].map((axis) =>
    point.dot(new Vector3().setFromMatrixColumn(arena.camera.matrixWorld, axis)),
  );
  return { x: right ?? 0, y: up ?? 0 };
};
const middleOf = (object: Object3D) =>
  onScreen(new Box3().setFromObject(object).getCenter(new Vector3()));

/** Points all over an arrow, on the screen. */
function pointsOn(arrow: Object3D) {
  if (!(arrow instanceof Mesh)) throw new Error('This has no shape.');
  const { geometry, matrixWorld } = arrow as Mesh;
  const position = geometry.getAttribute('position');
  const corner = (index: number) =>
    new Vector3().fromBufferAttribute(position, index).applyMatrix4(matrixWorld);
  return Array.from({ length: position.count / 3 }, (_, index) => {
    const [a, b, c] = [corner(3 * index), corner(3 * index + 1), corner(3 * index + 2)];
    return [0, 0.25, 0.5, 0.75, 1].flatMap((one) =>
      [0, 0.25, 0.5, 0.75, 1]
        .filter((two) => one + two <= 1)
        .map((two) => {
          const point = a.clone().multiplyScalar(1 - one - two);
          return onScreen(point.addScaledVector(b, one).addScaledVector(c, two));
        }),
    );
  }).flat();
}

const around = Array.from({ length: 24 }, (_, step) => (step * Math.PI) / 12);

it('never puts health over an arrow or other health, with the bots side by side', () => {
  const wrong: string[] = [];
  for (const turn of around) {
    for (const tilt of [OVERHEAD.tilt, 0.9, HIGHEST]) {
      arena.orbit({ turn, tilt });
      for (const beside of [...Object.values(STEP), { x: 1, y: 1 }, { x: -1, y: 1 }]) {
        for (const facing of facingSchema.options) {
          arena.show({
            bots: [
              { id: 'A', ...at(5, 5, facing) },
              { id: 'B', ...at(5 + beside.x, 5 + beside.y, facing) },
            ],
            pickups: [],
          });
          const [a, b] = ['bot-A', 'bot-B'].map((name) => {
            const bot = named(arena.scene, name);
            const health = middleOf(named(bot, 'health'));
            return { health, points: pointsOn(named(bot, 'arrow')) };
          });
          if (!a || !b) throw new Error('There are two bots.');
          const where = [turn, tilt, beside.x, beside.y, facing].join(' ');
          const isApart =
            Math.abs(a.health.x - b.health.x) > 0.78 || Math.abs(a.health.y - b.health.y) > 0.18;
          if (!isApart) wrong.push(`health ${where}`);
          for (const { health } of [a, b]) {
            // The bars are 0.72 wide and 0.12 high.
            const hidden = [...a.points, ...b.points].filter(
              ({ x, y }) => Math.abs(x - health.x) < 0.36 && Math.abs(y - health.y) < 0.06,
            );
            if (hidden.length > 0) wrong.push(`arrow ${where}`);
          }
        }
      }
    }
  }
  expect(wrong.slice(0, 5).concat(String(wrong.length))).toEqual(['0']);
});

it('keeps health above its bot and close to it, from everywhere', () => {
  for (const turn of around) {
    for (const tilt of [OVERHEAD.tilt, HIGHEST]) {
      arena.orbit({ turn, tilt });
      for (const { x, y } of Object.values(STEP)) {
        arena.show({
          bots: [
            { id: 'A', ...at(5, 5) },
            { id: 'B', ...at(5 + x, 5 + y) },
          ],
          pickups: [],
        });
        for (const name of ['bot-A', 'bot-B']) {
          const bot = named(arena.scene, name);
          const from = onScreen(bot.getWorldPosition(new Vector3()));
          const health = middleOf(named(bot, 'health'));
          expect(health.y - from.y).toBeCloseTo(1.33 * Math.cos(OVERHEAD.tilt), 5);
          expect(Math.abs(health.x - from.x)).toBeLessThan(0.75);
        }
      }
    }
  }
});

it('turns health, the rays of a hit and rising energy to the camera, wherever it is', () => {
  const { log } = matchFixtures['full-match'];
  const turn = log.turns.findIndex(({ events }) => events.some(({ type }) => type === 'hit')) + 1;
  const view = turnView({ log, traces: {} }, turn);
  const cell = { x: 3, y: 3 };
  const effects = [...view.effects, { type: 'pickup' as const, bot: 'A' as const, cell }];
  for (const angle of ORBITS) {
    arena.orbit(angle);
    arena.draw(pictureOf({ ...view, effects }, phaseOf(1, 1)));
    for (const name of ['health', 'hit', 'energy']) {
      const thing = named(arena.scene, name);
      expect(
        thing.getWorldQuaternion(new Quaternion()).angleTo(arena.camera.quaternion),
      ).toBeCloseTo(0);
    }
  }
});

it('shows two shots beside each other, and energy on the side that is free', () => {
  const [a, b] = [
    { x: 5, y: 5 },
    { x: 6, y: 5 },
  ];
  const bots = {
    bots: [
      { id: 'A' as const, ...at(a.x, a.y, 'east') },
      { id: 'B' as const, ...at(b.x, b.y, 'west') },
    ] satisfies [unknown, unknown],
    pickups: [],
  };
  const shot = (bot: 'A' | 'B') => ({
    type: 'shot' as const,
    bot,
    from: bot === 'A' ? a : b,
    to: bot === 'A' ? b : a,
    facing: bot === 'A' ? ('east' as const) : ('west' as const),
    isHit: true,
  });
  const view = {
    before: bots,
    after: bots,
    effects: [shot('A'), shot('B'), { type: 'pickup' as const, bot: 'A' as const, cell: a }],
    sensors: [],
  };
  const sides = new Set<number>();
  for (const turn of around) {
    for (const tilt of [OVERHEAD.tilt, HIGHEST]) {
      arena.orbit({ turn, tilt });
      arena.draw(pictureOf(view, phaseOf(1, 1)));
      const beams = named(arena.scene, 'effects').children.filter(({ name }) => name === 'shot');
      const [first, second] = beams.map((beam) => {
        const [[from, to] = []] = linesOf(named(beam, 'tone'));
        if (!from || !to) throw new Error('The shot has no beam.');
        return [onScreen(from), onScreen(to)] as const;
      });
      if (!first || !second) throw new Error('There are two shots.');
      const [from, to] = first;
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      const [other] = second;
      const apart =
        Math.abs((to.x - from.x) * (other.y - from.y) - (to.y - from.y) * (other.x - from.x)) /
        length;
      // A beam's dark edge is 0.095 from its middle, so this shows the other one's color and light.
      expect(apart).toBeGreaterThan(0.11);

      const gem = middleOf(named(arena.scene, 'gem')).x;
      const [botA, botB] = ['bot-A', 'bot-B'].map(
        (name) => onScreen(named(arena.scene, name).getWorldPosition(new Vector3())).x,
      ) as [number, number];
      expect(Math.abs(gem - botA)).toBeCloseTo(0.78);
      expect(Math.abs(gem - botB)).toBeGreaterThan(0.77);
      sides.add(Math.sign(gem - botA));
    }
  }
  expect(sides.size).toBe(2);
});

it('shows exactly the logged states and effects from any angle', () => {
  const color = (name: string) => token(`--color-${name}`).trim();
  const { log, traces } = matchFixtures['full-match'];
  const straight = testArena();
  for (let turn = 0; turn <= log.turns.length; turn += 1) {
    const angle = ORBITS[turn % ORBITS.length];
    if (angle) arena.orbit(angle);
    const picture = pictureOf(turnView({ log, traces }, turn), phaseOf((turn % 4) / 3, 1));
    const [seen, usual] = [arena, straight].map(({ draw, scene, camera }) => {
      draw(picture);
      const { state, effects } = readArena(scene, camera, color);
      // Where energy rises depends on the angle.
      return { state, effects: { ...effects, energy: effects.energy.length } };
    });
    expect(seen).toEqual(usual);
    if (turn % 4 === 3) expect(seen?.state).toEqual(stateAt(log, turn));
  }
});
