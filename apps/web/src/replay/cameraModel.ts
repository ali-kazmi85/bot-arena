export const CAMERAS = ['overhead', 'orbit', 'follow'] as const;
export type CameraName = (typeof CAMERAS)[number];

export interface Angle {
  /** Around the arena, in radians. At 0 the camera is in the south, and it goes on over the east. */
  turn: number;
  /** How high the camera is, in radians. At 0 it would be on the floor. */
  tilt: number;
}

/** Over the south-east corner. In the design, a cell is drawn 80 wide and 50 high. */
export const OVERHEAD: Readonly<Angle> = { turn: Math.PI / 4, tilt: Math.asin(50 / 80) };
/**
 * Lower than overhead, walls would hide too much of the bots behind them. Higher than this, there
 * would be nothing left to see of their sides.
 */
export const HIGHEST = (75 * Math.PI) / 180;

/** How far one press of a key goes. Six turn it from a corner to a side. */
export const KEY_STEP = Math.PI / 24;

/**
 * Which camera the 3D arena is seen with, and where orbit has turned it. It's only about how a
 * replay is seen, and knows nothing about where the replay is.
 */
export class CameraModel {
  readonly #listeners = new Set<() => void>();
  #name: CameraName = 'overhead';
  #angle = OVERHEAD;

  get name() {
    return this.#name;
  }
  get angle() {
    return this.#angle;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Every camera starts at the angle of the overhead one. */
  choose(name: CameraName) {
    if (name === this.#name) return;
    this.#name = name;
    this.#angle = OVERHEAD;
    this.#notify();
  }

  /** Moves the camera around and up, in radians. Only orbit can. */
  orbit(around: number, up: number) {
    if (this.#name !== 'orbit') return;
    const turn = (this.#angle.turn + around) % (2 * Math.PI);
    const tilt = Math.min(Math.max(this.#angle.tilt + up, OVERHEAD.tilt), HIGHEST);
    if (turn === this.#angle.turn && tilt === this.#angle.tilt) return;
    this.#angle = { turn, tilt };
    this.#notify();
  }

  #notify() {
    for (const listener of [...this.#listeners]) listener();
  }
}
