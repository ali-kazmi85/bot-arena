import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { arena1, type BotId, type MatchState } from '@bot-arena/contracts';
import { Mesh, type BufferGeometry, type Material, type Object3D } from 'three';
import { HIGHEST, OVERHEAD, type Angle } from '../cameraModel.ts';
import { pictureOf, type Picture } from '../picture.ts';
import { phaseOf } from '../viewer.ts';
import { createCamera, stand } from './camera.ts';
import { colorsFrom } from './colors.ts';
import { createScene } from './scene.ts';

const tokens = readFileSync(resolve(import.meta.dirname, '../../styles/tokens.css'), 'utf8');

/** The value of a design token, as a browser gives it. */
export const token = (name: string) => new RegExp(`${name}:([^;]+);`).exec(tokens)?.[1] ?? '';

const side = (degrees: number, tilt = OVERHEAD.tilt): Angle => ({
  turn: (degrees * Math.PI) / 180,
  tilt,
});
/**
 * Where orbit differs most from overhead: from the side and from a little off it, as low and as high
 * as it goes, over another corner, and in between.
 */
export const ORBITS = [
  side(0),
  side(100),
  side(180, HIGHEST),
  side(225),
  side(250, 0.95),
  side(315, HIGHEST),
];

/** The real scene and camera, without anything that draws them. */
export function testArena(yellow: BotId = 'A') {
  const camera = createCamera();
  const colors = colorsFrom(token);
  const arena = createScene({ map: arena1, yellow, colors, toCamera: camera.quaternion });
  let isOrbit = false;
  const draw = (picture: Picture) => {
    arena.show(picture, isOrbit);
  };
  return {
    camera,
    ...arena,
    /** Shows any picture, at any moment. */
    draw,
    /** From now on, everything is seen with the orbit camera at this angle. */
    orbit: (angle: Angle) => {
      isOrbit = true;
      stand(camera, angle);
    },
    /** Shows a state, with nothing happening. */
    show: (state: MatchState) => {
      const view = { before: state, after: state, effects: [], sensors: [] };
      draw(pictureOf(view, phaseOf(1, 1)));
    },
  };
}

export function named(parent: Object3D, name: string): Object3D {
  const found = parent.getObjectByName(name);
  if (!found) throw new Error(`The scene has no ${name}.`);
  return found;
}

/** The solid parts of something, without its lines and the light on the floor. */
export function solids(parent: Object3D): Mesh[] {
  const found: Mesh[] = [];
  parent.traverseVisible((object) => {
    if (!(object instanceof Mesh) || 'isLineSegments2' in object) return;
    const mesh = object as Mesh<BufferGeometry, Material>;
    if (mesh.material.opacity === 1) found.push(mesh);
  });
  return found;
}
