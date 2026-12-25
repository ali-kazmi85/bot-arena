import type { Rival } from '@bot-arena/script/rivals';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { hasBeaten, isOver, type Challenge } from '../../practice/challenge.ts';
import { ladderOf } from '../../practice/rivalProgress.ts';
import { newSeeds } from '../../practice/seed.ts';
import { playStarts, STARTS } from '../../practice/startTest.ts';
import { challenges } from '../../practice/store.ts';
import { rivalProgress, useBeaten } from '../../practice/useBeaten.ts';
import { fetchAhead, loadArena, loadReplays, loadWorkshop } from '../../screens.ts';
import { programToRun, type Script } from '../../scripts/content.ts';
import { useScripts } from '../../scripts/useScripts.ts';
import { ButtonLink } from '../../ui/ButtonLink.tsx';
import { MessagePage } from '../../ui/MessagePage.tsx';
import { usePageTitle } from '../../ui/usePageTitle.ts';
import { whyNotRun } from '../workshop/messages.ts';
import { SaveNotice } from '../workshop/SaveNotice.tsx';
import { ScriptMissing } from '../workshop/ScriptMissing.tsx';
import { ScriptName } from '../workshop/ScriptName.tsx';
import { scriptLink } from '../workshop/workshopLink.ts';
import { ChallengeResults, type Playing } from './ChallengeResults.tsx';
import { RivalCard } from './RivalCard.tsx';
import styles from './RivalsPage.module.css';
import { extraHint, heardText, startText } from './words.ts';

/** The ladder of practice: three rivals, and a challenge of ten starts against one of them. */
export function RivalsPage() {
  const [search] = useSearchParams();
  const { scripts, removed } = useScripts();
  const id = search.get('script');
  if (id === null) {
    return (
      <MessagePage
        title="Rivals"
        message="Open the script that you want to take on the rivals with. “Rivals” is below “Run match”."
      >
        <ButtonLink variant="main" to="/workshop">
          See your scripts
        </ButtonLink>
      </MessagePage>
    );
  }
  const saved = scripts.find((script) => script.id === id);
  const script = saved ?? removed.get(id);
  if (!script) return <ScriptMissing id={id} />;
  return (
    <>
      <SaveNotice script={saved} />
      <Ladder key={id} id={id} script={script} />
    </>
  );
}

function Ladder({ id, script }: { id: string; script: Script }) {
  usePageTitle('Rivals');
  const { name, content } = script;
  const problem = useMemo(() => whyNotRun(content, 0), [content]);
  const program = useMemo(() => programToRun(content), [content]);
  const { scripts } = useScripts();
  const beaten = useBeaten();
  // The last one in this browser, whichever script it was with. It goes on where the player left.
  const [last, setLast] = useState(() => challenges.last());
  const [playing, setPlaying] = useState<Playing | null>(null);
  const stop = useRef<(() => void) | null>(null);
  // A challenge that isn't played when the player leaves is dropped.
  useEffect(
    () => () => {
      stop.current?.();
      stop.current = null;
    },
    [],
  );
  useEffect(() => {
    fetchAhead(loadWorkshop, loadReplays, loadArena);
  }, []);

  const isBusy = playing !== null || (last !== null && !isOver(last.match));
  // Another tab can be ahead with the same challenge, and mustn't tell how it ends.
  const [known, setKnown] = useState(beaten);
  if (!isBusy && known !== beaten) setKnown(beaten);
  /** Whether a challenge went on here, so that its end is news. An old one is part of the page. */
  const [isNews, setIsNews] = useState(isBusy);
  if (isBusy && !isNews) setIsNews(true);
  let heard = '';
  if (playing) heard = startText(playing.rival);
  else if (isNews && last) heard = heardText(last.match, known);

  const challenge = (rival: Rival) => {
    if (problem !== null || stop.current) return;
    // One is still being turned over, here or since a moment ago in another tab. It has to be seen
    // first, or a win could be lost.
    const unfinished = challenges.unfinished();
    if (unfinished) {
      setLast(challenges.last());
      return;
    }
    setPlaying({ name, rival });
    const setup = { opponent: rival.id, seeds: newSeeds(STARTS) };
    stop.current = playStarts(id, script, setup, (test) => {
      stop.current = null;
      setPlaying(null);
      if (!test) return;
      challenges.add({ ...test, opponent: rival.id, shown: 0 });
      setLast(challenges.last());
    });
  };
  const show = (shown: number) => {
    if (!last) return;
    const match: Challenge = challenges.show(last.id, last.match, shown);
    setLast({ ...last, match });
    if (hasBeaten(match) === true) rivalProgress.beat(match.opponent);
  };

  return (
    <div className={styles.page}>
      {/* Here from the start, because a screen reader only hears what changes in it. */}
      <span className={styles.spoken} role="status">
        {heard}
      </span>
      <div className={styles.top}>
        <h1>Rivals</h1>
        <ButtonLink variant="text" to={scriptLink(id)}>
          Edit script
        </ButtonLink>
      </div>
      <p className={styles.intro}>
        <ScriptName name={name} /> takes them on in order. Each challenge has {STARTS} new starts,
        and a draw isn’t a win.
      </p>
      <p className={styles.problem} id="rivals-problem">
        {problem}
      </p>
      <ol className={styles.ladder} aria-label="Rivals">
        {ladderOf(known).map(({ rival, status }, index, all) => (
          <RivalCard
            key={rival.id}
            {...{ rival, status }}
            place={index + 1}
            before={all[index - 1]?.rival.name}
            extra={extraHint(rival.id, program)}
            isDisabled={isBusy || problem !== null}
            problemId="rivals-problem"
            onChallenge={() => {
              challenge(rival);
            }}
          />
        ))}
      </ol>
      {(playing ?? last) && (
        <ChallengeResults
          {...{ playing, last, beaten: known }}
          // The one that played, unless it's gone by now.
          scriptId={scripts.find((one) => one.id === last?.match.script.id)?.id ?? id}
          onShow={show}
        />
      )}
    </div>
  );
}
