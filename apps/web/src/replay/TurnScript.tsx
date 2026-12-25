import { botIdSchema, type MatchEvent, type TraceStep } from '@bot-arena/contracts';
import { useId, useMemo, useState, type ReactNode } from 'react';
import { setupOf, type PracticeSetup } from '../practice/setup.ts';
import { Button } from '../ui/Button.tsx';
import type { Cast } from './cast.ts';
import { EditLink } from './EditLink.tsx';
import type { ShownScript } from './matchScript.ts';
import type { Replay } from './openReplay.ts';
import { ranLines, type RanLines } from './ranLines.ts';
import { ScriptRun } from './ScriptRun.tsx';
import styles from './TurnScript.module.css';

/** Where the player's own script stopped in a turn, for going there in an editor. */
export interface EditPlace {
  last: RanLines['last'];
  seed: string;
  /** How to play this match again in the workshop, if that's possible. */
  practice: PracticeSetup | null;
}

interface Props {
  replay: Replay;
  turn: number;
  cast: Cast;
  editLink?: ((place: EditPlace) => ReactNode) | undefined;
  /** Whether a hit of this turn is still to come, and has to stay a secret. */
  isUndecided?: boolean;
}

const NOTHING_RAN: readonly TraceStep[] = [];

/** What the log has for a bot that took an action. */
const ACTED = new Set<MatchEvent['type']>(['shot', 'turn', 'move', 'move-failed']);

const useRanLines = (
  script: ShownScript | undefined,
  steps: readonly TraceStep[],
  isTaken: boolean,
) => useMemo(() => script && ranLines(script, steps, isTaken), [script, steps, isTaken]);

/** The script of a bot, with what it did in a turn. Shows nothing if there is none to show. */
export function TurnScript({ replay, turn, cast, editLink, isUndecided = false }: Props) {
  const { log, scripts, traces } = replay;
  const id = useId();
  const [chosen, setChosen] = useState(cast.you ?? 'A');
  const available = botIdSchema.options.filter((bot) => scripts[bot]);
  const bot = scripts[chosen] ? chosen : available[0];
  const script = bot && scripts[bot];
  const steps = (bot && traces[bot]?.turns[turn - 1]?.steps) ?? NOTHING_RAN;
  const events = log.turns[turn - 1]?.events ?? [];
  const own = events.filter((event) => 'bot' in event && event.bot === bot);
  // An action that isn't there would say that the bot is about to be destroyed.
  const isTaken =
    own.some(({ type }) => ACTED.has(type)) ||
    (isUndecided && !own.some(({ type }) => type === 'idle'));
  const ran = useRanLines(script, steps, isTaken);
  if (!script || !ran) return null;

  const other = available.find((option) => option !== bot);
  return (
    <section className={styles.panel} aria-labelledby={id}>
      <div className={styles.heading}>
        <h2 id={id}>{script.own ? 'Your' : <bdi>{cast.names[bot]}’s</bdi>} script this turn</h2>
        {other && (
          <Button
            variant="outline"
            onClick={() => {
              setChosen(other);
            }}
          >
            {scripts[other]?.own ? 'Show yours' : <bdi>Show {cast.names[other]}’s</bdi>}
          </Button>
        )}
      </div>
      {/* A script of its own scrolls on its own. */}
      <ScriptRun key={bot} {...{ script, ran }} labelledBy={id} />
      <p className={styles.legend}>
        Yellow is the action taken. Blue shows what each sensor returned.
      </p>
      {script.own &&
        (editLink ? (
          editLink({ last: ran.last, seed: log.seed, practice: setupOf(log, cast) })
        ) : (
          <EditLink
            own={script.own}
            lines={script.lines}
            last={ran.last}
            practice={setupOf(log, cast)}
          />
        ))}
    </section>
  );
}
