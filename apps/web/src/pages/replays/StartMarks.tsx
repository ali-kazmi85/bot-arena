import type { StartTest } from '../../practice/startTest.ts';
import { idInTest } from '../../practice/watched.ts';
import { resultText } from '../../ranked/words.ts';
import { Marks } from '../../ui/Marks.tsx';
import { practiceReplayLink } from './replayLink.ts';

interface Props {
  id: string;
  test: StartTest;
  current?: number;
  onFollow?: (index: number) => void;
}

/** The ten matches of a test, each to watch. */
export function StartMarks({ id, test, ...marks }: Props) {
  return (
    <Marks
      label="Matches of the test"
      marks={test.starts.map(({ seed, outcome, ...result }, index) => ({
        to: practiceReplayLink(idInTest(id, index)),
        outcome,
        name: `Start ${index + 1}, seed ${seed}: ${resultText(outcome, result)}`,
      }))}
      {...marks}
    />
  );
}
