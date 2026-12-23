import type { ArenaViewer } from './ArenaViewer.tsx';

let viewer: typeof ArenaViewer | null = null;

/** The 3D arena, if it has been downloaded. It comes with three.js, so it's a file of its own. */
export const loadedArena = () => viewer;

export async function loadArena() {
  ({ ArenaViewer: viewer } = await import('./ArenaViewer.tsx'));
  return viewer;
}
