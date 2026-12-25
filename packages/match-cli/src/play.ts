import { arena1 } from '@bot-arena/contracts';
import type { EventLog } from '@bot-arena/contracts';
import { playMatch, serializeLog } from '@bot-arena/engine';
import { readArgs, readSeed } from './args.ts';
import { CliError, oneLine, show } from './errors.ts';
import { readScript, writeOutputs } from './files.ts';

/** How a match ended, in words. */
export function describeResult({ result, turns, initialState }: EventLog): string {
  const { winner, reason } = result;
  const { bots } = turns.at(-1)?.state ?? initialState;
  const [a, b] = bots.map(({ health }) => health);
  if (winner === null) {
    return reason === 'destroyed'
      ? `Draw: both bots were destroyed on turn ${result.turns}, with equal energy taken.`
      : `Draw: both bots had ${a} health after turn ${result.turns}, with equal energy taken.`;
  }
  const loser = winner === 'A' ? 'B' : 'A';
  switch (reason) {
    case 'destroyed':
      return `${winner} wins: ${loser} was destroyed on turn ${result.turns}.`;
    case 'turn-limit':
      return `${winner} wins on health after turn ${result.turns}: A had ${a} and B had ${b}.`;
    case 'destroyed-energy':
      return `${winner} wins on energy: both bots were destroyed on turn ${result.turns}, and ${winner} had taken more.`;
    case 'turn-limit-energy':
      return `${winner} wins on energy: both bots had ${a} health after turn ${result.turns}, and ${winner} had taken more.`;
  }
}

/** Plays one match between two script files and prints the result. */
export function play(args: string[]): void {
  const { files, values, force } = readArgs(args, ['seed', 'log', 'trace-a', 'trace-b'], {
    files: 2,
    force: true,
  });
  if (values.seed === undefined) throw new CliError('--seed is missing, as in --seed 8f3a2c.');
  const seed = readSeed(values.seed);
  const [pathA = '', pathB = ''] = files;
  const warn = (message: string) => {
    console.error(oneLine(message));
  };
  const scripts = { A: readScript(pathA, warn), B: readScript(pathB, warn) };

  const { log, traces } = playMatch({ map: arena1, seed, scripts });
  const outputs = [
    { path: values.log, text: serializeLog(log) },
    { path: values['trace-a'], text: JSON.stringify(traces.A) },
    { path: values['trace-b'], text: JSON.stringify(traces.B) },
  ].flatMap(({ path, text }) => (path === undefined ? [] : { path, text }));
  writeOutputs(outputs, files, force);

  console.log(`Seed ${seed} on ${log.mapId}, engine ${log.engineVersion}`);
  console.log(oneLine(`A: ${show(pathA)}`));
  console.log(oneLine(`B: ${show(pathB)}`));
  console.log(describeResult(log));
}
