import type { Object3D } from 'three';

/**
 * The order in which things are drawn, after the floor and the walls. Sensors and the rays of a hit
 * are under the bots, so that both bots can still be made out next to each other. The rest is over
 * them, so that nothing in front hides it, except that arrows and health are always on top.
 */
export const LAYERS = {
  sensors: 1,
  hits: 2,
  bots: 3,
  effects: 4,
  pickups: 5,
  arrows: 6,
  health: 7,
};

/** Puts something and all its parts in a layer. Three.js asks each group on its own. */
export function setLayer(parent: Object3D, layer: number) {
  parent.traverse((object) => {
    object.renderOrder = layer;
  });
}
