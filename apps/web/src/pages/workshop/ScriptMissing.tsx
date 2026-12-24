import { useScripts } from '../../scripts/useScripts.ts';
import { ButtonLink } from '../../ui/ButtonLink.tsx';
import { MessagePage } from '../../ui/MessagePage.tsx';

/** For an address that names a script which this browser doesn't have, or can't read. */
export function ScriptMissing({ id }: { id: string }) {
  const { unreadable } = useScripts();
  const isUnreadable = unreadable.some((script) => script.id === id);
  return (
    <MessagePage
      title={isUnreadable ? 'This script can’t be read' : 'Script not found'}
      message={
        isUnreadable
          ? 'It’s still in this browser. You can export or delete it from your scripts.'
          : 'It isn’t in this browser. Scripts stay in the browser they were made in, and this one may have been deleted.'
      }
    >
      <ButtonLink variant="main" to="/">
        Choose a bot
      </ButtonLink>
      <ButtonLink variant="text" to="/workshop">
        See your scripts
      </ButtonLink>
    </MessagePage>
  );
}
