import {
  botIdSchema,
  GRID_SIZE,
  PICKUPS_PER_MATCH,
  type ArenaMap,
  type BotId,
} from '@bot-arena/contracts';
import { Group, Mesh, Scene, type Quaternion } from 'three';
import type { Picture } from '../picture.ts';
import { asideOf, NOT_ASIDE } from './aside.ts';
import { createBot } from './bot.ts';
import type { Colors } from './colors.ts';
import { createEffects } from './effects.ts';
import { createKit, type Kit } from './kit.ts';
import { LAYERS, setLayer } from './layers.ts';
import { placeOf } from './place.ts';
import { gem, slab, tile, wall } from './shapes.ts';

function createFloor(kit: Kit) {
  const body = kit.own(slab(GRID_SIZE));
  const top = kit.own(tile(GRID_SIZE).translate(0, 0.006, 0));
  const far = GRID_SIZE / 2;
  const between = Array.from({ length: GRID_SIZE - 1 }, (_, index) => index + 1 - far);
  const floor = new Group();
  floor.name = 'floor';
  floor.add(
    new Mesh(body, kit.solid('arena-floor', 'arena-side-left', 'arena-side-right')),
    kit.lines(kit.edgesOf(body), kit.ink('arena-side-line', 0.022)),
    kit.lines(
      between.flatMap((at) => [at, 0.004, -far, at, 0.004, far, -far, 0.004, at, far, 0.004, at]),
      kit.ink('arena-grid', 0.022),
    ),
    kit.lines(kit.edgesOf(top), kit.ink('sensor', 0.045)),
  );
  return floor;
}

function createWalls(kit: Kit, { walls }: ArenaMap) {
  const shape = kit.own(wall());
  const body = kit.solid('wall-top', 'wall-left', 'wall-right');
  const [edges, ink] = [kit.edgesOf(shape), kit.ink('wall-line')];
  return walls.map((cell) => {
    const block = new Group();
    block.name = 'wall';
    block.position.copy(placeOf(cell));
    block.add(new Mesh(shape, body), kit.lines(edges, ink));
    return block;
  });
}

function createPickups(kit: Kit) {
  const [shape, shadow] = [kit.own(gem()), kit.own(tile(0.6).translate(0, 0.01, 0))];
  const [body, light] = [kit.flat('energy'), kit.glow('energy')];
  const [edges, ink] = [kit.edgesOf(shape), kit.ink('energy-line')];
  return Array.from({ length: PICKUPS_PER_MATCH }, () => {
    const pickup = new Group();
    pickup.name = 'pickup';
    const floating = new Group();
    floating.position.y = 0.52;
    floating.add(new Mesh(shape, body), kit.lines(edges, ink));
    pickup.add(floating, new Mesh(shadow, light));
    setLayer(pickup, LAYERS.bots);
    return pickup;
  });
}

interface Options {
  map: ArenaMap;
  /** The bot that is the yellow triangle. The other is the pink block. */
  yellow: BotId;
  colors: Colors;
  /** The camera's rotation, for what has to face it. Read again for each picture. */
  toCamera: Quaternion;
}

export type ArenaScene = ReturnType<typeof createScene>;

/** The arena in three.js objects. It only has what a picture of the match says, and draws nothing. */
export function createScene({ map, yellow, colors, toCamera }: Options) {
  const kit = createKit(colors);
  const scene = new Scene();
  scene.background = colors.background;
  const pickups = createPickups(kit);
  scene.add(createFloor(kit), ...createWalls(kit, map), ...pickups);
  const bots = botIdSchema.options.map((id) => {
    const bot = createBot(kit, id === yellow, toCamera);
    bot.group.name = `bot-${id}`;
    scene.add(bot.group);
    return bot;
  });
  const effects = createEffects(kit, yellow, toCamera);
  scene.add(effects.group);

  /** `isOrbit` is whether the picture is for the orbit camera, which can be at any angle. */
  const show = (picture: Picture, isOrbit = false) => {
    const [a, b] = picture.bots;
    const asides = isOrbit
      ? { A: asideOf(a, b, toCamera), B: asideOf(b, a, toCamera) }
      : { A: NOT_ASIDE, B: NOT_ASIDE };
    picture.bots.forEach((bot, index) => bots[index]?.show(bot, asides[bot.id]));
    pickups.forEach((pickup, index) => {
      const cell = picture.pickups[index];
      pickup.visible = cell !== undefined;
      if (cell) pickup.position.copy(placeOf(cell));
    });
    effects.show(picture, asides);
    scene.updateMatrixWorld();
  };
  /** Keeps lines and health as big as they should be for a cell that is this many pixels wide. */
  const setCell = (pixels: number) => {
    kit.setCell(pixels);
    for (const bot of bots) bot.setCell(pixels);
  };
  return { scene, show, setCell, dispose: kit.dispose };
}
