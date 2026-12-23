import type { ArenaMap, BotId } from '@bot-arena/contracts';
import { WebGLRenderer } from 'three';
import { pictureOf } from '../picture.ts';
import type { TurnView } from '../turnView.ts';
import type { Phase } from '../viewer.ts';
import { createCamera, fit } from './camera.ts';
import { colorsFrom } from './colors.ts';
import { placeNames } from './labels.ts';
import { createScene } from './scene.ts';

/** More pixels than this can't be seen, but would have to be drawn. */
const MAX_PIXEL_RATIO = 2;

interface Options {
  /** Where to draw. It gives the arena its size. */
  host: HTMLElement;
  /** The names of bots A and B, which are put beside them. */
  names: readonly [HTMLElement, HTMLElement];
  map: ArenaMap;
  yellow: BotId;
  /** Called once if the browser takes the graphics away. The arena then still has to be closed. */
  onLost: () => void;
}

/** Calls back when the window moves to a screen with other pixels, or the page is zoomed. */
function watchPixelRatio(onChange: () => void): () => void {
  let list: MediaQueryList;
  const watch = () => {
    list = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
    list.addEventListener('change', changed, { once: true });
  };
  const changed = () => {
    watch();
    onChange();
  };
  watch();
  return () => {
    list.removeEventListener('change', changed);
  };
}

/**
 * Draws the arena in `host`, only when it's told to or its size changes, so it has no frame loop. Throws if the browser can't, and leaves nothing behind then.
 */
export function openArena({ host, names, map, yellow, onLost }: Options) {
  // A canvas never gets a second context, so each arena has a new one.
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgl2', { alpha: false, antialias: true });
  if (!context || context.isContextLost()) throw new Error('This browser has no WebGL.');
  const cleanups = [
    () => {
      canvas.remove();
      // Otherwise the browser keeps it until it cleans up its memory, and it only allows a few.
      context.getExtension('WEBGL_lose_context')?.loseContext();
    },
  ];
  const close = () => {
    for (const clean of cleanups.splice(0).reverse()) clean();
  };

  try {
    const renderer = new WebGLRenderer({ canvas, context });
    cleanups.push(() => {
      renderer.dispose();
    });
    const camera = createCamera();
    const style = getComputedStyle(host);
    const colors = colorsFrom((property) => style.getPropertyValue(property));
    const arena = createScene({ map, yellow, colors, toCamera: camera.quaternion });
    cleanups.push(arena.dispose);

    let shown: { view: TurnView; phase: Phase } | null = null;
    let placesFor: ReturnType<typeof placesIn> | null = null;
    let cell = 0;
    const size = () => ({ width: host.clientWidth, height: host.clientHeight });
    const sizeOf = (name: HTMLElement) => ({
      width: name.offsetWidth,
      height: name.offsetHeight,
    });

    /** Where the names are before and after a turn. They move with the bots, in a straight line. */
    const placesIn = ({ before, after, effects }: TurnView) => {
      const sizes = [sizeOf(names[0]), sizeOf(names[1])] as const;
      const picture = { camera, cell, stage: size() };
      const taken = effects.flatMap((effect) => (effect.type === 'pickup' ? [effect.cell] : []));
      const end = placeNames(after, sizes, picture, taken);
      return { start: before === after ? end : placeNames(before, sizes, picture), end };
    };

    const draw = () => {
      if (!shown || cell === 0) return;
      renderer.render(arena.scene, camera);
      const { view, phase } = shown;
      const { start, end } = (placesFor ??= placesIn(view));
      names.forEach((name, index) => {
        const [from, to] = [start[index as 0 | 1], end[index as 0 | 1]];
        const between = (a: number, b: number) => b - (b - a) * (1 - phase.move);
        name.style.transform = `translate(${between(from.left, to.left)}px, ${between(from.top, to.top)}px)`;
      });
    };

    const resize = () => {
      placesFor = null;
      const { width, height } = size();
      cell = width > 0 && height > 0 ? fit(camera, { width, height }) : 0;
      if (cell === 0) return;
      renderer.setDrawingBufferSize(
        width,
        height,
        Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO),
      );
      arena.setCell(cell);
      draw();
    };

    canvas.addEventListener('webglcontextlost', onLost);
    cleanups.push(() => {
      canvas.removeEventListener('webglcontextlost', onLost);
    });
    cleanups.push(watchPixelRatio(resize));
    const observer = new ResizeObserver(resize);
    cleanups.push(() => {
      observer.disconnect();
    });
    host.prepend(canvas);
    resize();
    // A name's size changes when its font arrives.
    for (const element of [host, ...names]) observer.observe(element);

    return {
      show(view: TurnView, phase: Phase) {
        if (view !== shown?.view) placesFor = null;
        shown = { view, phase };
        arena.show(pictureOf(view, phase));
        draw();
      },
      close,
    };
  } catch (error) {
    close();
    throw error;
  }
}
