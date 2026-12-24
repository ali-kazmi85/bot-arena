import type { MatchTrace } from '@bot-arena/contracts';
import { parseScript } from '@bot-arena/script';
import { useNavigate } from 'react-router';
import { accountStore } from '../../account/useAccount.ts';
import { shorten } from '../../replay/EditLink.tsx';
import type { EditPlace } from '../../replay/TurnScript.tsx';
import { textOf, type Content } from '../../scripts/content.ts';
import { scriptStore } from '../../scripts/useScripts.ts';
import { Button } from '../../ui/Button.tsx';
import { scriptOf } from '../ranked/scriptOf.ts';
import { scriptLink, type EditRequest } from '../workshop/workshopLink.ts';
import styles from './ReplayPage.module.css';

interface Props extends EditPlace {
  submitted: Extract<MatchTrace, { builtIn: false }>;
  /** Whether the browser still has the sign-in that the script was asked for with. */
  isStill: () => boolean;
}

/** Where a node is in a script that has the same program, but maybe comments and other line breaks. */
function requestFor(
  content: Content,
  { node, place }: NonNullable<EditPlace['last']>,
): EditRequest | undefined {
  const { line, column } =
    (content.type === 'text' ? parseScript(content.text).positions.get(node)?.start : undefined) ??
    place.start;
  const was = shorten(textOf(content).split(/\r\n?|\n/)[line - 1] ?? '');
  return { node, line, column, was, hasChanged: false };
}

/**
 * “Edit line N” for a version that was submitted. It opens the script in this browser that is still
 * the same, or makes one: the player's script may have changed since, and that one stays as it is.
 */
export function EditSubmitted({ submitted, isStill, last, practice }: Props) {
  const navigate = useNavigate();
  const { botName, script, versionNumber } = submitted;
  const open = () => {
    // The script stays in this browser, so it must be asked for by the player it belongs to.
    if (!isStill()) {
      void accountStore.look();
      return;
    }
    const id = scriptOf({ botName, script }, null);
    const { scripts } = scriptStore.getSnapshot();
    const content = scripts.find((saved) => saved.id === id)?.content;
    const edit = content && last ? requestFor(content, last) : undefined;
    void navigate(scriptLink(id), { state: { practice, ...(edit && { edit }) } });
  };
  return (
    <>
      <p className={styles.version}>This is version {versionNumber}, as you submitted it.</p>
      <Button variant="main" onClick={open}>
        {last ? `Edit line ${last.place.start.line}` : 'Edit script'}
      </Button>
    </>
  );
}
