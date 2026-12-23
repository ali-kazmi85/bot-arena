import { GRID_SIZE, type Cell } from '@bot-arena/contracts';
import { Vector3 } from 'three';

/** The middle of a cell, or a point over it. The middle of the arena's floor is the origin. */
export const placeOf = ({ x, y }: Cell, height = 0) =>
  new Vector3(x + 0.5 - GRID_SIZE / 2, height, y + 0.5 - GRID_SIZE / 2);
