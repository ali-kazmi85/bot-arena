import { type ArenaMap, type BotId, type Cell, type MatchState } from '@bot-arena/contracts';
import { WebGLRenderer } from 'three';
import { createCamera, fit, project } from './camera.ts';
import { colorsFrom } from './colors.ts';
import { placeNames, type Box } from './labels.ts';
import { placeOf } from './place.ts';
import { createScene } from './scene.ts';

/** More pixels than this can't be seen, but would have to be drawn. */
const MAX_PIXEL_RATIO = 2;

/** What a bot with its health and energy cover on the screen, in cells from the middle of their own. */
const BOT: Box = { left: -0.5, top: -1.18, right: 0.5, bottom: 0.32 };
const ENERGY: Box = { left: -0.33, top: -0.82, right: 0.33, bottom: 0 };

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
 * Draws the arena in `host`, only when what it shows or its size changes, so it needs no frame
 * loop. Throws if the browser can't, and leaves nothing behind then.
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

    let shown: MatchState | null = null;
    let cell = 0;
    const size = () => ({ width: host.clientWidth, height: host.clientHeight });

    const draw = () => {
      if (!shown || cell === 0) return;
      renderer.render(arena.scene, camera);
      const stage = size();
      const around = (at: Cell, { left, top, right, bottom }: Box): Box => {
        const { x, y } = project(camera, placeOf(at), stage);
        return {
          left: x + left * cell,
          top: y + top * cell,
          right: x + right * cell,
          bottom: y + bottom * cell,
        };
      };
      const [a, b] = shown.bots;
      const sizeOf = ({ offsetWidth: width, offsetHeight: height }: HTMLElement) => ({
        width,
        height,
      });
      const places = placeNames(
        [around(a, BOT), around(b, BOT)],
        [sizeOf(names[0]), sizeOf(names[1])],
        shown.pickups.map((pickup) => around(pickup, ENERGY)),
        stage,
      );
      names.forEach((name, index) => {
        const { left, top } = places[index as 0 | 1];
        name.style.transform = `translate(${left}px, ${top}px)`;
      });
    };

    const resize = () => {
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
      show(state: MatchState) {
        shown = state;
        arena.show(state);
        draw();
      },
      close,
    };
  } catch (error) {
    close();
    throw error;
  }
}
