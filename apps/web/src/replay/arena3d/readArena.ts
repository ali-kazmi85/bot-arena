import {
  Box3,
  Mesh,
  Vector3,
  type BufferGeometry,
  type Camera,
  type MeshBasicMaterial,
  type Object3D,
} from 'three';

const FACINGS = new Map([
  ['0 -1', 'north'],
  ['1 0', 'east'],
  ['0 1', 'south'],
  ['-1 0', 'west'],
]);

function meshOf(object: Object3D) {
  if (!(object instanceof Mesh)) throw new Error('This has no shape.');
  return object as Mesh<BufferGeometry, MeshBasicMaterial>;
}

const colorOf = (object: Object3D) => `#${meshOf(object).material.color.getHexString()}`;

/** The ends of each line, in the world. */
export function linesOf(object: Object3D): [Vector3, Vector3][] {
  const { geometry, matrixWorld } = meshOf(object);
  const [starts, ends] = ['instanceStart', 'instanceEnd'].map((name) =>
    geometry.getAttribute(name),
  );
  if (!starts || !ends) throw new Error('This has no lines.');
  return Array.from({ length: starts.count }, (_, index) => {
    const [from, to] = [starts, ends].map((points) =>
      new Vector3().fromBufferAttribute(points, index).applyMatrix4(matrixWorld),
    ) as [Vector3, Vector3];
    return [from, to];
  });
}

/** For tests: what the objects in an arena's scene say about the match, measured from their shapes. */
export function readArena(scene: Object3D, camera: Camera, token: (name: string) => string) {
  const find = (name: string, parent: Object3D = scene) => {
    const found = parent.getObjectByName(name);
    if (!found) throw new Error(`The scene has no ${name}.`);
    return found;
  };
  const round = (value: number) => Math.round(value * 100) / 100 + 0;
  scene.updateMatrixWorld();
  const floor = new Box3().setFromObject(find('floor'));
  const size = floor.getSize(new Vector3()).x / 12;
  /** The cell that something stands on the middle of, as a whole number. */
  const toCell = ({ x, z }: Vector3) => ({
    x: round((x - floor.min.x) / size - 0.5),
    y: round((z - floor.min.z) / size - 0.5),
  });
  const cellOf = (object: Object3D) => toCell(object.getWorldPosition(new Vector3()));
  /** The different corners of a shape, seen from above. */
  const cornersOf = (object: Object3D) => {
    const { geometry, matrixWorld } = meshOf(object);
    const position = geometry.getAttribute('position');
    const corners = new Map<string, Vector3>();
    for (let index = 0; index < position.count; index += 1) {
      const corner = new Vector3().fromBufferAttribute(position, index).applyMatrix4(matrixWorld);
      corner.y = 0;
      corners.set(`${round(corner.x)} ${round(corner.z)}`, corner);
    }
    return [...corners.values()];
  };
  /** From the middle of an arrow's corners to the one that is farthest away. */
  const directionOf = (arrow: Object3D) => {
    const corners = cornersOf(arrow);
    const middle = corners
      .reduce((sum, corner) => sum.add(corner), new Vector3())
      .divideScalar(corners.length);
    const [tip] = corners.sort((a, b) => b.distanceTo(middle) - a.distanceTo(middle));
    return (tip ?? middle).clone().sub(middle).normalize();
  };
  /** Around some points on the screen, where both ways go from -1 to 1. */
  const around = (points: Vector3[]) => {
    const seen = new Box3().setFromPoints(points.map((point) => point.clone().project(camera)));
    return { left: seen.min.x, right: seen.max.x, top: seen.max.y, bottom: seen.min.y };
  };
  /** Around a shape on the screen. The lines along its edges are no wider than a pixel or two. */
  const outlineOf = (object: Object3D) => {
    const points: Vector3[] = [];
    object.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      const { geometry, matrixWorld } = meshOf(part);
      if (geometry.hasAttribute('instanceStart')) return;
      const position = geometry.getAttribute('position');
      for (let index = 0; index < position.count; index += 1) {
        points.push(new Vector3().fromBufferAttribute(position, index).applyMatrix4(matrixWorld));
      }
    });
    return around(points);
  };
  const facingOf = ({ x, z }: Vector3) => FACINGS.get(`${round(x)} ${round(z)}`) ?? 'askew';

  const bots = ['A', 'B'].map((id) => {
    const bot = find(`bot-${id}`);
    const front = directionOf(find('arrow', bot));
    const ahead = cornersOf(find('body', bot)).map((corner) => round(corner.dot(front)));
    const bars = find('health', bot)
      .children.filter(({ name }) => name === 'bar')
      .map(colorOf);
    const { x, y } = bot.getWorldPosition(new Vector3()).project(camera);
    return {
      state: {
        id,
        ...cellOf(bot),
        facing: facingOf(front),
        health: bars.filter((bar) => [token('you'), token('opponent')].includes(bar)).length,
      },
      /** Degrees clockwise from north, for a bot that is turning. */
      angle: round((Math.atan2(front.x, -front.z) * 180) / Math.PI),
      /** One corner in front for the triangle, and two for the block. */
      cornersInFront: ahead.filter((far) => far === Math.max(...ahead)).length,
      barColors: bars,
      /** On the screen, from -1 to 1. */
      screen: { x, y },
      outlines: { body: outlineOf(find('body', bot)), health: outlineOf(find('health', bot)) },
    };
  });
  const shown = (name: string) =>
    find('effects').children.filter((object) => object.name === name && object.visible);
  /** Across the screen and up, in cells from the middle of the cell's floor. */
  const onScreen = (object: Object3D, cell: { x: number; y: number }) => {
    const ground = new Vector3(
      (cell.x + 0.5) * size + floor.min.x,
      0,
      (cell.y + 0.5) * size + floor.min.z,
    );
    const away = new Box3().setFromObject(object).getCenter(new Vector3()).sub(ground);
    const [across, up] = [0, 1].map((axis) =>
      away.dot(new Vector3().setFromMatrixColumn(camera.matrixWorld, axis)),
    ) as [number, number];
    return { across: round(across), up: round(up) };
  };
  const effects = {
    shots: shown('shot').map((shot) => {
      const [[from, to] = []] = linesOf(find('tone', shot));
      if (!from || !to) throw new Error('The shot has no beam.');
      return { color: colorOf(find('tone', shot)), from: toCell(from), to: toCell(to) };
    }),
    hits: shown('hit').map((hit) => {
      const rays = linesOf(find('tone', hit));
      return { color: colorOf(find('tone', hit)), at: cellOf(hit), rays: rays.length };
    }),
    bars: shown('move-failed').map((bar) => {
      const [[from, to] = []] = linesOf(bar.children.at(-1) ?? bar);
      if (!from || !to) throw new Error('There is no bar.');
      return { from: toCell(from), to: toCell(to) };
    }),
    /** For each, the bot that is in the same place shows whose it is. */
    energy: shown('energy').map((energy) => {
      const gem = find('gem', energy);
      return bots.map(({ state }) => ({ id: state.id, ...onScreen(gem, state) }));
    }),
    lit: shown('scan').map(cellOf),
    radars: shown('radar').map((radar) => {
      const arcs = radar.children.filter(({ visible }) => visible).map(linesOf);
      const from = radar.getWorldPosition(new Vector3());
      const middle = new Vector3();
      for (const [start, end] of arcs.flat()) middle.add(start).add(end).sub(from).sub(from);
      return {
        from: toCell(from),
        side: arcs.length ? facingOf(middle.normalize()) : null,
        /** How far each arc is from there. */
        arcs: arcs.map(([line]) => round((line?.[0].distanceTo(from) ?? 0) / size)),
      };
    }),
  };
  const { x: eastward, y: up, z: southward } = camera.getWorldPosition(new Vector3()).normalize();
  const toDegrees = (radians: number) => Math.round((radians * 180) / Math.PI);
  /** How far from the middle of the screen the farthest corner of the floor is. At 1 it's at the edge. */
  const reach = [floor.min.x, floor.max.x].flatMap((x) =>
    [floor.min.z, floor.max.z].flatMap((z) =>
      [floor.min.y, 0].map((y) => {
        const seen = new Vector3(x, y, z).project(camera);
        return Math.max(Math.abs(seen.x), Math.abs(seen.y));
      }),
    ),
  );
  const pickups = scene.children.filter(({ name, visible }) => name === 'pickup' && visible);
  const walls = scene.children.filter(({ name }) => name === 'wall');
  return {
    state: { bots: bots.map(({ state }) => state), pickups: pickups.map(cellOf) },
    walls: walls.map(cellOf),
    bots,
    effects,
    /** Around the rays of each hit on the screen. */
    hitOutlines: shown('hit').map((hit) => around(linesOf(find('tone', hit)).flat())),
    camera: {
      /** In degrees: from the south over the east, and up from the floor. */
      turn: toDegrees(Math.atan2(eastward, southward)),
      tilt: toDegrees(Math.asin(up)),
      reach: round(Math.max(...reach)),
    },
  };
}
