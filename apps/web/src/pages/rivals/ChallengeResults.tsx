import type { Rival } from '@bot-arena/script/rivals';
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { useLocation } from 'react-router';
import { hasBeaten, isOver, isReached, rivalOf, type Challenge } from '../../practice/challenge.ts';
import { nextRival, type Beaten } from '../../practice/rivalProgress.ts';
import { rivalProgress } from '../../practice/useBeaten.ts';
import { STARTS } from '../../practice/startTest.ts';
import { challenges } from '../../practice/store.ts';
import { Button } from '../../ui/Button.tsx';
import { ButtonLink } from '../../ui/ButtonLink.tsx';
import { Marks } from '../../ui/Marks.tsx';
import { useFocusAfter } from '../../ui/useFocusAfter.ts';
import { useReveal } from '../../ui/useReveal.ts';
import { submitLink } from '../ranked/rankedLink.ts';
import { StartMarks } from '../replays/StartMarks.tsx';
import { ScriptName } from '../workshop/ScriptName.tsx';
import { scriptLink } from '../workshop/workshopLink.ts';
import styles from './ChallengeResults.module.css';
import { challengeNote, challengeText } from './words.ts';

/** A challenge whose matches are being played. */
export interface Playing {
  /** The player's bot. */
  name: string;
  rival: Rival;
}

interface Props {
  playing: Playing | null;
  /** The last challenge. */
  last: { id: string; match: Challenge } | null;
  /** The rivals that the page shows as beaten. */
  beaten: Beaten;
  /** The script to go on with. */
  scriptId: string;
  /** Turns over the results up to this one. */
  onShow: (shown: number) => void;
}

const LABEL = 'Matches of the challenge';
const nothingYet = Array.from({ length: STARTS }, (_, index) => ({
  name: `Start ${index + 1}: not turned over yet`,
}));
/** Half a second for each, whatever is under it. */
const pauseBefore = () => 500;

/** The mark that was followed from each visit, for going back to it. */
const followed = new Map<string, number>();

/** The ten squares of a challenge, turned over one at a time, with the count so far. */
export function ChallengeResults({ playing, last, beaten, scriptId, onShow }: Props) {
  const { key } = useLocation();
  const area = useRef<HTMLElement>(null);
  const count = useRef<HTMLParagraphElement>(null);
  const isHidden = playing !== null || (last !== null && !isOver(last.match));
  const total = playing || !last ? 0 : STARTS;
  const shown = useReveal({ shown: last?.match.shown ?? 0, total, pauseBefore, onShow });
  const { target, button } = useFocusAfter<HTMLHeadingElement>(isHidden);
  /** Only those that are turned over from here on move. */
  const [opened, setOpened] = useState({ id: last?.id, shown });
  if (opened.id !== last?.id) setOpened({ id: last?.id, shown });

  // They can be below the end of the window.
  useEffect(() => {
    if (isHidden) area.current?.scrollIntoView({ block: 'nearest' });
  }, [isHidden]);
  // The last words are longer. This does nothing if they're in the window.
  const wasHidden = useRef(isHidden);
  useEffect(() => {
    if (wasHidden.current && !isHidden) count.current?.scrollIntoView({ block: 'nearest' });
    wasHidden.current = isHidden;
  }, [isHidden]);
  // Back from one of the matches, to the mark that led there.
  useEffect(() => {
    const index = followed.get(key);
    if (index !== undefined) area.current?.querySelectorAll('a')[index]?.focus();
  }, [key]);

  const who = playing ?? (last && { name: last.match.name, rival: rivalOf(last.match) });
  if (!who) return null;
  const match = playing || !last ? null : { ...last.match, shown };
  const note = match && challengeNote(match);
  return (
    <section className={styles.results} ref={area} aria-labelledby="challenge">
      <h2 id="challenge" ref={target} tabIndex={-1}>
        <ScriptName name={who.name} /> against {who.rival.name}
      </h2>
      <div className={styles.row}>
        {last && match ? (
          <StartMarks
            id={last.id}
            test={match}
            label={LABEL}
            shown={shown}
            turned={shown > opened.shown ? shown - 1 : undefined}
            onFollow={(index) => followed.set(key, index)}
          />
        ) : (
          <Marks label={LABEL} marks={nothingYet} />
        )}
        {isHidden && (
          <Button
            {...button}
            variant="secondary"
            aria-disabled={match === null}
            onClick={() => {
              if (match) onShow(STARTS);
            }}
          >
            Show all
          </Button>
        )}
        {match && <NextStep challenge={match} {...{ beaten, scriptId }} />}
      </div>
      <p
        className={`${styles.count} ${match && isReached(match) ? styles.reached : ''}`}
        ref={count}
      >
        {match ? challengeText(match, beaten) : `Playing ${STARTS} matches…`}
      </p>
      {note !== null && <p>{note}</p>}
      {match && isOver(match) && (
        <>
          <NotSaved id={last?.id ?? ''} />
          <p>Select a square to watch its match. W is a win, D a draw and L a loss.</p>
        </>
      )}
    </section>
  );
}

/** What to do about the result, beside it. While a square is left, there is nothing. */
function NextStep(props: { challenge: Challenge; beaten: Beaten; scriptId: string }) {
  const { challenge, beaten, scriptId } = props;
  const isBeaten = hasBeaten(challenge);
  if (isBeaten === null) return null;
  // By the second click of a double click on “Show all”, this is where that was.
  const onClick = (event: MouseEvent) => {
    if (event.detail > 1) event.preventDefault();
  };
  if (!isBeaten) {
    return (
      <ButtonLink variant="secondary" to={scriptLink(scriptId)} onClick={onClick}>
        Improve this bot
      </ButtonLink>
    );
  }
  if (nextRival(new Set([...beaten, challenge.opponent]))) return null;
  return (
    <ButtonLink variant="main" to={submitLink(scriptId)} onClick={onClick}>
      Submit to ranked play
    </ButtonLink>
  );
}

function NotSaved({ id }: { id: string }) {
  if (rivalProgress.hasUnsaved()) {
    return <p>This browser can’t store which rivals you’ve beaten, so it’s gone after a reload.</p>;
  }
  const { match, ...found } = challenges.find(id);
  if (match && 'problem' in found && found.problem !== null) {
    return <p>This browser can’t store the challenge, so its matches are gone after a reload.</p>;
  }
  return null;
}
