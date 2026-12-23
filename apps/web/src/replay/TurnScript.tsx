import { botIdSchema, type TraceStep } from '@bot-arena/contracts';
import { useId, useMemo, useState } from 'react';
import { Button } from '../ui/Button.tsx';
import type { Cast } from './cast.ts';
import { EditLink } from './EditLink.tsx';
import type { ShownScript } from './matchScript.ts';
import type { Replay } from './openReplay.ts';
import { ranLines } from './ranLines.ts';
import { ScriptRun } from './ScriptRun.tsx';
import styles from './TurnScript.module.css';

interface Props {
  replay: Replay;
  turn: number;
  cast: Cast;
}

const NOTHING_RAN: readonly TraceStep[] = [];

const useRanLines = (script: ShownScript | undefined, steps: readonly TraceStep[]) =>
  useMemo(() => script && ranLines(script, steps), [script, steps]);

/** The script of a bot, with what it did in a turn. Shows nothing if there is none to show. */
export function TurnScript({ replay: { scripts, traces }, turn, cast }: Props) {
  const id = useId();
  const [chosen, setChosen] = useState(cast.you ?? 'A');
  const available = botIdSchema.options.filter((bot) => scripts[bot]);
  const bot = scripts[chosen] ? chosen : available[0];
  const script = bot && scripts[bot];
  const steps = (bot && traces[bot]?.turns[turn - 1]?.steps) ?? NOTHING_RAN;
  const ran = useRanLines(script, steps);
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
      {script.own && <EditLink own={script.own} lines={script.lines} last={ran.last} />}
    </section>
  );
}
