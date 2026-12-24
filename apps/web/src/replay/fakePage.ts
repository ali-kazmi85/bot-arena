/** For tests: a page whose frames and visibility the test controls. */
export function fakePage() {
  const frames = new Map<number, FrameRequestCallback>();
  const listeners = new Set<() => void>();
  let id = 0;
  let time = 5000;
  const document = {
    hidden: false,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  };
  return {
    page: {
      document: document as unknown as Document,
      requestAnimationFrame: (callback: FrameRequestCallback) => {
        id += 1;
        frames.set(id, callback);
        return id;
      },
      cancelAnimationFrame: (frame: number) => frames.delete(frame),
    },
    /** What is still running. */
    active: () => frames.size + listeners.size,
    frames,
    frame: (ms: number) => {
      time += ms;
      const due = [...frames.values()];
      frames.clear();
      for (const callback of due) callback(time);
    },
    setHidden: (hidden: boolean) => {
      document.hidden = hidden;
      for (const listener of [...listeners]) listener();
    },
    wait: (ms: number) => {
      time += ms;
    },
  };
}
