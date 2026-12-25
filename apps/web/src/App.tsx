import type { SignInError } from '@bot-arena/contracts';
import { lazy } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { Layout } from './layout/Layout.tsx';
import { HomePage } from './pages/home/HomePage.tsx';
import { SUBMIT_PATH } from './pages/ranked/rankedLink.ts';
import { RIVALS_PATH } from './pages/rivals/rivalsLink.ts';
import {
  loadArena,
  loadLeaderboard,
  loadRanked,
  loadReplays,
  loadRivals,
  loadWorkshop,
} from './screens.ts';
import { ButtonLink } from './ui/ButtonLink.tsx';
import { LoadBoundary } from './ui/LoadBoundary.tsx';
import { MessagePage } from './ui/MessagePage.tsx';

/** Scripts, their editors and replays are most of the app, and the home page needs none of it. */
const WorkshopPage = lazy(async () => ({ default: (await loadWorkshop()).WorkshopPage }));
const ReplaysPage = lazy(async () => ({ default: (await loadReplays()).ReplaysPage }));
const RivalsPage = lazy(async () => ({ default: (await loadRivals()).RivalsPage }));
const SubmitPage = lazy(async () => ({ default: (await loadRanked()).SubmitPage }));
const VersionPage = lazy(async () => ({ default: (await loadRanked()).VersionPage }));
const LeaderboardPage = lazy(async () => ({ default: (await loadLeaderboard()).LeaderboardPage }));
/** The arena comes at the same time as the page. If that fails, the replay tries again. */
const loadReplay = () => {
  loadArena().catch(() => undefined);
  return loadReplays();
};
const PracticeReplayPage = lazy(async () => ({ default: (await loadReplay()).PracticeReplayPage }));
const RankedReplayPage = lazy(async () => ({ default: (await loadReplay()).RankedReplayPage }));

/** Each `LoadBoundary` has a key, so that one that failed isn't taken over by the next screen. */
export function App({ signInError = null }: { signInError?: SignInError | null }) {
  return (
    // Without transitions, a bot choice shows at once instead of flicking back to the old one first.
    <BrowserRouter useTransitions={false}>
      <Routes>
        <Route element={<Layout signInError={signInError} />}>
          <Route index element={<HomePage />} />
          <Route
            path="workshop"
            element={
              <LoadBoundary key="The workshop" name="The workshop">
                <WorkshopPage />
              </LoadBoundary>
            }
          />
          <Route
            path={RIVALS_PATH}
            element={
              <LoadBoundary key="The rivals" name="The rivals’ screen">
                <RivalsPage />
              </LoadBoundary>
            }
          />
          <Route
            path={SUBMIT_PATH}
            element={
              <LoadBoundary key="The submit screen" name="The submit screen">
                <SubmitPage />
              </LoadBoundary>
            }
          />
          <Route
            path="ranked/:id"
            element={
              <LoadBoundary key="The ranking" name="The ranking">
                <VersionPage />
              </LoadBoundary>
            }
          />
          <Route
            path="replays"
            element={
              <LoadBoundary key="The list of replays" name="The list of replays">
                <ReplaysPage />
              </LoadBoundary>
            }
          />
          <Route
            path="replays/practice/:id"
            element={
              <LoadBoundary key="The replay" name="The replay">
                <PracticeReplayPage />
              </LoadBoundary>
            }
          />
          <Route
            path="replays/ranked/:id"
            element={
              <LoadBoundary key="The ranked replay" name="The replay">
                <RankedReplayPage />
              </LoadBoundary>
            }
          />
          <Route
            path="leaderboard"
            element={
              <LoadBoundary key="The leaderboard" name="The leaderboard">
                <LeaderboardPage />
              </LoadBoundary>
            }
          />
          <Route
            path="*"
            element={
              <MessagePage
                title="Page not found"
                message="There’s nothing at this address. Check the link, or start from the home page."
              >
                <ButtonLink variant="main" to="/">
                  Go to the home page
                </ButtonLink>
              </MessagePage>
            }
          />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
