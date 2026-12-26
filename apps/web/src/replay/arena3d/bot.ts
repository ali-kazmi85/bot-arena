import { MAX_HEALTH } from '@bot-arena/contracts';
import {
  Group,
  Mesh,
  PlaneGeometry,
  type BufferGeometry,
  type Material,
  type Quaternion,
} from 'three';
import { OVERHEAD } from '../cameraModel.ts';
import type { DrawnBot } from '../picture.ts';
import { NOT_ASIDE } from './aside.ts';
import { LAYERS, setLayer } from './layers.ts';
import { LINE, type Kit } from './kit.ts';
import { placeOf } from './place.ts';
import { arrow, block, BLOCK_HEIGHT, tile, triangle, TRIANGLE_HEIGHT } from './shapes.ts';

/**
 * A bot's health floats over it, as a row of bars. `height` is from the overhead camera. From others
 * it's as far up the screen from the bot, where it's never on the bot itself.
 */
const HEALTH = { height: 1.33, bar: 0.18, tall: 0.12, gap: 0.09 };
/** In pixels. In a small arena the bars are higher than that, so that they can still be told apart. */
const LOWEST = 4;

/**
 * A bot, and a function that puts it where it is at a moment. `yellow` is the viewer's own, or the first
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
      arrow: kit.flat('text-on-main', { isLate: true }),
    },
    // Only an outline, as on the 2D grid.
    destroyed: {
      body: kit.solid('arena-floor', 'arena-floor', 'arena-floor'),
      edges: kit.ink(color, 0.05, { dashed: true, dashSize: 0.12, gapSize: 0.08 }),
      arrow: kit.flat(color, { isLate: true }),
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
  // Only a group can be in a layer of its own.
  const pointing = new Group().add(front);
  turning.add(body, edges, pointing);

  const health = new Group();
  health.name = 'health';
  const [full, empty] = [kit.paint(color), kit.paint('background')];
  const barShape = kit.own(
    new PlaneGeometry(HEALTH.bar, HEALTH.tall).translate(0, HEALTH.tall / 2, 0),
  );
  const [barEdge, barInk] = [kit.lineShape(kit.edgesOf(barShape)), kit.mark(color, LINE)];
  const step = HEALTH.bar + HEALTH.gap;
  const bars = Array.from({ length: MAX_HEALTH }, (_, index) => {
    const bar = new Mesh<BufferGeometry, Material>(barShape, full);
    bar.name = 'bar';
    bar.position.x = (index - (MAX_HEALTH - 1) / 2) * step;
    return bar;
  });
  const barEdges = bars.map(({ position }) => {
    const edge = kit.line(barEdge, barInk);
    edge.position.copy(position);
    return edge;
  });
  // Keeps the bars apart from a bot behind them.
  const plate = new Mesh(
    kit.own(
      new PlaneGeometry(MAX_HEALTH * step - 0.03, HEALTH.tall + 0.06).translate(
        0,
        HEALTH.tall / 2,
        0,
      ),
    ),
    empty,
  );
  health.add(plate, ...bars, ...barEdges);

  const cell = kit.own(tile(0.92).translate(0, 0.012, 0));
  const group = new Group();
  group.add(
    turning,
    health,
    new Mesh(cell, kit.glow(color)),
    kit.lines(kit.edgesOf(cell), kit.ink(color)),
  );
  setLayer(group, LAYERS.bots);
  setLayer(pointing, LAYERS.arrows);
  // What happens around a bot doesn't hide it, and its parts are drawn as they're listed.
  health.renderOrder = LAYERS.health;
  health.children.forEach((part, order) => {
    part.renderOrder = order;
  });

  const [up, near] = [Math.cos(OVERHEAD.tilt), Math.sin(OVERHEAD.tilt)];
  const show = ({ x, y, angle, health: left }: DrawnBot, aside = NOT_ASIDE) => {
    group.position.copy(placeOf({ x, y }));
    health.quaternion.copy(toCamera);
    health.position
      .set(aside.health, HEALTH.height * up - HEALTH.tall / 2, HEALTH.height * near)
      .applyQuaternion(toCamera);
    turning.rotation.y = (-angle * Math.PI) / 180;
    const look = left > 0 ? looks.alive : looks.destroyed;
    body.material = look.body;
    edges.material = look.edges;
    front.material = look.arrow;
    bars.forEach((bar, index) => {
      bar.material = index < left ? full : empty;
    });
  };
  /** Health grows upwards, away from its bot, if a cell is only this many pixels. */
  const setCell = (pixels: number) => {
    health.scale.y = Math.max(LOWEST / (HEALTH.tall * pixels), 1);
  };
  return { group, show, setCell };
}
