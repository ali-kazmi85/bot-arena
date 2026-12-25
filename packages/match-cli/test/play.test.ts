import {
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { arena1, eventLogSchema, traceSchema } from '@bot-arena/contracts';
import type { EventLog } from '@bot-arena/contracts';
import { playMatch, serializeLog } from '@bot-arena/engine';
import { builtInBots, builtInPrograms, MAX_TEXT_BYTES } from '@bot-arena/script';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { run } from '../src/cli.ts';
import { CliError } from '../src/errors.ts';
import { describeResult } from '../src/play.ts';
import { newFolder, randomFrom, runCli, runHere, times } from './helpers.ts';

/** A folder with each built-in bot in a file, such as `hunter.txt`. */
function folderWithBots(): string {
  const folder = newFolder();
  for (const { id, text } of builtInBots) writeFileSync(join(folder, `${id}.txt`), text);
  return folder;
}

const seed = '8f3a2c';
const expected = playMatch({
  map: arena1,
  seed,
  scripts: { A: builtInPrograms.hunter, B: builtInPrograms.charger },
});
const playBots = ['play', 'hunter.txt', 'charger.txt', '--seed', seed];

describe('a match', () => {
  it('prints the result and nothing private', () => {
    const { status, stdout, stderr } = runCli(playBots, folderWithBots());
    expect({ status, stderr }).toEqual({ status: 0, stderr: '' });
    expect(stdout).toBe(
      `Seed 8f3a2c on arena-1, engine 1.1.0\nA: hunter.txt\nB: charger.txt\n${describeResult(expected.log)}\n`,
    );
  });

  it('writes the canonical log and a separate trace for each bot', () => {
    const folder = folderWithBots();
    const outputs = ['--log', 'log.json', '--trace-a', 'a.json', '--trace-b', 'b.json'];
    const { status, stdout } = runCli([...playBots, ...outputs], folder);
    expect(status).toBe(0);
    expect(stdout).not.toContain('traceVersion');

    const read = (name: string) => readFileSync(join(folder, name), 'utf8');
    expect(read('log.json')).toBe(serializeLog(expected.log));
    expect(eventLogSchema.parse(JSON.parse(read('log.json')))).toEqual(expected.log);
    expect(traceSchema.parse(JSON.parse(read('a.json')))).toEqual(expected.traces.A);
    expect(traceSchema.parse(JSON.parse(read('b.json')))).toEqual(expected.traces.B);
  });

  it('writes only the files it is asked for', async () => {
    const folder = folderWithBots();
    expect((await runHere([...playBots, '--trace-b', 'b.json'], folder)).status).toBe(0);
    expect(readdirSync(folder).sort()).toEqual([
      'b.json',
      'charger.txt',
      'hunter.txt',
      'sentry.txt',
    ]);
  });

  it('shows warnings and still plays', async () => {
    const folder = folderWithBots();
    writeFileSync(join(folder, 'warned.txt'), 'loop { move }\nshoot');
    const { status, stdout, stderr } = await runHere(
      ['play', 'warned.txt', 'hunter.txt', '--seed', seed],
      folder,
    );
    expect(status).toBe(0);
    expect(stdout).toMatch(/wins|Draw/);
    expect(stderr).toBe(
      'Warning: warned.txt:2:1: This never runs, because the loop above repeats forever.\n',
    );
  });

  it.each<[EventLog['result']['winner'], EventLog['result']['reason'], number, number, string]>([
    ['A', 'destroyed', 2, 0, 'A wins: B was destroyed on turn 1.'],
    ['B', 'destroyed', 0, 1, 'B wins: A was destroyed on turn 1.'],
    [null, 'destroyed', 0, 0, 'Draw: both bots were destroyed on turn 1, with equal energy taken.'],
    ['A', 'turn-limit', 3, 1, 'A wins on health after turn 1: A had 3 and B had 1.'],
    ['B', 'turn-limit', 1, 2, 'B wins on health after turn 1: A had 1 and B had 2.'],
    [
      null,
      'turn-limit',
      2,
      2,
      'Draw: both bots had 2 health after turn 1, with equal energy taken.',
    ],
    [
      'A',
      'destroyed-energy',
      0,
      0,
      'A wins on energy: both bots were destroyed on turn 1, and A had taken more.',
    ],
    [
      'B',
      'turn-limit-energy',
      3,
      3,
      'B wins on energy: both bots had 3 health after turn 1, and B had taken more.',
    ],
  ])('describes winner %s by %s', (winner, reason, a, b, text) => {
    const [botA, botB] = expected.log.initialState.bots;
    const bots: typeof expected.log.initialState.bots = [
      { ...botA, health: a },
      { ...botB, health: b },
    ];
    const log = {
      ...expected.log,
      turns: [{ turn: 1, events: [], state: { bots, pickups: [] } }],
      result: { winner, reason, turns: 1 },
    };
    expect(describeResult(log)).toBe(text);
  });
});

/** Checks that a command failed and printed nothing on stdout. Returns its error. */
function errorIn({ status, stdout, stderr }: ReturnType<typeof runCli>): string {
  expect({ status, stdout }).toEqual({ status: 1, stdout: '' });
  expect(stderr).toMatch(/^Error: [^\n]+\n$/);
  return stderr.slice('Error: '.length, -1);
}

const errorFrom = async (args: string[], folder: string) => errorIn(await runHere(args, folder));

describe('the process', () => {
  // The tests after these run the same code without starting a process for each error.
  it.each<[problem: string, args: string[], error: string]>([
    [
      'a missing file',
      ['play', 'bad', 'hunter.txt', '--seed', seed],
      'Can’t read “bad”: no such file or folder.',
    ],
    [
      'an error in a script',
      ['play', 'hunter.txt', 'broken.txt', '--seed', seed],
      'broken.txt:1:1: “mvoe” isn’t a command. Did you mean “move”?',
    ],
    [
      'a bad seed',
      [...playBots.slice(0, 3), '--seed', '8F3A2C'],
      '--seed must be six lowercase hexadecimal digits, like 8f3a2c, not “8F3A2C”.',
    ],
    ['a wrong option', [...playBots, '--seed'], "Option '--seed <value>' argument missing"],
    [
      'no command',
      [],
      'A command is missing. Use play, check, benchmark, tournament or rivals, or --help for more.',
    ],
  ])('fails with one clear line after %s', (_, args, error) => {
    const folder = folderWithBots();
    writeFileSync(join(folder, 'broken.txt'), 'mvoe');
    expect(errorIn(runCli(args, folder))).toBe(error);
  });
});

describe('a bad script file', () => {
  it.each<[name: string, make: ((path: string) => void) | null, error: string]>([
    ['is missing', null, 'Can’t read “bad”: no such file or folder.'],
    [
      'is a folder',
      (path) => {
        mkdirSync(path);
      },
      'Can’t read “bad”: it is a folder.',
    ],
    [
      'is a circular link',
      (path) => {
        symlinkSync('bad', path);
      },
      'Can’t read “bad”: its links go in a circle.',
    ],
    ['is empty', write(''), '“bad” has no commands in it.'],
    ['has only comments', write('# nothing\r\n \t\n'), '“bad” has no commands in it.'],
    [
      'is huge',
      write('move\n'.repeat(1_000_000)),
      '“bad” is too big: it has 5,000,000 bytes, and a script can have at most 10,240.',
    ],
    [
      'is a byte too big',
      write('#'.repeat(MAX_TEXT_BYTES + 1)),
      'bad:1:10241: A script can have at most 10 KB of text (10,240 bytes), but this one has 10,241 bytes.',
    ],
    ['is not UTF-8', write(Buffer.from([0x6d, 0x6f, 0xff, 0x65])), '“bad” isn’t UTF-8 text.'],
    ['is UTF-16', write(Buffer.from('\ufeffmove', 'utf16le')), '“bad” isn’t UTF-8 text.'],
    [
      'has an error',
      write('loop {\n  mvoe\n}'),
      'bad:2:3: “mvoe” isn’t a command. Did you mean “move”?',
    ],
    [
      'has two errors',
      write('mvoe\nshot'),
      'bad:1:1: “mvoe” isn’t a command. Did you mean “move”? (and 1 more error)',
    ],
    [
      'is JavaScript',
      write('process.exit(0)'),
      'bad:1:1: “process.exit(0)” isn’t a command. Use “move”, “shoot”, “turn”, “if” or “loop”.',
    ],
  ])('that %s is refused, as either bot', async (_, make, error) => {
    const folder = folderWithBots();
    make?.(join(folder, 'bad'));
    const output = ['--seed', seed, '--log', 'log.json'];
    expect(await errorFrom(['play', 'bad', 'hunter.txt', ...output], folder)).toBe(error);
    expect(await errorFrom(['play', 'hunter.txt', 'bad', ...output], folder)).toBe(error);
    expect(existsSync(join(folder, 'log.json'))).toBe(false);
  });

  // An administrator can read everything.
  it.skipIf(process.getuid?.() === 0)('that is unreadable is refused', async () => {
    const folder = folderWithBots();
    chmodSync(join(folder, 'hunter.txt'), 0o000);
    expect(await errorFrom(playBots, folder)).toBe('Can’t read “hunter.txt”: permission denied.');
  });

  it('that is not a regular file is refused without waiting for it', () => {
    const error = errorIn(runCli(['play', '/dev/zero', 'x', '--seed', seed], newFolder()));
    expect(error).toBe('Can’t read “/dev/zero”: it is not a regular file.');
  });

  it('has its name shown without characters that control the terminal', async () => {
    const error = await errorFrom(['play', 'a\u001b[31m\nb', 'x', '--seed', seed], newFolder());
    expect(error).toBe('Can’t read “a [31m b”: no such file or folder.');
  });

  it('may be exactly at the limit and start with a byte order mark', async () => {
    const folder = folderWithBots();
    writeFileSync(join(folder, 'full.txt'), `\ufeffmove #${'x'.repeat(MAX_TEXT_BYTES - 6)}`);
    const { status } = await runHere(['play', 'full.txt', 'hunter.txt', '--seed', seed], folder);
    expect(status).toBe(0);
  });
});

function write(content: string | Buffer) {
  return (path: string) => {
    writeFileSync(path, content);
  };
}

describe('bad arguments', () => {
  const badSeed = (text: string) =>
    `--seed must be six lowercase hexadecimal digits, like 8f3a2c, not “${text}”.`;

  it.each<[args: string[], error: string]>([
    [
      [],
      'A command is missing. Use play, check, benchmark, tournament or rivals, or --help for more.',
    ],
    [
      ['fight'],
      '“fight” isn’t a command. Use play, check, benchmark, tournament or rivals, or --help for more.',
    ],
    [
      ['constructor'],
      '“constructor” isn’t a command. Use play, check, benchmark, tournament or rivals, or --help for more.',
    ],
    [['play', '--seed', seed], 'This command takes 2 script files, but got 0.'],
    [['play', 'hunter.txt', '--seed', seed], 'This command takes 2 script files, but got 1.'],
    [[...playBots, 'sentry.txt'], 'This command takes 2 script files, but got 3.'],
    [playBots.slice(0, 3), '--seed is missing, as in --seed 8f3a2c.'],
    ...['8F3A2C', '8f3a2', '8f3a2c0', '8f3a2g', '0x8f3a', ' 8f3a2c', '', '８f3a2c', '8f3a2c\n'].map(
      (text): [string[], string] => [
        [...playBots.slice(0, 3), `--seed=${text}`],
        badSeed(text.replace('\n', ' ')),
      ],
    ),
    [[...playBots, '--seed', seed], '--seed is given more than once.'],
    [[...playBots, '--seed'], "Option '--seed <value>' argument missing"],
    [[...playBots, '--trace-a='], 'Can’t write “”: no such file or folder.'],
    [['check', 'hunter.txt'], 'This command takes no files, but got 1.'],
    [['check', '--seed', 'x'], badSeed('x')],
    [['check', '--matches', '0'], '--matches must be a whole number from 1 to 10000, not “0”.'],
    [
      ['check', '--matches', '10001'],
      '--matches must be a whole number from 1 to 10000, not “10001”.',
    ],
    [['check', '--matches', '1e3'], '--matches must be a whole number from 1 to 10000, not “1e3”.'],
    [['benchmark', '--runs', '19'], '--runs must be a whole number from 20 to 20000, not “19”.'],
    ...['0', '10001', '-1', '1e3', '2.5', '', '२'].map((text): [string[], string] => [
      ['tournament', `--seeds=${text}`],
      `--seeds must be a whole number from 1 to 10000, not “${text}”.`,
    ]),
    [['tournament', '--seed', '8F3A2C'], badSeed('8F3A2C')],
    [['tournament', '--seeds', '1', '--seeds', '2'], '--seeds is given more than once.'],
    [['tournament', 'hunter.txt'], 'This command takes no files, but got 1.'],
    [['benchmark', '--runs', ''], '--runs must be a whole number from 20 to 20000, not “”.'],
  ])('%j', async (args, error) => {
    expect(await errorFrom(args, folderWithBots())).toBe(error);
  });

  it.each([
    [[...playBots, '--sed', '1'], /^Unknown option '--sed'/],
    [[...playBots, '-x'], /^Unknown option '-x'/],
    [[...playBots, '--force=yes'], /'--force' does not take an argument/],
    [[...playBots, '--log', '--force'], /^Option '--log' argument is ambiguous/],
    [['check', '--force'], /^Unknown option '--force'/],
    [['tournament', '--matches', '1'], /^Unknown option '--matches'/],
  ])('%j', async (args, error) => {
    expect(await errorFrom(args, folderWithBots())).toMatch(error);
  });

  it('are explained by --help', async () => {
    for (const args of [['--help'], ['play', '--help']]) {
      const { status, stdout, stderr } = await runHere(args, newFolder());
      expect({ status, stderr }).toEqual({ status: 0, stderr: '' });
      expect(stdout).toContain('Usage: pnpm match <command>');
    }
  });
});

describe('an output file', () => {
  const contentOf = (folder: string) =>
    Object.fromEntries(
      readdirSync(folder)
        .filter((name) => name !== 'folder')
        .map((name) => [name, readFileSync(join(folder, name), 'utf8')]),
    );

  it('that exists is replaced only with --force', async () => {
    const folder = folderWithBots();
    writeFileSync(join(folder, 'log.json'), 'old'.repeat(100_000));
    expect(await errorFrom([...playBots, '--log', 'log.json'], folder)).toBe(
      '“log.json” already exists. Use --force to replace it.',
    );
    expect(readFileSync(join(folder, 'log.json'), 'utf8')).toBe('old'.repeat(100_000));

    const { status } = await runHere([...playBots, '--log', 'log.json', '--force'], folder);
    expect(status).toBe(0);
    expect(readFileSync(join(folder, 'log.json'), 'utf8')).toBe(serializeLog(expected.log));
  });

  it.each<[path: string, error: string]>([
    ['missing/log.json', 'no such file or folder.'],
    ['hunter.txt/log.json', 'part of the path is not a folder.'],
    ['folder', 'it is a folder.'],
    ['/dev/null', 'it is not a regular file.'],
    ['x'.repeat(5000), 'the name is too long.'],
    ['hunter.txt', 'this command already uses that file.'],
    ['./folder/../charger.txt', 'this command already uses that file.'],
    ['linked.txt', 'this command already uses that file.'],
    ['symlinked.txt', 'this command already uses that file.'],
    ['new.json', 'this command already uses that file.'],
  ])('at %.30s is refused, even with --force, and no file changes', async (path, reason) => {
    const folder = folderWithBots();
    mkdirSync(join(folder, 'folder'));
    linkSync(join(folder, 'hunter.txt'), join(folder, 'linked.txt'));
    symlinkSync('hunter.txt', join(folder, 'symlinked.txt'));
    writeFileSync(join(folder, 'old.json'), 'old');
    const before = contentOf(folder);
    // The first two can be written, and the last one can't.
    const outputs = ['--log', 'new.json', '--trace-a', 'old.json', '--trace-b', path, '--force'];
    const error = await errorFrom([...playBots, ...outputs], folder);
    const shown = path.length > 200 ? `…${path.slice(-200)}` : path;
    expect(error).toBe(`Can’t write “${shown}”: ${reason}`);
    expect(contentOf(folder)).toEqual(before);
  });

  it.skipIf(process.getuid?.() === 0)('in a folder that is read-only is refused', async () => {
    const folder = folderWithBots();
    mkdirSync(join(folder, 'folder'), { mode: 0o500 });
    const error = await errorFrom([...playBots, '--log', 'folder/log.json'], folder);
    expect(error).toBe('Can’t write “folder/log.json”: permission denied.');
  });
});

describe('any input', () => {
  /** What the command does: plays, or fails with an error meant for the user. */
  async function outcome(args: string[]): Promise<'played' | 'refused'> {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    try {
      await run(args);
      return 'played';
    } catch (error) {
      if (!(error instanceof CliError)) throw error;
      return 'refused';
    }
  }

  it('in a script file is played or refused with an error', async () => {
    const folder = folderWithBots();
    const path = join(folder, 'generated');
    const good = ['move ', 'shoot\n', 'turn left\r\n', 'loop 3 { move } ', '# é 🤖\n'];
    const others = [
      ...['loop { ', '} ', 'if scan is wall { ', '} else { ', '99 ', '\0', '\u001b[2J ', '\ufeff'],
      ...['${1} ', '`rm -rf /` ', '// no\n', Buffer.from([0xff]), Buffer.from([0xc3])],
    ];
    const counts = { played: 0, refused: 0 };
    for (let index = 0; index < 600; index += 1) {
      const random = randomFrom(index);
      // Two in three have only good pieces.
      const pieces = index % 3 === 0 ? [...good, ...others] : good;
      const parts = times(random(12), () => Buffer.from(pieces[random(pieces.length)] ?? ''));
      writeFileSync(path, Buffer.concat(parts));
      const result = await outcome(['play', path, join(folder, 'hunter.txt'), '--seed', seed]);
      counts[result] += 1;
    }
    expect(counts.played).toBeGreaterThan(100);
    expect(counts.refused).toBeGreaterThan(100);
  });

  it('as arguments is played or refused with an error', async () => {
    const folder = folderWithBots();
    const words = [
      ...['play', 'play', 'play', join(folder, 'hunter.txt'), join(folder, 'sentry.txt'), folder],
      ...['--seed', '--seed', '--seed=8f3a2c', seed, seed, '--force', '--', '-', '--log', '-s'],
      ...['', ' ', '../../etc/passwd', '$(id)', '; ls', '🤖', '-1', '__proto__', '--constructor'],
    ];
    const good = ['play', join(folder, 'hunter.txt'), join(folder, 'sentry.txt'), '--seed', seed];
    const counts = { played: 0, refused: 0 };
    for (let index = 0; index < 1000; index += 1) {
      const random = randomFrom(index);
      const word = () => words[random(words.length)] ?? '';
      const args = random(2)
        ? times(random(8), word)
        : good.map((arg) => (random(8) ? arg : word()));
      // A file it writes must stay in the test's folder.
      const safe = args.map((arg, at) =>
        args[at - 1] === '--log' ? join(folder, `log-${index}`) : arg,
      );
      counts[await outcome(safe)] += 1;
    }
    expect(counts.played).toBeGreaterThan(100);
    expect(counts.refused).toBeGreaterThan(300);
  });
});
