import type { Object3D } from 'three';

/**
 * The order in which things are drawn, after the floor and the walls. Sensors are under the bots, as
 * on the 2D grid. Effects are over everything except health, so that nothing in front hides them.
 */
export const LAYERS = { sensors: 1, bots: 2, effects: 3, pickups: 4, health: 5 };

/** Puts something and all its parts in a layer. Three.js asks each group on its own. */
export function setLayer(parent: Object3D, layer: number) {
  parent.traverse((object) => {
    object.renderOrder = layer;
  });
}
