// Plays part of a list of matches. The determinism check starts it as a process of its own. It
// writes its process ID and then each match's event log, one to a line.
import { playMatch, serializeLog } from '@bot-arena/engine';
import { matchAt } from './matches.ts';

const [start = '', from, count, order] = process.argv.slice(2);
const indexes = Array.from({ length: Number(count) }, (_, index) => Number(from) + index);
if (order === 'backwards') indexes.reverse();

const logs = indexes.map((index) => serializeLog(playMatch(matchAt(start, index).input).log));
process.stdout.write([process.pid, ...logs].join('\n'));
