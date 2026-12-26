import type { BotId, Cell } from '@bot-arena/contracts';
import { CircleGeometry, Group, Mesh, PlaneGeometry, type Object3D, type Quaternion } from 'three';
import { angleOf } from '../grid.ts';
import {
  RADAR_RADII,
  RADAR_REACH,
  type DrawnEffect,
  type DrawnSensor,
  type Picture,
} from '../picture.ts';
import type { Aside } from './aside.ts';
import type { Kit } from './kit.ts';
import { LAYERS } from './layers.ts';
import { placeOf } from './place.ts';
import { BLOCK_HEIGHT, tile } from './shapes.ts';

/*
 * The effects of docs/design/08-design-system.png, standing in the arena. What there is, where and
 * when comes from `pictureOf`, as on the 2D grid. The sizes here are only about how it looks.
 */

/** Just over the walls and the bots, so that none of them hides what happens beside it. */
const HIGH = BLOCK_HEIGHT + 0.04;
/** The middle of a bot. */
export const MIDDLE = 0.4;
/** How much wider than an effect its dark edge is. */
const EDGE = 0.08;

type Drawn<T extends (DrawnEffect | DrawnSensor)['type']> = Extract<
  DrawnEffect | DrawnSensor,
  { type: T }
>;

interface Thing<T> {
  object: Object3D;
  place: (what: T) => void;
}

const turnTo = (facing: Parameters<typeof angleOf>[0]) => (-angleOf(facing) * Math.PI) / 180;

/** An arc on the north side, as pairs of points. */
function arc(radius: number) {
  const steps = 12;
  const at = (step: number) => {
    const angle = RADAR_REACH * ((2 * step) / steps - 1);
    return [radius * Math.sin(angle), 0, -radius * Math.cos(angle)];
  };
  return Array.from({ length: steps }, (_, step) => [...at(step), ...at(step + 1)]).flat();
}

/** Eight rays around a bot, facing the camera. Each is from its body outwards, past its health. */
const RAYS = [
  [0.45, 0.62, 0.62, 0.85],
  [0.62, 0.17, 0.9, 0.25],
  [0.6, -0.25, 0.86, -0.36],
  [0.25, -0.62, 0.35, -0.86],
].flatMap(([x = 0, y = 0, farX = 0, farY = 0]) =>
  [1, -1].flatMap((side) => [side * x, y, 0, side * farX, farY, 0]),
);
/** From the pickup's gem down to where it was. */
const ARROW = [0, -0.5, 0, 0, -0.1, 0, -0.13, -0.23, 0, 0, -0.1, 0, 0.13, -0.23, 0, 0, -0.1, 0];

export function createEffects(kit: Kit, yellow: BotId, toCamera: Quaternion) {
  const group = new Group();
  group.name = 'effects';

  /** Things of one kind. They are used again and again, and there are more only if it takes more. */
  function pool<T>(create: () => Thing<T>) {
    const all: Thing<T>[] = [];
    const add = () => {
      const thing = create();
      all.push(thing);
      group.add(thing.object);
      return thing;
    };
    add();
    return (shown: T[]) => {
      shown.forEach((what, index) => {
        (all[index] ?? add()).place(what);
      });
      all.forEach(({ object }, index) => {
        object.visible = index < shown.length;
      });
    };
  }
  /** `parts` are drawn in this order, also over the earlier parts of others in the layer. */
  const make = (name: string, layer: number, ...parts: Object3D[]) => {
    const object = new Group();
    object.name = name;
    object.renderOrder = layer;
    parts.forEach((part, order) => {
      part.renderOrder = order;
    });
    return object.add(...parts);
  };
  const inksOf = (width: number, edge: number, mark = kit.mark) => ({
    /** A dark edge around the lines, which makes them stand out from anything. */
    dark: mark('background', width + edge),
    you: mark('you', width),
    opponent: mark('opponent', width),
  });
  const toneOf = (bot: BotId) => (bot === yellow ? 'you' : 'opponent');

  /** Under the beam, so that it's clear which cells it's over. */
  const beamLight = kit.own(
    new PlaneGeometry(0.3, 1).rotateX(-Math.PI / 2).translate(0, 0.016 - HIGH, -0.5),
  );
  const lights = { you: kit.glow('you'), opponent: kit.glow('opponent') };
  const beamShape = kit.lineShape([0, 0, 0, 0, 0, -1]);
  const [beamInks, coreInk] = [inksOf(0.15, EDGE / 2), kit.mark('beam', 0.06)];
  const shots = pool<Drawn<'shot'>>(() => {
    const beam = kit.line(beamShape, beamInks.you);
    beam.name = 'tone';
    const [dark, core] = [kit.line(beamShape, beamInks.dark), kit.line(beamShape, coreInk)];
    const light = new Mesh(beamLight, lights.you);
    const object = make('shot', LAYERS.effects, light, dark, beam, core);
    return {
      object,
      place: ({ by, from, facing, length }) => {
        object.position.copy(placeOf(from, HIGH));
        object.rotation.y = turnTo(facing);
        object.scale.z = length;
        beam.material = beamInks[toneOf(by)];
        light.material = lights[toneOf(by)];
      },
    };
  });

  const [rayShape, rayInks] = [kit.lineShape(RAYS), inksOf(0.09, EDGE, kit.markUnder)];
  const hits = pool<Drawn<'hit'>>(() => {
    const rays = kit.line(rayShape, rayInks.you);
    rays.name = 'tone';
    const object = make('hit', LAYERS.hits, kit.line(rayShape, rayInks.dark), rays);
    return {
      object,
      place: ({ by, at }) => {
        object.quaternion.copy(toCamera);
        object.position.copy(placeOf(at, MIDDLE));
        rays.material = rayInks[toneOf(by)];
      },
    };
  });

  const barShape = kit.lineShape([-0.46, 0, 0, 0.46, 0, 0]);
  const barInks = [kit.mark('background', 0.1 + EDGE), kit.mark('text', 0.1)];
  const bars = pool<Drawn<'move-failed'>>(() => {
    const parts = barInks.map((ink) => kit.line(barShape, ink));
    const object = make('move-failed', LAYERS.effects, ...parts);
    return {
      object,
      place: ({ at, facing }) => {
        object.position.copy(placeOf(at, HIGH));
        object.rotation.y = turnTo(facing);
      },
    };
  });

  const gemShape = kit.own(new CircleGeometry(0.24, 4).translate(0, 0.24, 0));
  const gemEdge = kit.lineShape(kit.edgesOf(gemShape));
  const gemBody = kit.paint('energy');
  const [gemDark, gemInk] = [kit.mark('background', EDGE), kit.mark('energy-line', 0.03)];
  const arrowShape = kit.lineShape(ARROW);
  const arrowInks = [kit.mark('background', 0.08 + EDGE), kit.mark('energy', 0.08)];
  const pickups = pool<Drawn<'pickup'> & { side: Aside['energy'] }>(() => {
    const arrow = arrowInks.map((ink) => kit.line(arrowShape, ink));
    const gem = new Mesh(gemShape, gemBody);
    gem.name = 'gem';
    const object = make(
      'energy',
      LAYERS.pickups,
      kit.line(gemEdge, gemDark),
      ...arrow,
      gem,
      kit.line(gemEdge, gemInk),
    );
    return {
      object,
      place: ({ cell, rise, side }) => {
        object.quaternion.copy(toCamera);
        object.position.copy(placeOf(cell, MIDDLE));
        object.translateX(0.78 * side);
        object.translateY(0.35 * rise - 0.1);
      },
    };
  });

  const lit = kit.own(tile(0.8).translate(0, 0.014, 0));
  const litEdge = kit.lineShape(kit.edgesOf(lit));
  const light = kit.flat('sensor', { over: 'arena-floor', share: 0.25 });
  const litInks = [kit.ink('sensor', 0.035, { depthWrite: false }), kit.hidden('sensor', 0.03)];
  const scans = pool<Cell>(() => {
    const edges = litInks.map((ink) => kit.line(litEdge, ink));
    const object = make('scan', LAYERS.sensors, new Mesh(lit, light), ...edges);
    return { object, place: (cell) => object.position.copy(placeOf(cell)) };
  });

  const [arcs, radarInk] = [RADAR_RADII.map(arc), kit.ink('sensor', 0.08, { depthWrite: false })];
  const arcShapes = arcs.map((points) => kit.lineShape(points));
  const radars = pool<Drawn<'radar'>>(() => {
    const parts = arcShapes.map((shape) => kit.line(shape, radarInk));
    const object = make('radar', LAYERS.sensors, ...parts);
    return {
      object,
      place: ({ from, side, count }) => {
        object.position.copy(placeOf(from, HIGH));
        object.rotation.y = turnTo(side);
        parts.forEach((part, index) => {
          part.visible = index < count;
        });
      },
    };
  });

  const show = (
    { effects, sensors }: Pick<Picture, 'effects' | 'sensors'>,
    asides: Record<BotId, Aside>,
  ) => {
    // Without any length, a beam has no direction either.
    shots(effects.filter((effect) => effect.type === 'shot').filter(({ length }) => length > 0));
    hits(effects.filter((effect) => effect.type === 'hit'));
    bars(effects.filter((effect) => effect.type === 'move-failed'));
    pickups(
      effects
        .filter((effect) => effect.type === 'pickup')
        .map((effect) => ({ ...effect, side: asides[effect.bot].energy })),
    );
    scans(sensors.flatMap((effect) => (effect.type === 'scan' ? effect.cells : [])));
    radars(sensors.filter((effect) => effect.type === 'radar'));
  };
  return { group, show };
}
