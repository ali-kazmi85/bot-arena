// Reads the 3D arena as it's drawn. The game has nothing for this: three.js itself tells its
// browser extension about each scene, if a page has `__THREE_DEVTOOLS__`, and these pages do.
import type { Scene, WebGLRenderer } from 'three';
import { readArena } from '../../src/replay/arena3d/readArena.ts';

const token = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(`--color-${name}`).trim();

const renderers: WebGLRenderer[] = [];
let draws = 0;
let drawn: ReturnType<typeof readArena> | null = null;

const extension = new EventTarget();
extension.addEventListener('observe', (event) => {
  const { detail: made } = event as CustomEvent<Scene | WebGLRenderer>;
  if (!('isScene' in made)) {
    renderers.push(made);
    return;
  }
  // Just before it's drawn, so this is never something that the player didn't get to see.
  made.onBeforeRender = (_, scene, camera) => {
    draws += 1;
    drawn = readArena(scene, camera, token);
  };
});
Object.assign(window, { __THREE_DEVTOOLS__: extension });

export const drawnArena = {
  /** What was last drawn, and how many times something was drawn. */
  read: () => ({ draws, drawn }),
  /** What each arena so far still holds. */
  held: () =>
    renderers.map((renderer) => ({
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      programs: renderer.info.programs?.length ?? 0,
      hasContext: !renderer.getContext().isContextLost(),
      isOnPage: renderer.domElement.isConnected,
    })),
};
