import { useSearchParams } from 'react-router';
import { SignInLink } from '../../account/SignInLink.tsx';
import { accountStore, useAccount } from '../../account/useAccount.ts';
import { Button } from '../../ui/Button.tsx';
import { usePageTitle } from '../../ui/usePageTitle.ts';
import { PracticeMatches } from './PracticeMatches.tsx';
import { RankedMatches } from './RankedMatches.tsx';
import styles from './ReplaysPage.module.css';

/**
 * What the player can watch: the practice matches in this browser, and their ranked matches. Older
 * pages of the ranked ones have an address of their own, and only them.
 */
export function ReplaysPage() {
  usePageTitle('Replays');
  const [search] = useSearchParams();
  const before = search.get('before');
  const account = useAccount();
  const isOlder = before !== null && account.kind === 'signed-in';
  return (
    <div className={styles.page}>
      <h1>Replays</h1>
      {!isOlder && <PracticeMatches />}
      <section className={styles.section} aria-labelledby="ranked">
        <h2 id="ranked">Ranked matches</h2>
        {account.kind === 'signed-in' && (
          <RankedMatches key={account.me.id} me={account.me} before={before} />
        )}
        {account.kind === 'loading' && <p role="status">Your account is loading…</p>}
        {account.kind === 'signed-out' && (
          <div className={styles.way}>
            <p>Sign in to see your ranked matches. Anyone’s latest one is on the leaderboard.</p>
            <SignInLink>Sign in with Google</SignInLink>
          </div>
        )}
        {account.kind === 'unavailable' && (
          <div className={styles.way}>
            <p>Your account can’t be reached, so your ranked matches can’t be listed right now.</p>
            <Button variant="secondary" onClick={() => void accountStore.look()}>
              Try again
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}
