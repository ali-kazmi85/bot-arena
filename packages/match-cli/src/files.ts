import {
  closeSync,
  fstatSync,
  ftruncateSync,
  openSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import type { Stats } from 'node:fs';
import type { Program } from '@bot-arena/contracts';
import { MAX_TEXT_BYTES, parseScript } from '@bot-arena/script';
import { CliError, show } from './errors.ts';

/** A text file may start with these bytes, which aren't part of the script. */
const BYTE_ORDER_MARK = 3;

const reasons: Record<string, string> = {
  EACCES: 'permission denied',
  EPERM: 'permission denied',
  EEXIST: 'it already exists',
  EISDIR: 'it is a folder',
  ELOOP: 'its links go in a circle',
  ENAMETOOLONG: 'the name is too long',
  ENOENT: 'no such file or folder',
  ENOSPC: 'the disk is full',
  ENOTDIR: 'part of the path is not a folder',
  EROFS: 'the disk is read-only',
};

/** Runs a file operation. If the system refuses it, the error says what couldn't be done and why. */
function attempt<T>(action: 'read' | 'write', path: string, operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? String(error.code) : null;
    if (code === null) throw error;
    throw new CliError(`Can’t ${action} “${show(path)}”: ${reasons[code] ?? code}.`);
  }
}

function checkIsFile(action: 'read' | 'write', path: string, stats: Stats): void {
  if (stats.isFile()) return;
  const what = stats.isDirectory() ? 'it is a folder' : 'it is not a regular file';
  throw new CliError(`Can’t ${action} “${show(path)}”: ${what}.`);
}

function decode(path: string, bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new CliError(`“${show(path)}” isn’t UTF-8 text.`);
  }
}

/** Reads and parses a script file. Warnings go to `warn`, and the first error is thrown. */
export function readScript(path: string, warn: (message: string) => void): Program {
  const stats = attempt('read', path, () => statSync(path));
  checkIsFile('read', path, stats);
  if (stats.size > MAX_TEXT_BYTES + BYTE_ORDER_MARK) {
    const [size, limit] = [stats.size, MAX_TEXT_BYTES].map((n) => n.toLocaleString('en-US'));
    throw new CliError(
      `“${show(path)}” is too big: it has ${size} bytes, and a script can have at most ${limit}.`,
    );
  }
  const text = decode(
    path,
    attempt('read', path, () => readFileSync(path)),
  );

  const { program, errors, warnings, nodes } = parseScript(text);
  const [first] = errors;
  if (first) {
    const others = errors.length - 1;
    const more = others === 0 ? '' : ` (and ${others} more error${others === 1 ? '' : 's'})`;
    const { line, column } = first.start;
    throw new CliError(`${show(path)}:${line}:${column}: ${first.message}${more}`);
  }
  if (!program || nodes === 0) throw new CliError(`“${show(path)}” has no commands in it.`);
  for (const { start, message } of warnings) {
    warn(`Warning: ${show(path)}:${start.line}:${start.column}: ${message}`);
  }
  return program;
}

export interface Output {
  path: string;
  text: string;
}

/** The same for every path that leads to the same file. */
const identity = ({ dev, ino }: Stats) => `${dev}:${ino}`;

const statIfExists = (path: string) => statSync(path, { throwIfNoEntry: false });

/**
 * Writes all the files, or none if one of them can't be opened. A file that exists is replaced
 * only with `force`, and one of the `inputs` never is.
 */
export function writeOutputs(outputs: Output[], inputs: string[], force: boolean): void {
  const used = new Set(inputs.flatMap((path) => statIfExists(path) ?? []).map(identity));
  const opened: { path: string; text: string; file: number; isNew: boolean }[] = [];
  let done = false;
  try {
    for (const { path, text } of outputs) {
      const existing = attempt('write', path, () => statIfExists(path));
      if (existing) {
        if (used.has(identity(existing))) {
          throw new CliError(`Can’t write “${show(path)}”: this command already uses that file.`);
        }
        checkIsFile('write', path, existing);
        if (!force) {
          throw new CliError(`“${show(path)}” already exists. Use --force to replace it.`);
        }
      }
      // Neither way of opening empties a file, so a later failure leaves old files as they were.
      const file = attempt('write', path, () => openSync(path, existing ? 'r+' : 'wx'));
      opened.push({ path, text, file, isNew: !existing });
      used.add(identity(fstatSync(file)));
    }
    for (const { path, text, file } of opened) {
      attempt('write', path, () => {
        ftruncateSync(file);
        writeFileSync(file, text);
      });
    }
    done = true;
  } finally {
    for (const { path, file, isNew } of opened) {
      closeSync(file);
      if (!done && isNew) rmSync(path, { force: true });
    }
  }
}
