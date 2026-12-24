// A page with a replay in the game's own frame, so that tests can show any match, also one that a
// player can't have. The workshop is there too, so that “Edit line N” leads somewhere. The game
// itself never includes it.
import { StrictMode, type ComponentProps } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import { Layout } from '../../src/layout/Layout.tsx';
import { WorkshopPage } from '../../src/pages/workshop/WorkshopPage.tsx';
import { Replay } from '../../src/replay/Replay.tsx';
import { lastChoice } from '../../src/replay/useViewerChoice.ts';
import '../../src/styles/global.css';
import { drawnArena } from './drawnArena.ts';

type Shown = ComponentProps<typeof Replay>;

const place = document.createElement('div');
document.body.append(place);
const root = createRoot(place);
let shown = 0;

/** At once, so that what a test does next can't reach the match before. */
function render(match: Shown | null) {
  shown += 1;
  flushSync(() => {
    root.render(
      <StrictMode>
        <BrowserRouter useTransitions={false}>
          <Routes>
            <Route element={<Layout />}>
              <Route
                path="replay-test"
                element={
                  <div style={{ height: 'calc(100vh - var(--header-height))' }}>
                    {match && <Replay key={shown} {...match} />}
                  </div>
                }
              />
              <Route path="workshop" element={<WorkshopPage />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </StrictMode>,
    );
  });
}
render(null);

const replay = {
  /** Shows a match in place of the one before it, in the view that the player is said to have chosen. */
  show: (match: Shown, view?: '3D arena' | '2D grid') => {
    if (view) lastChoice.is3D = view === '3D arena';
    render(match);
  },
  close: () => {
    render(null);
  },
  arena: drawnArena,
};
Object.assign(window, { replay });
export type ReplayPage = typeof replay;
