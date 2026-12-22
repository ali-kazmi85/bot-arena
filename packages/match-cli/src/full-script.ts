import { parseScript } from '@bot-arena/script';

// Conditions that decide nothing: whichever way each one goes, the script continues after it.
const checks = (count: number) =>
  Array.from(
    { length: count },
    (_, index) => `if ${index % 2 ? 'radar is behind' : 'scan is energy'} { }`,
  ).join('\n');

/**
 * The most work a script can ask for: 491 of the 500 nodes, and all 100 instructions on every turn.
 * On turn 1 the limit is reached at the `loop`. After that, each turn's action is instruction 100.
 *
 * An empty `if` takes 2 instructions, `loop 2 { }` takes 3 and each iteration of the outer loop 1.
 */
export const fullText = `${checks(48)}
loop 2 { }
loop {
  ${checks(49)}
  move
  ${checks(48)}
  loop 2 { }
  turn right
  ${checks(48)}
  loop 2 { }
  move
  ${checks(48)}
  loop 2 { }
  turn left
}`;

const { program } = parseScript(fullText);
if (!program) throw new Error('The benchmark’s script has errors.');

export const fullScript = program;
