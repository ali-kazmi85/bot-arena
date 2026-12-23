import { Color } from 'three';

/** The design's colors that the arena uses, by the names of their tokens. */
const NAMES = [
  'background',
  'arena-floor',
  'arena-grid',
  'arena-side-left',
  'arena-side-right',
  'arena-side-line',
  'sensor',
  'wall-top',
  'wall-left',
  'wall-right',
  'wall-line',
  'you',
  'you-shade',
  'you-line',
  'opponent',
  'opponent-top',
  'opponent-left',
  'opponent-right',
  'opponent-line',
  'energy',
  'energy-line',
  'text-on-main',
  'text',
  'beam',
] as const;

export type ColorName = (typeof NAMES)[number];
export type Colors = Record<ColorName, Color>;

/** `read` gives the value of a custom property, as the style sheet has it. */
export const colorsFrom = (read: (property: string) => string) =>
  Object.fromEntries(
    NAMES.map((name) => [name, new Color(read(`--color-${name}`).trim())]),
  ) as Colors;
