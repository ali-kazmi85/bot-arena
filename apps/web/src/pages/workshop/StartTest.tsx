import { isWonByEnergy } from '@bot-arena/contracts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { newSeeds } from '../../practice/seed.ts';
import type { PracticeSetup } from '../../practice/setup.ts';
import {
  countOf,
  findBefore,
  playStarts,
  seedsOf,
  STARTS,
  type StartTest,
} from '../../practice/startTest.ts';
import { opponentName } from '../../practice/opponents.ts';
import { startTests } from '../../practice/store.ts';
import { countText, energyNote } from '../../ranked/words.ts';
import { Room } from '../../replay/Words.tsx';
import { sameContent, type Content, type Script } from '../../scripts/content.ts';
import { StartMarks } from '../replays/StartMarks.tsx';
import styles from './StartTest.module.css';

interface Shown {
  id: string;
  test: StartTest;
  /** What the version of the script before it could be, from the same starts. */
  earlier: StartTest[];
  /** The one of them that it's compared with, `null` for none, or `undefined` until that is known. */
  before: StartTest | null | undefined;
  isSaved: boolean;
}

function show(id: string): Shown | null {
  const found = startTests.find(id);
  if (!found.match) return null;
  const earlier = startTests.earlier(id);
  return {
    ...{ id, test: found.match, earlier },
    before: earlier.length > 0 ? undefined : null,
    isSaved: found.problem === null,
  };
}

/** The last test of a script, and how to run another. */
export function useStartTest(scriptId: string) {
  const [shown, setShown] = useState(() => {
    const last = startTests.last(scriptId);
    return last && show(last.id);
  });
  const [isPlaying, setIsPlaying] = useState(false);
  /** The test that this visit ran last. It's shown once it's known what to compare it with. */
  const [ran, setRan] = useState<Shown | null>(null);
  const isRunning = isPlaying || ran !== null;
  const stop = useRef<(() => void) | null>(null);
  // A test that isn't done when the player leaves is dropped.
  useEffect(
    () => () => {
      stop.current?.();
      stop.current = null;
    },
    [],
  );
  const next = ran ?? shown;
  useEffect(() => {
    if (isPlaying || next?.before !== undefined || !next) return undefined;
    return findBefore(next.test, next.earlier, (before) => {
      // Nothing of a new test has been seen yet, so it needs no room for what isn't there.
      setShown({ ...next, before, earlier: ran && !before ? [] : next.earlier });
      setRan(null);
    });
  }, [next, ran, isPlaying]);

  /** Plays the starts of the last test again, so that the two can be compared, or ten new ones. */
  const run = (script: Script, opponent: PracticeSetup['opponent'], starts: 'same' | 'new') => {
    if (stop.current || ran) return;
    const last = shown ? seedsOf(shown.test) : [];
    const seeds = starts === 'same' && shown ? last : newSeeds(STARTS, last);
    setIsPlaying(true);
    stop.current = playStarts(scriptId, script, { opponent, seeds }, (test) => {
      stop.current = null;
      setIsPlaying(false);
      if (!test) return;
      const now = show(startTests.keep(test));
      if (now?.before === undefined) setRan(now);
      else setShown(now);
    });
  };
  return { shown, isRunning, run };
}

/** The mark that was followed from each visit to a script, for going back to it. */
const followed = new Map<string, number>();

interface Props {
  shown: Shown | null;
  isRunning: boolean;
  /** The script as it is now. */
  content: Content;
}

/** How the ten matches went, each to watch, and how the version before did. */
export function TestResults({ shown, isRunning, content }: Props) {
  const { key } = useLocation();
  const results = useRef<HTMLDivElement>(null);
  const isFirst = useRef(true);
  const test = shown?.test;
  const hasChanged = useMemo(
    () => test !== undefined && !sameContent(test.script.content, content),
    [test, content],
  );

  // Back from one of the matches, to the mark that led there.
  useEffect(() => {
    const index = followed.get(key);
    if (index !== undefined) results.current?.querySelectorAll('a')[index]?.focus();
  }, [key]);
  // They can be below the end of the panel. Someone who has gone on to something else stays there.
  useEffect(() => {
    if (isFirst.current) {
      isFirst.current = false;
      return;
    }
    const { current } = results;
    if (current?.closest('form')?.contains(document.activeElement)) {
      current.scrollIntoView({ block: 'nearest' });
    }
  }, [isRunning, test]);

  const note = energyNote(test?.starts.filter(({ reason }) => isWonByEnergy(reason)).length ?? 0);
  const against = test && opponentName(test.opponent);
  const comparison = (before: StartTest) =>
    `Before your changes, from the same starts: ${countText(countOf(before))}`;
  return (
    <div className={styles.results} ref={results}>
      <div role="status">
        {isRunning ? (
          <p>Playing {STARTS} matches…</p>
        ) : (
          test && (
            <>
              <p>
                <strong>{countText(countOf(test))}</strong> against {against}
              </p>
              {note !== null && <p>{note}</p>}
              {shown.before ? (
                <p>{comparison(shown.before)}</p>
              ) : (
                // Its place is kept, so that nothing moves below it, whatever comes.
                shown.earlier[0] && <Room sentence={[comparison(shown.earlier[0])]} />
              )}
            </>
          )
        )}
      </div>
      {test && (
        <>
          <StartMarks id={shown.id} test={test} onFollow={(index) => followed.set(key, index)} />
          {hasChanged && <p>You have changed the script since this test.</p>}
          {!shown.isSaved && <p>This browser can’t store the test, so it’s gone after a reload.</p>}
          <p className={styles.hint}>
            Select one to watch it. Testing again plays the same ten, so you can compare.
          </p>
        </>
      )}
    </div>
  );
}
