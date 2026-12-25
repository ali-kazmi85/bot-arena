/**
 * For tests: stands in for the browser's Web Audio, and keeps a list of what is played. It uses
 * nothing from outside this function, so a browser test can put it into a page as text.
 */
export function createFakeAudio(now: () => number) {
  interface Played {
    /** In samples, which each sound has its own number of. */
    length: number;
    from: number;
    to: number;
  }
  const audio = {
    played: [] as Played[],
    /** Contexts that were made and not closed. */
    open: 0,
    made: 0,
    /** Set it to make contexts wait for a click that never comes. */
    isBlocked: false,
    /** How long a context takes to start, in milliseconds. */
    delay: 0,
    /** As the gain that was last set, from 0 to 1. */
    volume: 0,
    contexts: [] as FakeContext[],
    /** The most that were heard together. */
    atOnce: () =>
      Math.max(
        0,
        ...audio.played.map(
          ({ from }) =>
            audio.played.filter((other) => other.from <= from && other.to > from).length,
        ),
      ),
    /** The lengths of what is heard now. */
    heard: () => audio.played.filter(({ to }) => to > now()).map(({ length }) => length),
    AudioContext: null as unknown as typeof AudioContext,
  };
  /** Only the volume sets a value or a target. The fades of single sounds use the others. */
  class FakeParam {
    set value(value: number) {
      audio.volume = value;
    }
    setTargetAtTime(value: number) {
      audio.volume = value;
    }
    setValueAtTime() {
      return this;
    }
    linearRampToValueAtTime() {
      return this;
    }
  }
  class FakeContext extends EventTarget {
    state = 'suspended';
    destination = {};
    constructor() {
      super();
      audio.made += 1;
      audio.open += 1;
      audio.contexts.push(this);
    }
    get currentTime() {
      return now() / 1000;
    }
    change(state: string) {
      if (this.state === 'closed') return;
      this.state = state;
      this.dispatchEvent(new Event('statechange'));
    }
    resume() {
      if (audio.isBlocked) return new Promise<void>(() => undefined);
      if (audio.delay === 0) this.change('running');
      else {
        setTimeout(() => {
          this.change('running');
        }, audio.delay);
      }
      return Promise.resolve();
    }
    close() {
      if (this.state === 'closed') return Promise.reject(new Error('It was closed before.'));
      this.change('closed');
      audio.open -= 1;
      return Promise.resolve();
    }
    createGain() {
      return { connect: () => undefined, gain: new FakeParam() };
    }
    createBuffer(_: number, length: number, rate: number) {
      return { length, duration: length / rate, copyToChannel: () => undefined };
    }
    createBufferSource() {
      const source = {
        buffer: { length: 0, duration: 0 },
        connect: () => undefined,
        start: () => {
          if (this.state !== 'running') throw new Error(`Played while ${this.state}.`);
          const { length, duration } = source.buffer;
          const from = now();
          played = { length, from, to: from + duration * 1000 };
          audio.played.push(played);
        },
        stop: (at: number) => {
          if (played) played.to = Math.min(played.to, at * 1000);
        },
      };
      let played: Played | undefined;
      return source;
    }
  }
  audio.AudioContext = FakeContext as unknown as typeof AudioContext;
  return audio;
}
export type FakeAudio = ReturnType<typeof createFakeAudio>;
