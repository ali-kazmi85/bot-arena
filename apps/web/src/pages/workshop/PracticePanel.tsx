import { builtInBots, findBuiltInBot } from '@bot-arena/script/bots';
import { useId, useRef, useState, type MouseEvent } from 'react';
import { randomSeed, readSeed } from '../../practice/seed.ts';
import { FIRST_OPPONENT, type PracticeSetup } from '../../practice/setup.ts';
import { practiceStore } from '../../practice/store.ts';
import { Button } from '../../ui/Button.tsx';
import styles from './PracticePanel.module.css';

interface Props {
  scriptId: string;
  /** What to start with, if the player came from a match. Read once. */
  initial: PracticeSetup | null;
  /** Why the script can't run, or `null` if it can. */
  problem: string | null;
  /** Does nothing if the script can't run. */
  onRun: (setup: PracticeSetup) => void;
  /** Leads on to submitting the script. */
  onSubmit: (event: MouseEvent) => void;
}

/** What this script last ran with, or else the last opponent on a new seed. */
function firstSetup(scriptId: string): PracticeSetup {
  const same = practiceStore.last(scriptId)?.match;
  if (same) return same;
  return {
    opponent: practiceStore.last()?.match.opponent ?? FIRST_OPPONENT,
    seed: randomSeed(),
  };
}

/** Chooses the opponent and the seed of a practice match, and runs it. Or goes on to ranked play. */
export function PracticePanel({ scriptId, initial, problem, onRun, onSubmit }: Props) {
  const id = useId();
  const [{ opponent, seed: firstSeed }] = useState(() => initial ?? firstSetup(scriptId));
  const [chosen, setChosen] = useState(opponent);
  const [typed, setTyped] = useState(firstSeed);
  /** Only after a try, so that nothing is called wrong while it's still being typed. */
  const [showsProblem, setShowsProblem] = useState(false);
  const [lastSeed, setLastSeed] = useState(() => practiceStore.last()?.match.seed);
  const field = useRef<HTMLInputElement>(null);
  const read = readSeed(typed);
  const seedProblem = showsProblem && 'problem' in read ? read.problem : null;

  const pick = (seed: string) => {
    setTyped(seed);
    setShowsProblem(false);
  };

  return (
    <form
      className={styles.panel}
      aria-labelledby={`${id}-heading`}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setShowsProblem('problem' in read);
        if ('problem' in read) field.current?.focus();
        else onRun({ seed: read.seed, opponent: chosen });
      }}
    >
      <h2 id={`${id}-heading`}>Practice match</h2>
      <div className={styles.field}>
        <label htmlFor={`${id}-opponent`}>Opponent</label>
        <select
          id={`${id}-opponent`}
          value={chosen}
          onChange={({ currentTarget: { value } }) => {
            setChosen(findBuiltInBot(value)?.id ?? chosen);
          }}
        >
          {builtInBots.map((bot) => (
            <option key={bot.id} value={bot.id}>
              {bot.name}
            </option>
          ))}
        </select>
      </div>
      <div className={styles.field}>
        <label htmlFor={`${id}-seed`}>Seed</label>
        <div className={styles.seed}>
          <input
            id={`${id}-seed`}
            ref={field}
            value={typed}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-invalid={seedProblem !== null}
            aria-describedby={`${id}-seed-problem`}
            onChange={({ currentTarget: { value } }) => {
              setTyped(value);
              if ('seed' in readSeed(value)) setShowsProblem(false);
            }}
          />
          <Button
            variant="secondary"
            aria-label="Random seed"
            onClick={() => {
              pick(randomSeed());
            }}
          >
            Random
          </Button>
          <Button
            variant="secondary"
            aria-label="Last seed"
            aria-disabled={lastSeed === undefined}
            onClick={() => {
              // Another tab may have run a match since.
              const seed = practiceStore.last()?.match.seed;
              setLastSeed(seed);
              if (seed !== undefined) pick(seed);
            }}
          >
            Last
          </Button>
        </div>
        <p className={styles.problem} id={`${id}-seed-problem`}>
          {seedProblem}
        </p>
      </div>
      <div className={styles.run}>
        <Button
          variant="main"
          type="submit"
          // A disabled button would lose the focus, and couldn't be asked why.
          aria-disabled={problem !== null}
          aria-describedby={`${id}-problem`}
          onClick={(event) => {
            // By the second click of a double click on “Edit line N”, this button is where that was.
            if (event.detail > 1) event.preventDefault();
          }}
        >
          Run match
        </Button>
        <p className={styles.problem} id={`${id}-problem`}>
          {problem}
        </p>
        {problem === null && (
          <Button variant="text" onClick={onSubmit}>
            Submit to ranked play
          </Button>
        )}
      </div>
    </form>
  );
}
