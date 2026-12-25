import type { MatchTrace } from '@bot-arena/contracts';
import { parseScript } from '@bot-arena/script';
import { useNavigate } from 'react-router';
import { accountStore } from '../../account/useAccount.ts';
import { firstOpponent } from '../../practice/firstOpponent.ts';
import { rivalProgress } from '../../practice/useBeaten.ts';
import type { PracticeSetup } from '../../practice/setup.ts';
import { practiceStore } from '../../practice/store.ts';
import type { Cast } from '../../replay/cast.ts';
import { shorten } from '../../replay/EditLink.tsx';
import type { EditPlace } from '../../replay/TurnScript.tsx';
import { textOf, type Content } from '../../scripts/content.ts';
import { scriptStore } from '../../scripts/useScripts.ts';
import { Button } from '../../ui/Button.tsx';
import { scriptOf } from '../ranked/scriptOf.ts';
import { scriptLink, type EditRequest } from '../workshop/workshopLink.ts';
import { castOpponent } from './rankedReplay.ts';
import styles from './ReplayPage.module.css';

interface Props extends EditPlace {
  submitted: Extract<MatchTrace, { builtIn: false }>;
  cast: Cast;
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
 * “Edit line N” and “Practice this start” for a version that was submitted. Both open the script in
 * this browser that is still the same, or make one: the player's script may have changed since, and
 * that one stays as it is.
 */
export function EditSubmitted({ submitted, seed, cast, isStill, last, practice }: Props) {
  const navigate = useNavigate();
  const { botName, script, versionNumber } = submitted;
  const known = castOpponent(cast);
  const open = (stateFor: (content: Content | undefined) => object) => {
    // The script stays in this browser, so it must be asked for by the player it belongs to.
    if (!isStill()) {
      void accountStore.look();
      return;
    }
    const id = scriptOf({ botName, script }, null);
    const { scripts } = scriptStore.getSnapshot();
    const content = scripts.find((saved) => saved.id === id)?.content;
    void navigate(scriptLink(id), { state: stateFor(content) });
  };
  const editLine = () => {
    open((content) => {
      const edit = content && last ? requestFor(content, last) : undefined;
      return { practice, ...(edit && { edit }) };
    });
  };
  const practiceStart = () => {
    // Against another player's bot, whoever the last practice match was against.
    const last = practiceStore.last()?.match.opponent;
    const opponent =
      known?.id ?? firstOpponent({ name: botName }, last, rivalProgress.getSnapshot());
    open(() => ({ practice: { seed, opponent } satisfies PracticeSetup }));
  };
  return (
    <>
      <p className={styles.version}>This is version {versionNumber}, as you submitted it.</p>
      <div className={styles.ways}>
        <Button variant="main" onClick={editLine}>
          {last ? `Edit line ${last.place.start.line}` : 'Edit script'}
        </Button>
        <Button
          variant="secondary"
          onClick={({ detail }) => {
            if (detail < 2) practiceStart();
          }}
        >
          Practice this start
        </Button>
      </div>
      <p className={styles.version}>
        {known
          ? `Practice is against ${known.name}, as in this match.`
          : 'Practice is against one of the game’s own bots, because other players’ scripts are private.'}
        {cast.you === 'B' && ' You start on the other side there, so the arena is turned around.'}
      </p>
    </>
  );
}
