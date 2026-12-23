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
  const cellOf = (object: Object3D) => {
    const { x, z } = object.getWorldPosition(new Vector3());
    return {
      x: round((x - floor.min.x) / size - 0.5),
      y: round((z - floor.min.z) / size - 0.5),
    };
  };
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
  const facingOf = ({ x, z }: Vector3) => FACINGS.get(`${round(x)} ${round(z)}`) ?? 'askew';

  const bots = ['A', 'B'].map((id) => {
    const bot = find(`bot-${id}`);
    const front = directionOf(find('arrow', bot));
    const ahead = cornersOf(find('body', bot)).map((corner) => round(corner.dot(front)));
    const color = (bar: Object3D) => `#${meshOf(bar).material.color.getHexString()}`;
    const bars = find('health', bot).children.map(color);
    const { x, y } = bot.getWorldPosition(new Vector3()).project(camera);
    return {
      state: {
        id,
        ...cellOf(bot),
        facing: facingOf(front),
        health: bars.filter((bar) => [token('you'), token('opponent')].includes(bar)).length,
      },
      /** One corner in front for the triangle, and two for the block. */
      cornersInFront: ahead.filter((far) => far === Math.max(...ahead)).length,
      barColors: bars,
      /** On the screen, from -1 to 1. */
      screen: { x, y },
    };
  });
  const pickups = scene.children.filter(({ name, visible }) => name === 'pickup' && visible);
  const walls = scene.children.filter(({ name }) => name === 'wall');
  return {
    state: { bots: bots.map(({ state }) => state), pickups: pickups.map(cellOf) },
    walls: walls.map(cellOf),
    bots,
  };
}
