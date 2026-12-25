import type { StartTest } from '../../practice/startTest.ts';
import { idInTest } from '../../practice/watched.ts';
import { resultText } from '../../ranked/words.ts';
import { Marks } from '../../ui/Marks.tsx';
import { practiceReplayLink } from './replayLink.ts';

interface Props {
  id: string;
  test: StartTest;
  label?: string;
  /** How many results the player may see, if not all. */
  shown?: number;
  turned?: number | undefined;
  current?: number;
  onFollow?: (index: number) => void;
}

/** The ten matches of a test or a challenge, each to watch once its result is known. */
export function StartMarks({
  id,
  test: { starts },
  label = 'Matches of the test',
  shown = starts.length,
  ...marks
}: Props) {
  return (
    <Marks
      label={label}
      marks={starts.map(({ seed, outcome, ...result }, index) =>
        index < shown
          ? {
              to: practiceReplayLink(idInTest(id, index)),
              outcome,
              name: `Start ${index + 1}, seed ${seed}: ${resultText(outcome, result)}`,
            }
          : { name: `Start ${index + 1}: not turned over yet` },
      )}
      {...marks}
    />
  );
}
