import type { TraceStep } from '@bot-arena/contracts';
import type { Range } from '@bot-arena/script';
import type { ShownScript } from './matchScript.ts';

/** What a script did in one turn, by its lines, however often each of them ran. */
export interface RanLines {
  /** The node it stopped at: the action it took, or else the last one before it idled. */
  last: { node: number; place: Range; isAction: boolean } | null;
  /** Whether that node has its line to itself, as in most scripts. */
  isAlone: boolean;
  /**
   * What the sensors on each line returned. A line that ran many times has each answer once, in the
   * order they first came. Two sensors on one line are told apart by name.
   */
  returned: ReadonlyMap<number, string>;
}

/** `isTaken` is whether the log has the action, which a bot destroyed first never took. */
export function ranLines(
  script: ShownScript,
  steps: readonly TraceStep[],
  isTaken: boolean,
): RanLines {
  const { places, nodes } = script;
  const answers = new Map<number, Map<string, TraceStep & { sensor: string; result: string }>>();
  for (const step of steps) {
    const line = places.get(step.node)?.start.line;
    if (!('sensor' in step) || line === undefined) continue;
    const onLine = answers.get(line) ?? new Map<string, typeof step>();
    onLine.set(`${step.sensor} ${step.result}`, step);
    answers.set(line, onLine);
  }
  const returned = [...answers].map(([line, onLine]) => {
    const all = [...onLine.values()];
    const isMixed = new Set(all.map(({ sensor }) => sensor)).size > 1;
    const words = all.map(({ sensor, result }) => (isMixed ? `${sensor} ${result}` : result));
    return [line, words.join(', ')] as const;
  });

  const node = steps.at(-1)?.node;
  const place = node === undefined ? undefined : places.get(node);
  const onSameLine = [...places.values()].filter(({ start }) => start.line === place?.start.line);
  return {
    last:
      node !== undefined && place
        ? { node, place, isAction: isTaken && nodes.get(node)?.kind === 'action' }
        : null,
    isAlone: onSameLine.length === 1,
    returned: new Map(returned),
  };
}
