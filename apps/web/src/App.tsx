import type { SignInError } from '@bot-arena/contracts';
import { lazy } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { Layout } from './layout/Layout.tsx';
import { HomePage } from './pages/home/HomePage.tsx';
import { SUBMIT_PATH } from './pages/ranked/rankedLink.ts';
import { loadArena, loadRanked, loadReplays, loadWorkshop } from './screens.ts';
import { ButtonLink } from './ui/ButtonLink.tsx';
import { LoadBoundary } from './ui/LoadBoundary.tsx';
import { MessagePage } from './ui/MessagePage.tsx';

/** Scripts, their editors and replays are most of the app, and the home page needs none of it. */
const WorkshopPage = lazy(async () => ({ default: (await loadWorkshop()).WorkshopPage }));
const ReplaysPage = lazy(async () => ({ default: (await loadReplays()).ReplaysPage }));
const SubmitPage = lazy(async () => ({ default: (await loadRanked()).SubmitPage }));
const VersionPage = lazy(async () => ({ default: (await loadRanked()).VersionPage }));
const PracticeReplayPage = lazy(async () => {
  // At the same time, so that the arena is there with the page. If it fails, the replay tries again.
  loadArena().catch(() => undefined);
  return { default: (await loadReplays()).PracticeReplayPage };
});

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
          {/* #35 builds this screen. */}
          <Route
            path="leaderboard"
            element={
              <MessagePage
                title="Leaderboard"
                message="The leaderboard isn’t ready yet. Until then, a bot’s ranked results say which place it’s in."
              >
                <ButtonLink variant="main" to="/">
                  Choose a bot
                </ButtonLink>
              </MessagePage>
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
