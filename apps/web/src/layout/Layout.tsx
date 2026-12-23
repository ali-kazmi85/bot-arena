import { useEffect, useRef } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import styles from './Layout.module.css';

/** The header, and the current screen below it. */
export function Layout() {
  const { pathname, search } = useLocation();
  const address = pathname + search;
  const main = useRef<HTMLElement>(null);
  const shown = useRef(address);

  // A new page load moves focus to the top of the page, but a route change doesn't: focus would be
  // lost with the link that was followed, and a screen reader would stay silent.
  // Choosing a bot replaces the home page's history entry but keeps its address, so focus stays.
  useEffect(() => {
    if (shown.current === address) return;
    shown.current = address;
    // An editor that opened at once may have put the player at a line already.
    if (!main.current?.contains(document.activeElement)) main.current?.focus();
  }, [address]);

  return (
    <>
      <header className={styles.header}>
        <Link className={styles.brand} to="/">
          <svg className={styles.logo} viewBox="0 0 24 24" aria-hidden="true">
            <path d="M2 2h20v14l-6 6H2z" />
            <path d="M7 7l9.5 5L7 17z" />
          </svg>
          Bot Arena
        </Link>
        <nav className={styles.nav} aria-label="Main">
          <NavLink to="/workshop">Workshop</NavLink>
          <NavLink to="/replays">Replays</NavLink>
          <NavLink to="/leaderboard">Leaderboard</NavLink>
        </nav>
      </header>
      <main className={styles.main} ref={main} tabIndex={-1}>
        <Outlet />
      </main>
    </>
  );
}
