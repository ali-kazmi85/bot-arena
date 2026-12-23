// A page with only a replay on it, for `replay.spec.ts`. The game itself never includes it.
import { StrictMode, type ComponentProps } from 'react';
import { createRoot } from 'react-dom/client';
import { Replay } from '../../src/replay/Replay.tsx';
import '../../src/styles/global.css';

const place = document.createElement('main');
// The room that the game's header leaves.
place.style.cssText =
  'margin-top: var(--header-height); height: calc(100vh - var(--header-height))';
document.body.append(place);

const root = createRoot(place);
let shown = 0;

const replay = {
  /** Shows a match in place of the one before it. */
  show(props: ComponentProps<typeof Replay>) {
    shown += 1;
    root.render(
      <StrictMode>
        <Replay key={shown} {...props} />
      </StrictMode>,
    );
  },
  close() {
    root.render(null);
  },
};
Object.assign(window, { replay });
export type ReplayPage = typeof replay;
