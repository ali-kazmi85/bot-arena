import { readMigrationFiles } from 'drizzle-orm/migrator';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { transactionStatement } from '../src/database/transactionStatement.ts';
import { connect, postgres, withDatabase } from './database.ts';

it.each([
  ['commit', 'commit'],
  ['COMMIT;', 'commit'],
  ['Commit Work', 'commit'],
  ['commit and chain', 'commit'],
  ['begin', 'begin'],
  ['begin isolation level serializable', 'begin'],
  ['start transaction', 'start'],
  ['end', 'end'],
  ['abort', 'abort'],
  ['rollback', 'rollback'],
  ['rollback to savepoint a', 'rollback'],
  ['savepoint a', 'savepoint'],
  ['release a', 'release'],
  ["prepare transaction 'a'", 'prepare transaction'],
  ["PREPARE/**/\nTransaction 'a'", 'prepare transaction'],
  ['select 1;commit', 'commit'],
  ['select 1;\r\n\tcommit\r\n;select 2', 'commit'],
  [';;commit', 'commit'],
  ['-- first\ncommit', 'commit'],
  ['-- first\rcommit', 'commit'],
  ['/* a /* nested */ comment */ commit', 'commit'],
  ['/*/ */commit', 'commit'],
  ['select 1 -- done; ok\n; commit', 'commit'],
  ["select ''; commit; select ''", 'commit'],
  [String.raw`select 'a\'; commit; select '\'`, 'commit'],
  [String.raw`select e'a\'b'; commit`, 'commit'],
  [String.raw`select e'\\'; commit; select e'\\'`, 'commit'],
  [`select "a""b"; commit; select "c"`, 'commit'],
  ['select $$a$$; commit; select $$b$$', 'commit'],
  ['select $a$ $b$ $a$; commit; select $b$ $b$', 'commit'],
  // Not a dollar quote, but part of a name.
  ['select 1 as a$$; commit; select 1 as b$$', 'commit'],
  ["select $1; commit; select '$1'", 'commit'],
  ['create function f(begin int) returns int language sql return 1; commit', 'commit'],
  ['create view v as select begin atomic from t; commit', 'commit'],
  [
    'create function f() returns int begin atomic select case when true then 1 end; select 1 as end; select 2 as case; end; commit',
    'commit',
  ],
  ["create function f() returns int language sql as 'select 1'; end", 'end'],
])('finds the transaction statement in %j', (sql, expected) => {
  expect(transactionStatement(sql)).toBe(expected);
});

it.each([
  '',
  ' \n',
  ';',
  'select 1',
  '-- commit',
  '-- a; commit;',
  '--> commit;\nselect 1',
  '/* ; commit; */ select 1',
  '/* /* */ ; commit; */ select 1',
  "select '; commit; '",
  "select 'it''s; commit; '",
  String.raw`select e'\'; commit; '`,
  String.raw`select E'a\\\'; commit; '`,
  "select e'a' -- more\n -- and ---- more\n '\\'; commit; '",
  'select 1 as "; commit; "',
  'select 1 as "commit"',
  '"commit"',
  'select $$; commit; $$',
  'select $été$; commit; $$; commit; $ét$ $été$',
  'do $$ begin perform 1; end $$',
  'do $body$ begin commit; end; $body$',
  'create function f() returns trigger language plpgsql as $$\nBEGIN\n  RETURN new;\nEND\n$$;',
  'create function f() returns int begin atomic select 1; select 2; end',
  'CREATE OR REPLACE FUNCTION f() RETURNS int BEGIN ATOMIC select case when true then 1 end; END;',
  'create procedure p() begin atomic select 1 as end; select 2; end; select 3',
  'create rule r as on insert to a do also (delete from b; delete from c)',
  'alter table bots add column commit int, add column "end" int',
  'update bots set begin = 1; select commit from bots',
  'create table savepoint (release text); insert into savepoint values (1)',
  'prepare q as select 1',
  'prepare transactions as select 1',
  'committed',
  'select 1; begins',
  // Postgres refuses these itself, whatever comes after.
  "select 'never closed; commit;",
  '/* never closed; commit;',
  'select $$ never closed; commit;',
  'select "never closed; commit;',
])('finds none in %j', (sql) => {
  expect(transactionStatement(sql)).toBeUndefined();
});

it("finds none in this project's own migrations", () => {
  const files = readMigrationFiles({
    migrationsFolder: resolve(import.meta.dirname, '../migrations'),
  });
  expect(files.length).toBeGreaterThanOrEqual(5);
  expect(files.flatMap(({ sql }) => sql).map(transactionStatement)).toEqual(
    files.flatMap(({ sql }) => sql).map(() => undefined),
  );
});

it('reads a large migration in a moment', () => {
  const parts = ["'", '"', '$$', '/*', '--', "e'a'\n", '\\', '(', '\n', ' ', 'é', '$'];
  for (const part of parts) transactionStatement(part.repeat(100_000));
  transactionStatement(`select e'a' ${'-- '.repeat(1_000)}`);
  const rows = "(1, 'it''s; commit;'),\n".repeat(50_000);
  expect(transactionStatement(`insert into bots values ${rows}`)).toBeUndefined();
});

/** Numbers from 0 to 1, always the same ones for a seed. */
function randomNumbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48_271) % 2_147_483_647;
    return state / 2_147_483_647;
  };
}

describe.skipIf(postgres === undefined)('against Postgres', () => {
  const harmless = [
    'select 1',
    "select '; commit; '",
    "select 'it''s; rollback;'",
    String.raw`select '\'`,
    String.raw`select e'\'; commit; \\'`,
    "select e'a' -- x\n '\\'; commit; '",
    "select u&'; commit; '",
    'select 1 as "; begin; "',
    'select 1 as commit',
    'select 1 as a$$',
    'select $$; commit; $$',
    "select $a$ $$; end; ' $a$",
    'select (1) as begin',
    'select case when true then 1 end',
    'do $$ begin perform 1; end $$',
    'create or replace function f1() returns int language plpgsql as $f$ begin return 1; end; $f$',
    'create or replace function f2() returns int begin atomic select 1; select case when true then 2 end; end',
    'create or replace function f3(begin int) returns int language sql return 1',
    "create or replace function f4() returns int language sql as 'select 1; select 2'",
    '',
  ];
  const own = ['begin', 'start transaction', 'commit', 'end', 'abort', 'rollback', 'commit work'];
  const gaps = [' ', '\n', '\r\n', '\t', '/* ; commit; */', '/* /* */ ; end; */', '-- ; commit;\n'];

  it('agrees with what Postgres runs', async () => {
    const random = randomNumbers(75);
    const pick = (list: string[]) => list[Math.floor(random() * list.length)] ?? '';
    const cased = (text: string) =>
      text.replace(/[a-z]/g, (letter) => (random() < 0.5 ? letter.toUpperCase() : letter));
    let withOwn = 0;

    await withDatabase(async (url) => {
      const client = await connect(url);
      try {
        for (let count = 0; count < 1_000; count += 1) {
          const statements = Array.from({ length: 1 + Math.floor(random() * 5) }, () => {
            const text = random() < 0.12 ? cased(pick(own)) : pick(harmless);
            return pick(gaps) + text + pick(gaps);
          });
          const sql = statements.join(';');
          const results = [await client.query(sql)].flat();
          // Postgres names each statement that it ran, such as `COMMIT`.
          const ran = results.some(({ command }) =>
            /^(BEGIN|START|COMMIT|ROLLBACK)$/.test(command),
          );
          expect(transactionStatement(sql) !== undefined, sql).toBe(ran);
          if (ran) withOwn += 1;
          await client.query('rollback');
        }
      } finally {
        await client.end();
      }
    });
    expect(withOwn).toBeGreaterThan(100);
    expect(withOwn).toBeLessThan(900);
  });
});
