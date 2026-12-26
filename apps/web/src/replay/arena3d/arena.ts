import type { ArenaMap, BotId, Cell, EventLog } from '@bot-arena/contracts';
import { WebGLRenderer } from 'three';
import { pictureOf, type Picture } from '../picture.ts';
import type { Angle } from '../cameraModel.ts';
import { between, inside, placeNames } from '../labels.ts';
import { stateAt } from '../openReplay.ts';
import { botIn, type TurnView } from '../turnView.ts';
import type { Phase } from '../viewer.ts';
import { createCamera, fit, follow, project, stand, type Size } from './camera.ts';
import { colorsFrom } from './colors.ts';
import { situationOf } from './labels.ts';
import { placeOf } from './place.ts';
import { createScene } from './scene.ts';

/** More pixels than this can't be seen, but would have to be drawn. */
const MAX_PIXEL_RATIO = 2;

type FollowedBot = NonNullable<Seen['follow']>;

interface Options {
  /** Where to draw. It gives the arena its size. */
  host: HTMLElement;
  /** The names of bots A and B, which are put beside them. */
  names: readonly [HTMLElement, HTMLElement];
  log: EventLog;
  map: ArenaMap;
  yellow: BotId;
  /** Called once if the browser takes the graphics away. The arena then still has to be closed. */
  onLost: () => void;
}

/** How the arena is seen. */
export interface Seen {
  angle: Angle;
  isOrbit: boolean;
  /** The bot to stay close to, and how much of the turn the camera has gone along with. */
  follow: { bot: BotId; progress: number } | null;
}

/**
 * Where the follow camera is during a turn. It takes the whole turn for the way that the bot makes
 * in a part of it, so it glides evenly, never lags by half a cell, and is there at the end.
 */
export function followedAt({ before, after }: TurnView, { bot, progress }: FollowedBot): Cell {
  const [from, to] = [botIn(before, bot), botIn(after, bot)];
  return {
    x: to.x - (to.x - from.x) * (1 - progress),
    y: to.y - (to.y - from.y) * (1 - progress),
  };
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
 * Draws the arena in `host`, only when it's told to or its size changes, so it has no frame loop.
 * Throws if the browser can't, and leaves nothing behind then.
 */
export function openArena({ host, names, log, map, yellow, onLost }: Options) {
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

    let shown: { turn: number; view: TurnView; phase: Phase; picture: Picture; seen: Seen } | null =
      null;
    /** Where the names are after each turn, for this camera and this size. */
    let places: ReturnType<typeof placeNames> | null = null;
    /** `null` while there is no room to draw in. */
    let stage: Size | null = null;
    const sizeOf = (name: HTMLElement) => ({
      width: name.offsetWidth,
      height: name.offsetHeight,
    });

    /** Points the camera at the arena or at a place in it, and returns how many pixels a cell is. */
    const frame = (at: Cell | null, { angle }: Seen, on: Size) =>
      at ? follow(camera, on, at) : fit(camera, on, angle.tilt);

    /**
     * What names have to stay clear of after a turn, in pixels from the middle of the arena, so that
     * they go with the bots when the camera moves.
     */
    const situationIn = (seen: Seen, on: Size) => (turn: number) => {
      const state = stateAt(log, turn);
      const cell = frame(seen.follow && botIn(state, seen.follow.bot), seen, on);
      const orbit = seen.isOrbit ? seen.angle.tilt : undefined;
      return situationOf(state, { camera, cell, stage: on, orbit });
    };

    const draw = () => {
      if (!shown || !stage) return;
      const { turn, view, phase, picture, seen } = shown;
      const { width, height } = stage;
      places ??= placeNames(situationIn(seen, stage), [sizeOf(names[0]), sizeOf(names[1])]);
      const [start, end] = [places.after(Math.max(turn - 1, 0)), places.after(turn)];
      const cell = frame(seen.follow && followedAt(view, seen.follow), seen, stage);
      arena.setCell(cell);
      renderer.render(arena.scene, camera);
      const [left, top] = [camera.left * cell, -camera.top * cell];
      const edge = { left, top, right: left + width, bottom: top + height };
      names.forEach((name, index) => {
        const which = index as 0 | 1;
        const box = inside(between(start[which], end[which], phase.move), edge);
        name.style.transform = `translate(${box.left - left}px, ${box.top - top}px)`;
        // The follow camera doesn't always show the other bot. Its name alone would say it's there.
        const bot = project(camera, placeOf(picture.bots[which]), { width, height });
        const isSeen = bot.x >= 0 && bot.x <= width && bot.y >= 0 && bot.y <= height;
        name.style.visibility = isSeen ? 'visible' : 'hidden';
      });
    };

    const resize = () => {
      places = null;
      const { clientWidth: width, clientHeight: height } = host;
      stage = width > 0 && height > 0 ? { width, height } : null;
      if (!stage) return;
      renderer.setDrawingBufferSize(
        width,
        height,
        Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO),
      );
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
      show(turn: number, view: TurnView, phase: Phase, seen: Seen) {
        const last = shown?.seen;
        if (last?.angle !== seen.angle) stand(camera, seen.angle);
        const isSameCamera =
          last?.angle === seen.angle &&
          last.isOrbit === seen.isOrbit &&
          last.follow?.bot === seen.follow?.bot;
        const isTurned = last?.isOrbit === true && seen.isOrbit;
        if (isTurned && !isSameCamera && stage) {
          places = places?.turned(turn, situationIn(seen, stage)) ?? null;
        } else if (!isSameCamera) places = null;
        shown = { turn, view, phase, picture: pictureOf(view, phase), seen };
        arena.show(shown.picture, seen.isOrbit);
        draw();
      },
      close,
    };
  } catch (error) {
    close();
    throw error;
  }
}
