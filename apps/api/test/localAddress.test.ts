import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { localAddress } from '../src/database/localAddress.ts';

const root = resolve(import.meta.dirname, '../../..');
const LOCAL = ['localhost', '127.0.0.1'];

function refusal(value: string | undefined): string | undefined {
  try {
    localAddress(value);
    return undefined;
  } catch (error) {
    return String(error);
  }
}

afterEach(() => {
  vi.unstubAllEnvs();
});

/** Variables that could lead `pg` somewhere else. */
const elsewhere = {
  PGHOST: 'db.example.com',
  PGHOSTADDR: '192.0.2.1',
  PGSERVICE: 'hosted',
  PGDATABASE: 'hosted',
  PGUSER: 'hosted',
};

it.each([
  ['postgres://postgres:local@localhost:5432/postgres'],
  ['postgresql://postgres:local@127.0.0.1:5432/postgres'],
  ['postgres://localhost'],
  ['postgres://localhost/arena'],
  ['postgres://user:p%40ss@localhost/arena'],
  ['postgres://db.example.com:p@localhost/arena'],
])('accepts %s, whatever PGHOST says', (value) => {
  for (const [name, setting] of Object.entries(elsewhere)) vi.stubEnv(name, setting);

  expect(LOCAL).toContain(new Client({ connectionString: localAddress(value) }).host);
});

const refused = [
  'postgres://me:s3cret@db.example.com/arena',
  'postgres://me:s3cret@localhost.example.com/arena',
  'postgres://me:s3cret@127.0.0.1.example.com/arena',
  'postgres://me:s3cret@example.com/localhost',
  'postgres://me:s3cret@notlocalhost/arena',
  // The host comes after the last "@".
  'postgres://me@localhost:s3cret@db.example.com/arena',
  'postgres://me:s3cret@localhost@db.example.com/arena',
  'postgres://me:s3cret@localhost%2F@db.example.com/arena',
  'postgres://localhost\\@db.example.com/arena',
  // `pg` takes the host from the query.
  'postgres://me:s3cret@localhost/arena?host=db.example.com',
  'postgres://me:s3cret@localhost/arena?%68ost=db.example.com',
  'postgres://me:s3cret@localhost/arena?sslmode=disable&host=/var/run/postgresql',
  'postgres://me:s3cret@localhost/arena?hostaddr=192.0.2.1',
  'postgres://me:s3cret@localhost/arena?service=hosted',
  'postgres://me:s3cret@localhost/arena#?host=db.example.com',
  // Several hosts.
  'postgres://me:s3cret@localhost,db.example.com/arena',
  'postgres://me:s3cret@localhost:5432,db.example.com:5432/arena',
  'postgres://me:s3cret@db.example.com,localhost/arena',
  // Sockets, which can be a tunnel.
  'postgres://me:s3cret@%2Fvar%2Frun%2Fpostgresql/arena',
  'socket:/var/run/postgresql?db=arena',
  '/var/run/postgresql arena',
  // No host, so `pg` would use PGHOST.
  'postgres:///arena',
  'postgres://me:s3cret@/arena',
  'postgres:arena',
  'postgres:/localhost/arena',
  // Other ways to write an address. Some of them are local, but nobody needs them.
  'postgres://me:s3cret@0.0.0.0/arena',
  'postgres://me:s3cret@127.1/arena',
  'postgres://me:s3cret@2130706433/arena',
  'postgres://me:s3cret@[::1]/arena',
  'postgres://me:s3cret@[::ffff:192.0.2.1]/arena',
  'postgres://me:s3cret@localhost./arena',
  'postgres://me:s3cret@LOCALHOST/arena',
  'postgres://me:s3cret@%6cocalhost/arena',
  'postgres://me:s3cret@ⓛocalhost/arena',
  'postgres://me:s3cret@local host/arena',
  // Not an address of Postgres.
  'https://me:s3cret@localhost/arena',
  'localhost:5432/arena',
  'localhost',
  '"postgres://me:s3cret@localhost/arena"',
  'psql postgres://me:s3cret@localhost/arena',
  'postgres://me:s3cret@localhost:99999/arena',
  'host=localhost dbname=arena password=s3cret',
  ' ',
  '名前',
];

it.each(refused)('refuses %s, without repeating it', (value) => {
  const message = refusal(value) ?? 'accepted';

  expect(message).toMatch(/^Error: DATABASE_URL is refused/);
  expect(message).not.toMatch(/s3cret|example|arena|\bme\b/);
});

it.each([undefined, ''])('asks for an address when it gets %j', (value) => {
  expect(refusal(value)).toBe('Error: Set DATABASE_URL to a Postgres on localhost.');
});

it('never lets through an address that pg would take elsewhere', () => {
  for (const [name, setting] of Object.entries(elsewhere)) vi.stubEnv(name, setting);
  const protocols = [
    'postgres://',
    'postgresql://',
    'POSTGRES://',
    ' postgres://',
    'postgres:/',
    '',
  ];
  const users = [
    '',
    '@',
    'me@',
    'me:s3cret@',
    'me:%zz@',
    'me:a b@',
    'localhost@',
    'me:@localhost@',
    'me:/@',
    'me:?@',
    'me:#@',
  ];
  const hosts = [
    '',
    'localhost',
    '127.0.0.1',
    'db.example.com',
    'local\thost',
    'localhost,db.example.com',
    'localhost\\',
    '%2Ftmp',
    'localhost.',
  ];
  const ends = [
    '',
    ':5432',
    ':',
    ':0',
    '/',
    '/arena',
    '//db.example.com',
    '/@db.example.com',
    '/a b',
    '/%zz',
    '?host=db.example.com',
    '/x?host=',
    '/x?',
    '\n@db.example.com',
    '#x',
  ];

  let accepted = 0;
  for (const protocol of protocols) {
    for (const user of users) {
      for (const host of hosts) {
        for (const end of ends) {
          const value = protocol + user + host + end;
          if (refusal(value) !== undefined) continue;
          accepted += 1;
          let reached: string;
          try {
            reached = new Client({ connectionString: localAddress(value) }).host;
          } catch {
            // `pg` can't read it, so it goes nowhere.
            continue;
          }
          expect(LOCAL, JSON.stringify(value)).toContain(reached);
        }
      }
    }
  }
  expect(accepted).toBeGreaterThan(100);
});

describe('every command that can use a database refuses one that is not local', () => {
  const kit = ['generate', 'migrate', 'push', 'pull', 'studio', 'check', 'up', 'drop', 'export'];
  const commands: [string, string[], string?][] = [
    ...kit.map((name): [string, string[], string] => [
      'pnpm',
      ['exec', 'drizzle-kit', name],
      'apps/api',
    ]),
    ['pnpm', ['db:generate']],
    ['pnpm', ['db:migrate']],
    ['pnpm', ['--filter', '@bot-arena/api', 'start']],
    // `--watch` would stay open after the error, so this is what `pnpm dev` starts, without it.
    ['node', ['apps/api/src/server.ts']],
    // Every database test imports this.
    ['node', ['apps/api/test/database.ts']],
    // `pnpm test:e2e` starts these.
    ['pnpm', ['exec', 'playwright', 'test', '--list'], 'apps/web'],
    ['node', ['apps/web/e2e/api.ts']],
    ['pnpm', ['serve:production']],
  ];

  it.concurrent.each(commands)(
    '%s %j',
    async (command, args, folder = '.') => {
      const { PATH, HOME } = process.env;
      const { code, output } = await new Promise<{ code: unknown; output: string }>((done) => {
        const child = execFile(
          command,
          args,
          {
            cwd: resolve(root, folder),
            // A free port, in case a server starts after all. The time limit then stops it.
            env: {
              PATH,
              HOME,
              API_PORT: '1',
              DATABASE_URL: 'postgres://me:s3cret@localhost.example.com/arena',
            },
            timeout: 50_000,
          },
          (error, stdout, stderr) => {
            done({ code: error?.code, output: stdout + stderr });
          },
        );
        child.stdin?.end();
      });

      expect(output).toContain('DATABASE_URL is refused');
      expect(output).not.toMatch(/s3cret|example\.com/);
      expect(code).toBe(1);
    },
    60_000,
  );
});
