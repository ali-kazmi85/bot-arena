import type { Version } from '@bot-arena/contracts';
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { accountStore } from '../../account/useAccount.ts';
import { Button } from '../../ui/Button.tsx';
import { scriptOf } from './scriptOf.ts';
import { readBotLinkState, scriptLink } from '../workshop/workshopLink.ts';

/** Opens the version's script in an editor. */
export function ImproveButton({
  version,
  variant,
}: {
  version: Version;
  variant: 'main' | 'text';
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [isStill] = useState(() => accountStore.hold());
  const open = () => {
    // The script stays in this browser, so it must be asked for by the player it belongs to.
    if (!isStill()) {
      void accountStore.look();
      return;
    }
    const { botName, script } = version;
    const submittedFrom = readBotLinkState(location.state);
    void navigate(scriptLink(scriptOf({ botName, script }, submittedFrom)));
  };
  return (
    <Button variant={variant} onClick={open}>
      Improve this bot
    </Button>
  );
}
