import { useMemo, type MouseEvent } from 'react';
import { scriptLink, type EditRequest } from '../pages/workshop/workshopLink.ts';
import type { PracticeSetup } from '../practice/setup.ts';
import { sameContent } from '../scripts/content.ts';
import { useScripts } from '../scripts/useScripts.ts';
import { ButtonLink } from '../ui/ButtonLink.tsx';
import type { MatchScript, ShownScript } from './matchScript.ts';
import type { RanLines } from './ranLines.ts';

interface Props {
  own: MatchScript;
  lines: ShownScript['lines'];
  last: RanLines['last'];
  /** How to play this match again, which the workshop's practice panel then starts with. */
  practice: PracticeSetup | null;
}

const LONGEST_QUOTE = 60;

/** By the second click of a double click on “Run match”, this link is where that button was. */
const ignoreSecondClick = (event: MouseEvent) => {
  if (event.detail > 1) event.preventDefault();
};

/** A line of a script, as a message can quote it. */
export const shorten = (text: string) => {
  const characters = Array.from(text.trim());
  return characters.length <= LONGEST_QUOTE
    ? characters.join('')
    : `${characters.slice(0, LONGEST_QUOTE).join('')}…`;
};

/** Opens the player's script as it is now, at the line where it stopped in this turn. */
export function EditLink({ own: { id, content }, lines, last, practice }: Props) {
  const { scripts, removed, unreadable } = useScripts();
  const now = scripts.find((script) => script.id === id)?.content ?? removed.get(id)?.content;
  const hasChanged = useMemo(() => !now || !sameContent(now, content), [now, content]);

  if (!now && !unreadable.some((script) => script.id === id)) {
    return <p>This script is no longer in this browser, so it can’t be edited.</p>;
  }
  // The workshop explains a script that it can't read.
  if (!last) {
    return (
      <ButtonLink
        variant="main"
        to={scriptLink(id)}
        state={{ practice }}
        onClick={ignoreSecondClick}
      >
        Edit script
      </ButtonLink>
    );
  }
  const { line, column } = last.place.start;
  const edit: EditRequest = {
    node: last.node,
    line,
    column,
    was: shorten(lines[line - 1] ?? ''),
    hasChanged,
  };
  return (
    <ButtonLink
      variant="main"
      to={scriptLink(id)}
      state={{ edit, practice }}
      onClick={ignoreSecondClick}
    >
      Edit line {line}
    </ButtonLink>
  );
}
