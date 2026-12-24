// What the database refuses by itself, tested with plain SQL and without the API's code.
import { displayNameSchema } from '@bot-arena/contracts';
import type { Client } from 'pg';
import { DatabaseError } from 'pg';
import { describe, expect } from 'vitest';
import { players, versions } from '../src/database/schema.ts';
import { connect } from './database.ts';
import { databaseTest } from './databaseTest.ts';

const HASH = 'ab'.repeat(32);
const SCRIPT = '{"astVersion":1,"body":[{"id":1,"type":"shoot"}]}';
/** A fixed ID for each row below, such as `id(1)`. */
const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;

const PLAYED = `played_at = now(), winner = 'A', reason = 'destroyed', turns = 47, log_hash = '${HASH}'`;
const FINISHED = `finished_at = now(), opponent_rating = 1200, rating_change = 5.5`;

/** Two players with an active version each, and a run of the first against the second. */
const START = `
  insert into players (id, google_subject, name) values ('${id(1)}', '1', 'nightshift'), ('${id(2)}', '2', 'kilovolt');
  insert into versions (id, player_id, number, bot_name, script, active) values
    ('${id(11)}', '${id(1)}', 1, 'Hunter', '${SCRIPT}', true),
    ('${id(21)}', '${id(2)}', 1, 'Zed', '${SCRIPT}', true);
  insert into ranking_runs (version_id) values ('${id(11)}');
  insert into series (id, version_id, player_id, opponent_id, opponent_version_id, position)
    values ('${id(31)}', '${id(11)}', '${id(1)}', '${id(2)}', '${id(21)}', 1);
  insert into matches (id, series_id, position, seed, map_id, engine_version, player_bot) values
    ('${id(41)}', '${id(31)}', 1, '8f3a2c', 'arena-1', '1.0.0', 'A'),
    ('${id(42)}', '${id(31)}', 2, '00002a', 'arena-1', '1.0.0', 'B')`;

/** The constraint or error code that stopped `query`, or `undefined` if it worked. */
async function refusal(client: Client, query: string): Promise<string | undefined> {
  try {
    await client.query(query);
    return undefined;
  } catch (error) {
    if (!(error instanceof DatabaseError)) throw error;
    return error.constraint ?? error.code;
  }
}

async function withClients(url: string, use: (a: Client, b: Client) => Promise<void>) {
  const clients = await Promise.all([connect(url), connect(url)]);
  try {
    await use(...clients);
  } finally {
    await Promise.all(clients.map((client) => client.end()));
  }
}

const version = (number: number, active: boolean, player = 1) =>
  `insert into versions (player_id, number, bot_name, script, active)
   values ('${id(player)}', ${number}, 'Bot', '${SCRIPT}', ${active})`;
const player = (name: string | null, subject: string) =>
  `insert into players (google_subject, name) values ('${subject}', ${name === null ? 'null' : `'${name}'`})`;

databaseTest('refuses rows that break a rule', async ({ database }) => {
  await withClients(database.url, async (client) => {
    await client.query(START);
    // It would refuse the updates below before the rules that they are about. It has its own test.
    await client.query('alter table matches disable trigger matches_keep_setup');

    const cases: [query: string, refusedBy: string | undefined][] = [
      // One active version, unique numbers.
      [version(2, true), 'versions_one_active'],
      [version(1, false), 'versions_player_number_unique'],
      [version(0, false), 'versions_number_valid'],
      [version(2, false), undefined],
      [version(3, false), undefined],
      [version(4, false, 9), 'versions_player_id_players_id_fk'],
      [`update versions set active = true where number = 2`, 'versions_one_active'],

      // Names.
      [player('NightShift', '3'), 'players_name_unique'],
      [`update players set name = 'KILOVOLT' where id = '${id(1)}'`, 'players_name_unique'],
      [`update players set name = 'NIGHTSHIFT' where id = '${id(1)}'`, undefined],
      [player('hunter', '3'), 'players_name_reserved'],
      [player('SENTRY', '3'), 'players_name_reserved'],
      [player(null, '3'), undefined],
      [player(null, '4'), undefined],
      [player('other', '1'), 'players_google_subject_unique'],
      [player('other', ''), 'players_google_subject_valid'],
      [player('other', '1'.repeat(256)), 'players_google_subject_valid'],
      [`insert into players (name) values ('other')`, 'players_google_subject_valid'],

      // Built-in bots.
      [`insert into players (name, built_in) values ('Hunter', true)`, undefined],
      [`insert into players (name, built_in) values ('Hunter', true)`, 'players_name_unique'],
      [`insert into players (name, built_in) values ('hunter', true)`, 'players_name_reserved'],
      [`insert into players (name, built_in) values ('Impostor', true)`, 'players_name_reserved'],
      [`insert into players (built_in) values (true)`, 'players_name_reserved'],
      [
        `insert into players (google_subject, name, built_in) values ('5', 'Charger', true)`,
        'players_google_subject_valid',
      ],

      // Ratings, sessions and scripts.
      [`update players set rating = 'NaN'`, 'players_rating_finite'],
      [`update players set rating = '-Infinity'`, 'players_rating_finite'],
      [
        `insert into sessions values ('raw-token', '${id(1)}', now(), now() + interval '1 day')`,
        'sessions_token_hash_valid',
      ],
      [
        `insert into sessions values ('${HASH}', '${id(1)}', now(), now())`,
        'sessions_expiry_valid',
      ],
      [
        `insert into versions (player_id, number, bot_name, script, active) values ('${id(1)}', 9, 'Bot', '[]', false)`,
        'versions_script_valid',
      ],
      [
        `insert into versions (player_id, number, bot_name, script, active) values ('${id(1)}', 9, '', '${SCRIPT}', false)`,
        'versions_bot_name_valid',
      ],

      // Runs and series.
      [`insert into ranking_runs (version_id) values ('${id(11)}')`, 'ranking_runs_pkey'],
      [`update ranking_runs set status = 'done'`, 'ranking_runs_status_valid'],
      [`update ranking_runs set status = 'ranked'`, 'ranking_runs_result_complete'],
      [`update ranking_runs set rank = 9`, 'ranking_runs_result_complete'],
      [`update ranking_runs set rating_before = 'NaN'`, 'ranking_runs_ratings_finite'],
      [
        `update ranking_runs set status = 'ranked', rating_before = 1200, rating_after = 1219.5, rank = 0`,
        'ranking_runs_rank_valid',
      ],
      [
        `insert into series (version_id, player_id, opponent_id, opponent_version_id, position)
         values ('${id(11)}', '${id(1)}', '${id(1)}', '${id(11)}', 2)`,
        'series_not_against_self',
      ],
      [
        `insert into series (version_id, player_id, opponent_id, opponent_version_id, position)
         values ('${id(11)}', '${id(1)}', '${id(2)}', '${id(21)}', 2)`,
        'series_opponent_unique',
      ],
      // The same opponent under another player's ID.
      [
        `insert into series (version_id, player_id, opponent_id, opponent_version_id, position)
         select '${id(11)}', '${id(1)}', id, '${id(21)}', 2 from players where built_in`,
        'series_opponent_version_fk',
      ],
      [
        `insert into series (version_id, player_id, opponent_id, opponent_version_id, position)
         values ('${id(11)}', '${id(2)}', '${id(1)}', '${id(11)}', 2)`,
        'series_version_fk',
      ],
      [`update series set finished_at = now()`, 'series_result_complete'],
      [
        `update series set finished_at = now(), opponent_rating = 'NaN', rating_change = 1`,
        'series_ratings_finite',
      ],
      [`update series set position = 0`, 'series_position_valid'],

      // Matches.
      [
        `insert into matches (series_id, position, seed, map_id, engine_version, player_bot)
         values ('${id(31)}', 1, 'ffffff', 'arena-1', '1.0.0', 'A')`,
        'matches_position_unique',
      ],
      [
        `insert into matches (series_id, position, seed, map_id, engine_version, player_bot)
         values ('${id(31)}', 3, '8f3a2c', 'arena-1', '1.0.0', 'A')`,
        'matches_seed_unique',
      ],
      [`update matches set seed = '8F3A2C' where position = 1`, 'matches_seed_valid'],
      [`update matches set seed = '8f3a2' where position = 1`, 'matches_seed_valid'],
      [`update matches set position = 0 where position = 1`, 'matches_position_valid'],
      [`update matches set player_bot = 'C'`, 'matches_player_bot_valid'],
      [`update matches set winner = 'A'`, 'matches_result_complete'],
      [`update matches set played_at = now()`, 'matches_result_complete'],
      [`update matches set ${PLAYED}`.replace(`'A'`, `'C'`), 'matches_winner_valid'],
      [`update matches set ${PLAYED}`.replace('destroyed', 'bored'), 'matches_reason_valid'],
      [`update matches set ${PLAYED}`.replace('= 47', '= 0'), 'matches_turns_valid'],
      [`update matches set ${PLAYED}`.replace(HASH, HASH.toUpperCase()), 'matches_log_hash_valid'],
    ];
    for (const [query, refusedBy] of cases) {
      expect(await refusal(client, query), query).toBe(refusedBy);
    }
  });
});

describe('a display name', () => {
  const names = [
    ...['abc', 'a-1', '_a_', '1-a', 'x'.repeat(20), 'I_i', 'kilo-volt'],
    ...[
      'ab',
      'x'.repeat(21),
      '',
      '123',
      '1_2-3',
      'two words',
      'abc\n',
      ' abc',
      'a.b',
      'a@b.example',
    ],
    // Letters that look like, or have the same capital as, one from A to Z.
    ...['Jose\u0301', 'José', 'ıtem', 'İtem', 'ſentry', '\u212Aelvin', 'аdmin', 'ß-ss', '名前名'],
  ];

  databaseTest('is valid exactly if the contract says so', async ({ database }) => {
    await withClients(database.url, async (client) => {
      for (const [index, name] of names.entries()) {
        const query = `insert into players (google_subject, name) values ($1, $2)`;
        const stored = await client.query(query, [String(index), name]).then(
          () => true,
          (error: unknown) => {
            expect(error).toMatchObject({ constraint: 'players_name_valid' });
            return false;
          },
        );
        expect(stored, JSON.stringify(name)).toBe(displayNameSchema.safeParse(name).success);
      }
    });
  });
});

/** Runs `first` in a transaction that is still open when `second` starts, then commits it. */
async function together(url: string, first: string, second: string): Promise<string | undefined> {
  let result: string | undefined;
  await withClients(url, async (a, b) => {
    const { rows } = await b.query<{ pid: number }>('select pg_backend_pid() as pid');
    await a.query('begin');
    await a.query(first);
    const waiting = refusal(b, second);
    // Without this the test could pass because the second one simply came later.
    const isWaiting = `select wait_event_type from pg_stat_activity where pid = ${rows[0]?.pid ?? 0}`;
    await expect
      .poll(async () => (await a.query<Record<string, unknown>>(isWaiting)).rows, {
        timeout: 10_000,
      })
      .toEqual([{ wait_event_type: 'Lock' }]);
    await a.query('commit');
    result = await waiting;
  });
  return result;
}

databaseTest('keeps the rules when two connections write at once', async ({ database }) => {
  await withClients(database.url, async (client) => {
    await client.query(START);
    await client.query(version(2, false));
  });
  const play = (winner: string) =>
    `update matches set ${PLAYED} where position = 1`.replace("'A'", `'${winner}'`);
  const finish = `update series set ${FINISHED}`;

  const cases: [first: string, second: string, refusedBy: string][] = [
    [version(3, false), version(3, false), 'versions_player_number_unique'],
    [player('glasswire', '3'), player('GlassWire', '4'), 'players_name_unique'],
    [player('bitrot', '5'), player('saltflat', '5'), 'players_google_subject_unique'],
    [play('A'), play('B'), '23001'],
    [
      play('A').replace('position = 1', 'position = 2'),
      'delete from matches where position = 2',
      '23001',
    ],
    [finish, finish, '23001'],
  ];
  for (const [first, second, refusedBy] of cases) {
    expect(await together(database.url, first, second), second).toBe(refusedBy);
  }

  // Both replace the active version, as two submissions would.
  const replace = (number: number) =>
    `update versions set active = false where player_id = '${id(1)}' and active; ${version(number, true)}`;
  expect(await together(database.url, replace(4), replace(5))).toBe('versions_one_active');
  await withClients(database.url, async (client) => {
    const { rows } = await client.query(
      `select number from versions where player_id = '${id(1)}' and active`,
    );
    expect(rows).toEqual([{ number: 4 }]);
    const winners = await client.query(`select winner from matches where position = 1`);
    expect(winners.rows).toEqual([{ winner: 'A' }]);
  });
});

databaseTest('keeps a stored version as it is, except for being active', async ({ database }) => {
  await withClients(database.url, async (client) => {
    await client.query(START);
    const stored = async () =>
      (await client.query<Record<string, unknown>>('select * from versions order by id')).rows;
    const before = await stored();

    const { rows: columns } = await client.query<{ name: string }>(
      `select column_name as name from information_schema.columns
       where table_name = 'versions' and column_name <> 'active'`,
    );
    const changes: Record<string, string> = {
      id: `'${id(99)}'`,
      player_id: `'${id(2)}'`,
      number: '7',
      bot_name: `'Other'`,
      script: `'{"astVersion":1,"body":[]}'`,
      created_at: `'2020-01-01'`,
    };
    // So that a column added later is tested as well.
    expect(columns.map(({ name }) => name).sort()).toEqual(Object.keys(changes).sort());

    const queries = [
      ...Object.entries(changes).map(
        ([column, value]) => `update versions set ${column} = ${value} where id = '${id(11)}'`,
      ),
      `update versions set script = jsonb_set(script, '{astVersion}', '2')`,
      `update versions set script = script || '{"note":"x"}', active = false`,
      `update versions set script = null`,
      `insert into versions select * from versions where id = '${id(11)}'
         on conflict (id) do update set script = '{"astVersion":1,"body":[]}'`,
      `merge into versions using (select 1) as one on true when matched then update set number = number + 1`,
      `delete from versions`,
      `truncate versions cascade`,
      `truncate players cascade`,
    ];
    for (const query of queries) {
      expect(await refusal(client, query), query).toBe('23001');
      expect(await stored(), query).toEqual(before);
    }

    expect(await refusal(client, 'update versions set active = false')).toBeUndefined();
    expect(await refusal(client, 'update versions set active = true')).toBeUndefined();
    expect(await stored()).toEqual(before);

    // A new column is protected without anyone thinking of it.
    await client.query('alter table versions add column later int default 1');
    expect(await refusal(client, 'update versions set later = 2')).toBe('23001');
  });
});

databaseTest('keeps the result of a match and of a series', async ({ database }) => {
  await withClients(database.url, async (client) => {
    await client.query(START);

    // Until then, both can be changed and removed.
    const open = `update matches set engine_version = '1.0.1' where position = 1`;
    expect(await refusal(client, open)).toBeUndefined();
    expect(await refusal(client, `delete from matches where position = 2`)).toBeUndefined();
    // A draw.
    const draw = `update matches set ${PLAYED}`.replace(`winner = 'A'`, 'winner = null');
    expect(await refusal(client, draw)).toBeUndefined();
    expect(await refusal(client, `update series set ${FINISHED}`)).toBeUndefined();

    for (const query of [
      `update matches set winner = 'B'`,
      `update matches set seed = 'ffffff'`,
      `update matches set played_at = null, winner = null, reason = null, turns = null, log_hash = null`,
      `delete from matches`,
      `truncate matches`,
      `update series set rating_change = 0`,
      `update series set finished_at = null, opponent_rating = null, rating_change = null`,
      `delete from series`,
      `truncate series cascade`,
    ]) {
      expect(await refusal(client, query), query).toBe('23001');
    }
  });
});

databaseTest('keeps the setup of a match and the result of a run', async ({ database }) => {
  await withClients(database.url, async (client) => {
    await client.query(START);
    for (const change of [
      `seed = 'ffffff'`,
      `player_bot = 'B'`,
      `position = 9`,
      `id = '${id(49)}'`,
      `played_at = now(), reason = 'turn-limit', turns = 200, log_hash = '${HASH}', seed = 'ffffff'`,
    ]) {
      const query = `update matches set ${change} where position = 1`;
      expect(await refusal(client, query), change).toBe('23001');
    }

    // Before it's ranked, a run can fail and go on.
    for (const status of ['failed', 'ranking']) {
      const query = `update ranking_runs set status = '${status}'`;
      expect(await refusal(client, query)).toBeUndefined();
    }
    const ranked = `update ranking_runs set status = 'ranked', rating_before = 1, rating_after = 1, rank = 1`;
    expect(await refusal(client, ranked)).toBeUndefined();
    for (const query of [
      `update ranking_runs set status = 'ranking', rating_after = null, rank = null`,
      `update ranking_runs set status = 'failed', rating_after = null, rank = null`,
      `update ranking_runs set rank = 2`,
      `delete from ranking_runs`,
    ]) {
      expect(await refusal(client, query), query).toBe('23001');
    }
  });
});

databaseTest(
  'keeps players who have versions, and removes sessions with others',
  async ({ database }) => {
    await withClients(database.url, async (client) => {
      await client.query(START);
      await client.query(player('visitor', '3'));
      await client.query(
        `insert into sessions select '${HASH}', id, now(), now() + interval '1 day' from players where name = 'visitor'`,
      );

      expect(await refusal(client, `delete from players where name = 'nightshift'`)).toBe(
        'versions_player_id_players_id_fk',
      );
      expect(await refusal(client, `delete from players where name = 'visitor'`)).toBeUndefined();
      expect((await client.query('select * from sessions')).rows).toEqual([]);
    });
  },
);

databaseTest('gives back exactly what was stored', async ({ database: { db } }) => {
  const rating = 1200 + 32 * (0.65 - 1 / (1 + 10 ** (16 / 400)));
  const [stored] = await db.insert(players).values({ googleSubject: '1', rating }).returning();
  if (!stored) throw new Error('nothing was stored');
  expect(stored).toMatchObject({ rating, name: null, builtIn: false });

  const script = { astVersion: 1 as const, body: [{ id: 1, type: 'shoot' as const }] };
  // 40 characters, but 80 in JavaScript's length.
  const botName = '🤖'.repeat(40);
  const [version] = await db
    .insert(versions)
    .values({ playerId: stored.id, number: 1, botName, script, active: true })
    .returning();
  expect(version).toMatchObject({ script, botName });
});

databaseTest('has no room for an email address, a log or a trace', async ({ database }) => {
  await withClients(database.url, async (client) => {
    const { rows } = await client.query<{ name: string }>(
      `select table_name || '.' || column_name as name from information_schema.columns
       where table_schema = 'public' and data_type in ('text', 'json', 'jsonb', 'bytea')
       order by 1`,
    );
    // ADR-006 and ADR-008. Think of both before adding a column to this list.
    expect(rows.map(({ name }) => name)).toEqual([
      'matches.engine_version',
      'matches.log_hash',
      'matches.map_id',
      'matches.player_bot',
      'matches.reason',
      'matches.seed',
      'matches.winner',
      'players.google_subject',
      'players.name',
      'ranking_runs.status',
      'sessions.token_hash',
      'versions.bot_name',
      'versions.script',
    ]);
  });
});
