import type { Version } from '@bot-arena/contracts';
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { accountStore } from '../../account/useAccount.ts';
import { isSame } from '../../ranked/submission.ts';
import { programToRun } from '../../scripts/content.ts';
import { scriptStore } from '../../scripts/useScripts.ts';
import { Button } from '../../ui/Button.tsx';
import { readBotLinkState, scriptLink } from '../workshop/workshopLink.ts';

/**
 * The script in this browser that a version came from: the one it was submitted from, even if it has
 * changed since, or else one that is still the same. On another device there may be none. Then it's
 * a new block script, because blocks can be copied to text but not the other way.
 */
function scriptOf(version: Version, submittedFrom: string | null): string {
  scriptStore.refresh();
  const { scripts } = scriptStore.getSnapshot();
  const found =
    scripts.find(({ id }) => id === submittedFrom) ??
    scripts.find(({ name, content }) => {
      const script = programToRun(content);
      return script && isSame(version, { botName: name, script });
    });
  if (found) return found.id;
  const { botName: name, script: program } = version;
  return scriptStore.add({ name, content: { type: 'blocks', program } });
}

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
    if (isStill()) void navigate(scriptLink(scriptOf(version, readBotLinkState(location.state))));
    else void accountStore.look();
  };
  return (
    <Button variant={variant} onClick={open}>
      Improve this bot
    </Button>
  );
}
