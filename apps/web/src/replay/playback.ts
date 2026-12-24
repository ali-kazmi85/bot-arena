/** Turns per `TURN_MS`. */
export const SPEEDS = [0.5, 1, 2, 4] as const;
export type Speed = (typeof SPEEDS)[number];

/** How long a turn takes at normal speed. */
export const TURN_MS = 800;
/** The most time one frame can add, so that a page that was held up carries on where it was. */
const LONGEST_FRAME_MS = 100;

type Page = Pick<Window, 'requestAnimationFrame' | 'cancelAnimationFrame'> & {
  document: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>;
};

/**
 * Where a replay is: the one model that the controls and every viewer share. It knows nothing
 * about matches, except how many turns there are, or about how they are drawn.
 *
 * - `turn` is the turn on the screen, from 0, the start, to `lastTurn`.
 * - `progress` is how much of that turn has been played, from 0 to 1. At 0 it shows the state
 *   before the turn. It's always 1 while paused, so a paused viewer shows the logged state after it.
 * - `turnSpeed` is the speed that this turn began at. What depends on the speed uses this, so that a
 *   change of speed never takes back something that was already on the screen.
 * - `hasEnded` is whether the last turn was played to its end, and nothing has moved since. A pause or
 *   a jump there isn't that.
 * - `subscribe` calls back after any change, and so on every frame while it plays. All the fields
 *   can be read at any time. In React, select one field with `useSyncExternalStore`.
 *
 * Every jump pauses. While paused it has no frame loop or listener, so whoever creates one only
 * has to pause it when the replay closes.
 */
export class Playback {
  readonly lastTurn: number;
  readonly #page: Page;
  readonly #listeners = new Set<() => void>();
  #turn = 0;
  #progress = 1;
  #speed: Speed = 1;
  #turnSpeed: Speed = 1;
  #isPlaying = false;
  #hasEnded = false;
  #frame: number | null = null;
  /** When the last frame was, or `null` before the first one. */
  #time: number | null = null;

  constructor(lastTurn: number, page: Page) {
    this.lastTurn = lastTurn;
    this.#page = page;
  }

  get turn() {
    return this.#turn;
  }
  get progress() {
    return this.#progress;
  }
  get speed() {
    return this.#speed;
  }
  get turnSpeed() {
    return this.#turnSpeed;
  }
  get isPlaying() {
    return this.#isPlaying;
  }
  get hasEnded() {
    return this.#hasEnded;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Plays on from the next turn, or from the start if the match is over. */
  play() {
    if (this.#isPlaying) return;
    this.#isPlaying = true;
    this.#hasEnded = false;
    this.#turn = this.#turn === this.lastTurn ? 1 : this.#turn + 1;
    this.#progress = 0;
    this.#turnSpeed = this.#speed;
    this.#page.document.addEventListener('visibilitychange', this.#watch);
    this.#watch();
    this.#notify();
  }

  /** Stops at the end of the turn on the screen. */
  pause() {
    this.goTo(this.#turn);
  }

  toggle() {
    if (this.#isPlaying) this.pause();
    else this.play();
  }

  /** Shows a turn, or the nearest one there is, and pauses. */
  goTo(turn: number) {
    const target = Math.min(Math.max(turn, 0), this.lastTurn);
    if (!this.#isPlaying && target === this.#turn) return;
    this.#stop();
    this.#hasEnded = false;
    this.#turn = target;
    this.#notify();
  }

  setSpeed(speed: Speed) {
    this.#speed = speed;
    this.#notify();
  }

  #notify() {
    for (const listener of [...this.#listeners]) listener();
  }

  #stop() {
    this.#isPlaying = false;
    this.#progress = 1;
    this.#cancelFrame();
    this.#page.document.removeEventListener('visibilitychange', this.#watch);
  }

  #cancelFrame() {
    if (this.#frame !== null) this.#page.cancelAnimationFrame(this.#frame);
    this.#frame = null;
    this.#time = null;
  }

  /** Runs the frame loop only while the tab is shown. */
  readonly #watch = () => {
    if (this.#page.document.hidden) this.#cancelFrame();
    else this.#frame ??= this.#page.requestAnimationFrame(this.#advance);
  };

  readonly #advance = (time: number) => {
    const elapsed = Math.min(time - (this.#time ?? time), LONGEST_FRAME_MS);
    this.#time = time;
    this.#progress += (elapsed * this.#speed) / TURN_MS;
    if (this.#progress >= 1 && this.#turn === this.lastTurn) {
      this.#stop();
      this.#hasEnded = true;
    } else {
      if (this.#progress >= 1) {
        this.#turn += 1;
        this.#progress -= 1;
        this.#turnSpeed = this.#speed;
      }
      this.#frame = this.#page.requestAnimationFrame(this.#advance);
    }
    this.#notify();
  };
}
