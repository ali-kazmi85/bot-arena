import type { BotId, EventLog } from '@bot-arena/contracts';
import type { Playback } from '../playback.ts';
import { followCues, type SoundName } from './cues.ts';
import type { Mixer } from './mixer.ts';
import { DEFAULT_VOLUME, soundSettings, type SoundSettings } from './settings.ts';

/** Why there is no sound, though the player wants it. */
export type SoundProblem =
  /** The browser waits for a click or a key first, or has nothing to play it on. */
  'blocked' | 'unavailable' | 'not-loaded';

/** What it needs from the browser. */
export interface SoundBrowser {
  createContext: () => AudioContext;
  loadMixer: () => Promise<typeof Mixer>;
  isStill: () => boolean;
  document: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>;
}

/** How long the browser gets to start, before the player hears that it didn't. */
const START_MS = 1000;
/** How late a sound may be while the browser starts. After that it wouldn't fit the picture. */
const LATE_MS = 150;
/** Time for the sounds to fade before their context closes. */
const CLOSE_MS = 50;

function browser(): SoundBrowser {
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  return {
    createContext: () => new AudioContext(),
    loadMixer: async () => (await import('./mixer.ts')).Mixer,
    isStill: () => motion.matches,
    document,
  };
}

/**
 * The sound of one replay: whether it's on, how loud it is, and why it can't be heard. While it's off,
 * it follows nothing, loads nothing and has no audio context. A context is made only when the player
 * turns sound on or the replay plays, because the browser allows it only after a click or a key.
 */
export class SoundModel {
  readonly #match: { log: EventLog; you: BotId | undefined; playback: Playback };
  readonly #settings: SoundSettings;
  readonly #browser: SoundBrowser;
  readonly #listeners = new Set<() => void>();
  #problem: SoundProblem | null = null;
  /** Ends what `#begin` started, or `null` while there's nothing to end. */
  #end: (() => void) | null = null;
  #Mixer: typeof Mixer | null = null;
  #context: AudioContext | null = null;
  #mixer: Mixer | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** What came while the browser was still starting. */
  #waiting: { name: SoundName; since: number }[] = [];

  constructor(
    match: { log: EventLog; you: BotId | undefined; playback: Playback },
    settings = soundSettings,
    given = browser(),
  ) {
    this.#match = match;
    this.#settings = settings;
    this.#browser = given;
  }

  /** Whether the player wants sound and nothing is known to be in the way. */
  get isOn() {
    return this.#settings.choice.isOn && this.#problem === null;
  }
  get volume() {
    return this.#settings.choice.volume;
  }
  get problem() {
    return this.#problem;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Call it when the replay opens, and what it returns when the replay closes. */
  open = (): (() => void) => {
    if (this.#settings.choice.isOn) this.#begin();
    return () => {
      this.#end?.();
    };
  };

  /** Turns sound on or off. After a problem, it tries again. */
  toggle() {
    const { isOn, volume } = this;
    // At 0, turning it on would do nothing.
    this.#settings.save({ isOn: !isOn, volume: isOn ? volume : volume || DEFAULT_VOLUME });
    this.#setProblem(null);
    if (isOn) this.#end?.();
    else {
      if (!this.#end) this.#begin();
      this.#mixer?.setVolume(this.volume);
      this.#wake();
    }
  }

  setVolume(volume: number) {
    this.#settings.save({ ...this.#settings.choice, volume });
    this.#mixer?.setVolume(volume);
    this.#notify();
  }

  #notify() {
    for (const listener of [...this.#listeners]) listener();
  }

  #setProblem(problem: SoundProblem | null) {
    this.#problem = problem;
    this.#notify();
  }

  #begin() {
    const { log, you, playback } = this.#match;
    const { document, isStill } = this.#browser;
    const stopFollowing = followCues(playback, log, you, isStill, {
      start: () => {
        this.#stop();
        this.#wake();
      },
      play: this.#play,
      stop: this.#stop,
    });
    const onVisibility = () => {
      if (document.hidden) this.#stop();
    };
    document.addEventListener('visibilitychange', onVisibility);
    this.#end = () => {
      this.#end = null;
      stopFollowing();
      document.removeEventListener('visibilitychange', onVisibility);
      this.#stop();
      this.#close();
    };
    this.#load();
  }

  #close() {
    clearTimeout(this.#timer);
    const context = this.#context;
    context?.removeEventListener('statechange', this.#onState);
    this.#context = null;
    this.#mixer = null;
    if (context) setTimeout(() => void context.close(), CLOSE_MS);
  }

  #load() {
    if (this.#Mixer) return;
    this.#browser.loadMixer().then(
      (loaded) => {
        this.#Mixer = loaded;
        this.#prepare();
      },
      () => {
        if (this.#end) this.#setProblem('not-loaded');
      },
    );
  }

  /** Gets the browser ready to play. It has to be called right in the click or key press. */
  #wake() {
    if (!this.#context) {
      try {
        this.#context = this.#browser.createContext();
      } catch {
        // Trying again can't help, so the next replay doesn't.
        this.#settings.save({ ...this.#settings.choice, isOn: false });
        this.#setProblem('unavailable');
        this.#end?.();
        return;
      }
      this.#context.addEventListener('statechange', this.#onState);
    }
    const context = this.#context;
    if (this.#problem === 'not-loaded') this.#setProblem(null);
    if (!this.#mixer) this.#load();
    clearTimeout(this.#timer);
    if (context.state !== 'running') {
      // Before `resume`, because the news that it runs, which ends this, can come inside that call.
      this.#timer = setTimeout(() => {
        this.#setProblem('blocked');
      }, START_MS);
      // Without a click, some browsers refuse, and others never answer.
      context.resume().catch(() => undefined);
    }
    this.#prepare();
  }

  readonly #onState = () => {
    if (this.#context?.state === 'running') {
      clearTimeout(this.#timer);
      if (this.#problem === 'blocked') this.#setProblem(null);
      this.#prepare();
    } else if (this.#match.playback.isPlaying) this.#wake();
  };

  /** Once everything is there, plays what has been waiting, unless it's too late for that. */
  #prepare() {
    if (this.#context && this.#Mixer) this.#mixer ??= new this.#Mixer(this.#context, this.volume);
    if (!this.#mixer || this.#context?.state !== 'running') return;
    for (const { name } of this.#inTime()) this.#mixer.play(name);
    this.#waiting = [];
  }

  #inTime() {
    const oldest = performance.now() - LATE_MS;
    return this.#waiting.filter(({ since }) => since >= oldest);
  }

  readonly #play = (name: SoundName) => {
    this.#waiting = [...this.#inTime(), { name, since: performance.now() }];
    this.#prepare();
  };

  readonly #stop = () => {
    this.#waiting = [];
    this.#mixer?.stop();
  };
}
