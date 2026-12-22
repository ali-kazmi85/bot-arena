import { BrowserRouter, Route, Routes } from 'react-router';
import { Layout } from './layout/Layout.tsx';
import { HomePage } from './pages/home/HomePage.tsx';
import { WorkshopPage } from './pages/workshop/WorkshopPage.tsx';
import { ButtonLink } from './ui/ButtonLink.tsx';
import { MessagePage } from './ui/MessagePage.tsx';

const chooseBot = (
  <ButtonLink variant="main" to="/">
    Choose a bot
  </ButtonLink>
);

export function App() {
  return (
    // Without transitions, a bot choice shows at once instead of flicking back to the old one first.
    <BrowserRouter useTransitions={false}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<HomePage />} />
          <Route path="workshop" element={<WorkshopPage />} />
          {/* #35 builds these two screens. */}
          <Route
            path="replays"
            element={
              <MessagePage title="Replays" message="There are no replays to watch yet.">
                {chooseBot}
              </MessagePage>
            }
          />
          <Route
            path="leaderboard"
            element={
              <MessagePage title="Leaderboard" message="Ranked play hasn’t started yet.">
                {chooseBot}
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
