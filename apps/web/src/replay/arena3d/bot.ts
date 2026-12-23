import { MAX_HEALTH, type MatchState } from '@bot-arena/contracts';
import {
  Group,
  Mesh,
  PlaneGeometry,
  type BufferGeometry,
  type Material,
  type Quaternion,
} from 'three';
import { angleOf } from '../grid.ts';
import type { Kit } from './kit.ts';
import { placeOf } from './place.ts';
import { arrow, block, BLOCK_HEIGHT, tile, triangle, TRIANGLE_HEIGHT } from './shapes.ts';

/** A bot's health floats over it, as a row of bars. */
export const HEALTH = { height: 1.38, bar: 0.18, tall: 0.14, gap: 0.09 };

/**
 * A bot, and a function that shows it as the log has it. `yellow` is the viewer's own, or the first
 * one. The bars of its health face the camera.
 */
export function createBot(kit: Kit, isYellow: boolean, toCamera: Quaternion) {
  const color = isYellow ? 'you' : 'opponent';
  const looks = {
    alive: {
      body: isYellow
        ? kit.solid('you', 'you-shade', 'you-shade')
        : kit.solid('opponent-top', 'opponent-left', 'opponent-right'),
      edges: kit.ink(isYellow ? 'you-line' : 'opponent-line'),
      arrow: kit.flat('text-on-main'),
    },
    // Only an outline, as on the 2D grid.
    destroyed: {
      body: kit.solid('arena-floor', 'arena-floor', 'arena-floor'),
      edges: kit.ink(color, 0.05, true),
      arrow: kit.flat(color),
    },
  };

  const turning = new Group();
  const shape = kit.own(isYellow ? triangle() : block());
  const body = new Mesh<BufferGeometry, Material>(shape, looks.alive.body);
  body.name = 'body';
  const edges = kit.lines(kit.edgesOf(shape), looks.alive.edges);
  const front = new Mesh<BufferGeometry, Material>(
    kit.own(arrow(isYellow ? TRIANGLE_HEIGHT : BLOCK_HEIGHT)),
    looks.alive.arrow,
  );
  front.name = 'arrow';
  turning.add(body, edges, front);

  const health = new Group();
  health.name = 'health';
  health.position.y = HEALTH.height;
  health.quaternion.copy(toCamera);
  const [full, empty] = [kit.flat(color), kit.flat('background')];
  const barShape = kit.own(new PlaneGeometry(HEALTH.bar, HEALTH.tall));
  const [barEdges, barInk] = [kit.edgesOf(barShape), kit.ink(color)];
  const bars = Array.from({ length: MAX_HEALTH }, (_, index) => {
    const bar = new Mesh<BufferGeometry, Material>(barShape, full);
    bar.position.x = (index - (MAX_HEALTH - 1) / 2) * (HEALTH.bar + HEALTH.gap);
    bar.add(kit.lines(barEdges, barInk));
    return bar;
  });
  health.add(...bars);

  const cell = kit.own(tile(0.92).translate(0, 0.012, 0));
  const group = new Group();
  group.add(
    turning,
    health,
    new Mesh(cell, kit.glow(color)),
    kit.lines(kit.edgesOf(cell), kit.ink(color)),
  );

  const show = ({ x, y, facing, health: left }: MatchState['bots'][number]) => {
    group.position.copy(placeOf({ x, y }));
    turning.rotation.y = (-angleOf(facing) * Math.PI) / 180;
    const look = left > 0 ? looks.alive : looks.destroyed;
    body.material = look.body;
    edges.material = look.edges;
    front.material = look.arrow;
    bars.forEach((bar, index) => {
      bar.material = index < left ? full : empty;
    });
  };
  return { group, show };
}
