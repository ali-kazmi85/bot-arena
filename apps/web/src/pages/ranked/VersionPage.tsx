import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { SignInLink } from '../../account/SignInLink.tsx';
import { accountStore, useAccount } from '../../account/useAccount.ts';
import { MessagePage } from '../../ui/MessagePage.tsx';
import { FollowVersion } from './FollowVersion.tsx';
import { CutOff, Loading } from './VersionMessages.tsx';

/** How long to wait before asking again who is signed in, in milliseconds. */
const PAUSE = 5_000;

/**
 * Design 06-ranked-result, and before that the ranking's progress, at one address. What it shows
 * belongs to the player who is signed in, and goes with them.
 */
export function VersionPage() {
  const { id = '' } = useParams();
  const account = useAccount();
  switch (account.kind) {
    case 'signed-in':
      return <FollowVersion key={`${account.me.id} ${id}`} id={id} />;
    case 'signed-out':
      return (
        <MessagePage
          title="Sign in to see this"
          message="Only the player who submitted a version can see how its ranking is going and its results. The ranking goes on without you."
        >
          <SignInLink variant="main">Sign in with Google</SignInLink>
        </MessagePage>
      );
    case 'loading':
    case 'unavailable':
      return <Waiting isCutOff={account.kind === 'unavailable'} />;
  }
}

/** Until the server says who is signed in. If it can't, it's asked again now and then. */
function Waiting({ isCutOff }: { isCutOff: boolean }) {
  const [wasCutOff, setWasCutOff] = useState(isCutOff);
  if (isCutOff && !wasCutOff) setWasCutOff(true);
  useEffect(() => {
    if (!isCutOff) return;
    const timer = setTimeout(() => void accountStore.look(), PAUSE);
    return () => {
      clearTimeout(timer);
    };
  }, [isCutOff]);
  return wasCutOff ? <CutOff onRetry={() => void accountStore.look()} /> : <Loading />;
}
