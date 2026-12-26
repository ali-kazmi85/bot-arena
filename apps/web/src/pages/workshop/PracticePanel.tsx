import { MAX_TURNS } from '@bot-arena/contracts';
import { builtInBots } from '@bot-arena/script/bots';
import { useId, useRef, useState, type MouseEvent } from 'react';
import { firstOpponent } from '../../practice/firstOpponent.ts';
import { isUnlocked, ladderOf, nextRival, type Beaten } from '../../practice/rivalProgress.ts';
import { NEW_START, newSeeds, randomSeed, readSeed } from '../../practice/seed.ts';
import { opponentSchema } from '../../practice/opponents.ts';
import { MAX_TYPED, type PracticeSetup } from '../../practice/setup.ts';
import { STARTS } from '../../practice/startTest.ts';
import { practiceStore, startTests } from '../../practice/store.ts';
import { useBeaten } from '../../practice/useBeaten.ts';
import { textOf, type Content, type Script } from '../../scripts/content.ts';
import { Button } from '../../ui/Button.tsx';
import styles from './PracticePanel.module.css';
import { TestResults, useStartTest } from './StartTest.tsx';
import { noteSetup } from './workshopLink.ts';

interface Props {
  scriptId: string;
  /** The bot's name. */
  name: string;
  /** What to start with, if the player came from a match. Read once. */
  initial: PracticeSetup | null;
  /** The script as it is now. */
  content: Content;
  /** Why the script can't run, or `null` if it can. */
  problem: string | null;
  /** Does nothing if the script can't run. */
  onRun: (setup: PracticeSetup) => void;
  /** Gives the script to test, with its last change. `null` if the player has to see it first. */
  onTest: (setup: PracticeSetup) => Script | null;
  /** Leads on to the rivals. */
  onRivals: () => void;
  /** Leads on to submitting the script. */
  onSubmit: () => void;
}

const WINNING = `Destroy the other bot, or have more health after turn ${MAX_TURNS}. On equal health, the bot that took more energy wins.`;
const SEED_HINT =
  'Sets where bots and energy start. Keep it for the same start again. Walls never move.';

/** What this script last ran with, or else the last opponent on a new seed. */
function firstSetup({ scriptId, name, content }: Props, beaten: Beaten): PracticeSetup {
  const match = practiceStore.last(scriptId);
  const test = startTests.last(scriptId);
  const last = test && test.playedAt > (match?.playedAt ?? 0) ? test : match;
  const { opponent: lastOpponent } = last?.match ?? practiceStore.last()?.match ?? {};
  const opponent = firstOpponent({ name, text: textOf(content) }, lastOpponent, beaten);
  return { opponent, seed: match?.match.seed ?? randomSeed() };
}

/** By the second click of a double click, a button can be where another one was. */
const onOneClick =
  (action: () => void) =>
  ({ detail }: MouseEvent) => {
    if (detail < 2) action();
  };

/**
 * Chooses the opponent and the start of a practice match, and runs it, or tests the script from ten
 * starts. Or goes on to ranked play.
 */
export function PracticePanel(props: Props) {
  const { scriptId, initial, content, problem, onRun, onTest, onRivals, onSubmit } = props;
  const beaten = useBeaten();
  const next = nextRival(beaten);
  const id = useId();
  const [{ opponent, seed: firstSeed }] = useState(() =>
    initial && isUnlocked(initial.opponent, beaten) ? initial : firstSetup(props, beaten),
  );
  const [chosen, setChosen] = useState(opponent);
  const [typed, setTyped] = useState(initial?.typed ?? firstSeed);
  /** Only after a try, so that nothing is called wrong while it's still being typed. */
  const [showsProblem, setShowsProblem] = useState(false);
  /** The start of the match that the player came from, if they did. */
  const [cameFrom] = useState(initial?.unplayed ? undefined : initial?.seed);
  /** That one, or else the start of the last match. */
  const [sameSeed] = useState(
    () => cameFrom ?? (practiceStore.last(scriptId) ?? practiceStore.last())?.match.seed,
  );
  const { shown, isRunning, run: runTest } = useStartTest(scriptId);
  const field = useRef<HTMLInputElement>(null);
  const read = readSeed(typed);
  /** What “Run match” would play already doesn't need a button of its own. */
  const otherStart = 'seed' in read && read.seed === sameSeed ? undefined : sameSeed;
  const seedProblem = showsProblem && 'problem' in read ? read.problem : null;

  const isStuck = problem !== null;
  const runFrom = (seed: string) => {
    onRun({ seed, opponent: chosen });
  };
  /** The panel as it is, for coming back to it. */
  const setupWith = (field: string, against: PracticeSetup['opponent']): PracticeSetup => ({
    ...(cameFrom ? { seed: cameFrom } : { seed: firstSeed, unplayed: true }),
    opponent: against,
    typed: field.slice(0, MAX_TYPED),
  });
  const test = (starts: 'same' | 'new') => {
    const script = onTest(setupWith(typed, chosen));
    if (script) runTest(script, chosen, starts);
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
        else runFrom(read.seed);
      }}
    >
      <h2 id={`${id}-heading`}>Practice match</h2>
      <div className={styles.setup}>
        <div className={styles.field}>
          <label htmlFor={`${id}-opponent`}>Opponent</label>
          <select
            id={`${id}-opponent`}
            value={chosen}
            onChange={({ currentTarget: { value } }) => {
              const against = opponentSchema.safeParse(value).data ?? chosen;
              setChosen(against);
              noteSetup(setupWith(typed, against));
            }}
          >
            <optgroup label="Built-in bots">
              {builtInBots.map((bot) => (
                <option key={bot.id} value={bot.id}>
                  {bot.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Rivals">
              {ladderOf(beaten).map(
                ({ rival, status }) =>
                  status !== 'locked' && (
                    <option key={rival.id} value={rival.id}>
                      {rival.name}
                    </option>
                  ),
              )}
            </optgroup>
          </select>
        </div>
        <div className={styles.field}>
          <label htmlFor={`${id}-seed`}>Seed</label>
          <input
            id={`${id}-seed`}
            ref={field}
            value={typed}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-invalid={seedProblem !== null}
            aria-describedby={`${id}-seed-problem ${id}-seed-hint`}
            onChange={({ currentTarget: { value } }) => {
              setTyped(value);
              noteSetup(setupWith(value, chosen));
              if ('seed' in readSeed(value)) setShowsProblem(false);
            }}
          />
        </div>
        <p className={styles.problem} id={`${id}-seed-problem`}>
          {seedProblem}
        </p>
        <p className={styles.hint} id={`${id}-seed-hint`}>
          {SEED_HINT}
        </p>
      </div>
      <div className={styles.run}>
        <Button
          variant="main"
          type="submit"
          // A disabled button would lose the focus, and couldn't be asked why.
          aria-disabled={isStuck}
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
        <div className={styles.starts}>
          {otherStart !== undefined && (
            <Button
              variant="secondary"
              aria-disabled={isStuck}
              aria-describedby={`${id}-problem`}
              onClick={onOneClick(() => {
                runFrom(otherStart);
              })}
            >
              Same start
            </Button>
          )}
          <Button
            variant="secondary"
            aria-disabled={isStuck}
            aria-describedby={`${id}-problem`}
            onClick={onOneClick(() => {
              const others = [sameSeed ?? '', 'seed' in read ? read.seed : ''];
              for (const seed of newSeeds(1, others)) runFrom(seed);
            })}
          >
            {NEW_START}
          </Button>
        </div>
        <div className={styles.pair}>
          <Button
            variant="secondary"
            aria-disabled={isStuck || isRunning}
            aria-describedby={`${id}-problem`}
            onClick={onOneClick(() => {
              test('same');
            })}
          >
            Test {STARTS} starts
          </Button>
          {shown && (
            <Button
              variant="secondary"
              aria-disabled={isStuck || isRunning}
              aria-describedby={`${id}-problem`}
              onClick={onOneClick(() => {
                test('new');
              })}
            >
              {STARTS} new starts
            </Button>
          )}
        </div>
        <TestResults {...{ shown, isRunning, content }} />
        {problem === null && (
          <div className={styles.submit}>
            <Button variant="text" onClick={onOneClick(onRivals)}>
              {next ? `Rivals: ${next.name} is next` : 'Rivals: all beaten'}
            </Button>
            <Button variant="text" onClick={onSubmit}>
              Submit to ranked play
            </Button>
          </div>
        )}
      </div>
      <p className={styles.hint}>{WINNING}</p>
    </form>
  );
}
