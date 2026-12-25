import { createHash, randomUUID } from 'node:crypto';
import { arena1, matchListSchema, matchSchema, matchTraceSchema } from '@bot-arena/contracts';
import type { BotId, Match, MatchSummary, Outcome } from '@bot-arena/contracts';
import { playMatch, serializeLog } from '@bot-arena/engine';
import { builtInPrograms } from '@bot-arena/script';
import { eq, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import { createApp } from '../src/app.ts';
import { openDatabase } from '../src/database/client.ts';
import { updateDatabase } from '../src/database/migrations.ts';
import { matches, players, series, versions } from '../src/database/schema.ts';
import { MAX_WAITING } from '../src/matches/replays.ts';
import { finishSeries } from '../src/ranking/finish.ts';
import { plan, readPlan } from '../src/ranking/plan.ts';
import { playSeries } from '../src/ranking/play.ts';
import { claimRun } from '../src/ranking/run.ts';
import { connect } from './database.ts';
import { addSeries, all, outcomes, tamper, work } from './matchesTest.ts';
import { addPlayer, enter } from './rankingTest.ts';
import { signInTest as it } from './signInTest.ts';
import type { Browser, World } from './signInTest.ts';
import { finishRuns, join, submit } from './versionsTest.ts';

const { hunter, charger, sentry } = builtInPrograms;

const idOf = async (browser: Browser) =>
  ((await (await browser.request('/api/me')).json()) as { id: string }).id;
const getMatch = (browser: Browser, id: string) => browser.request(`/api/matches/${id}`);
const getTrace = (browser: Browser, id: string, bot: string) =>
  browser.request(`/api/matches/${id}/trace?bot=${bot}`);
const list = async (browser: Browser, player: string, before?: string) => {
  const query = before === undefined ? '' : `&before=${before}`;
  const response = await browser.request(`/api/matches?player=${player}${query}`);
  expect(response.status).toBe(200);
  return matchListSchema.parse(await response.json());
};

/** Two players whose bots have met, without anyone else. `first` submitted before `second`. */
async function meet(world: World) {
  const first = await join(world, '1');
  await submit(first, { botName: 'First secret', script: sentry });
  await work(world);
  // There was nobody to play against.
  expect(world.logged()).toMatch(/^Ranking: version \S+ failed/);
  world.clearLog();
  const second = await join(world, '2');
  await submit(second, { botName: 'Second secret', script: hunter });
  await work(world);
  const { matches: played } = await list(second, await idOf(second));
  expect(played).toHaveLength(10);
  return { first, second, played };
}

const sideOf = (played: MatchSummary[], bot: BotId) => {
  const match = played.find((one) => one.bot === bot);
  if (!match) throw new Error('There is no such match.');
  return match.id;
};
const otherBot = (bot: BotId): BotId => (bot === 'A' ? 'B' : 'A');

describe('a match', () => {
  it('is played again from what is stored, for anyone', async ({ world, database: { db } }) => {
    const { first, second, played } = await meet(world);
    for (const { id, playedAt, bot, outcome, reason, turns } of played) {
      const answer = await all(await getMatch(world.browser(), id));
      expect(answer.status).toBe(200);
      const match: Match = matchSchema.parse(JSON.parse(answer.body));
      const [stored] = await db.select().from(matches).where(eq(matches.id, id));
      // Not by the code that is being tested.
      const scripts = bot === 'A' ? { A: hunter, B: sentry } : { A: sentry, B: hunter };
      const { log } = playMatch({ map: arena1, seed: stored?.seed ?? '', scripts });
      expect(match.log).toEqual(log);
      expect(createHash('sha256').update(serializeLog(match.log)).digest('hex')).toBe(
        stored?.logHash,
      );
      const me = { id: await idOf(second), name: 'player_2', builtIn: false };
      const them = { id: await idOf(first), name: 'player_1', builtIn: false };
      expect(match).toMatchObject({ id, playedAt });
      expect(match.players).toEqual(bot === 'A' ? { A: me, B: them } : { A: them, B: me });
      const { winner } = match.log.result;
      expect(outcome).toBe(winner === null ? 'draw' : winner === bot ? 'win' : 'loss');
      expect(match.log.result).toMatchObject({ reason, turns });

      // The same for everyone, and nothing that only a trace has.
      expect(await all(await getMatch(first, id))).toEqual(answer);
      expect(await all(await getMatch(second, id))).toEqual(answer);
      expect(answer.body).not.toMatch(
        /node|sensor|steps|scan|radar|script"|secret|versionId|versionNumber/i,
      );
    }
    expect(world.logged()).toBe('');
  });

  it('shows the names that its players have now', async ({ world }) => {
    const { first, second, played } = await meet(world);
    const app = createApp(world.options);
    const id = sideOf(played, 'A');
    const names = async () => {
      const response = await app.request(`/api/matches/${id}`);
      const { players } = matchSchema.parse(await response.json());
      return [players.A.name, players.B.name];
    };
    expect(await names()).toEqual(['player_2', 'player_1']);
    await second.setName('renamed');
    expect(await names()).toEqual(['renamed', 'player_1']);
    const [latest] = (await list(first, await idOf(first))).matches;
    expect(latest?.opponent.name).toBe('renamed');
  });

  it('that was changed by hand is an error, also if its log was kept', async ({
    world,
    database: { db },
  }) => {
    const { first, second, played } = await meet(world);
    const app = createApp(world.options);
    const id = sideOf(played, 'A');
    const ask = async () => all(await app.request(`/api/matches/${id}`));
    const unchanged = await ask();
    expect(unchanged.status).toBe(200);
    // It would refuse the first change, because it makes all seeds of the series the same.
    await db.execute(sql`alter table matches drop constraint matches_seed_unique`);
    await db.execute(sql`create table original as select * from matches`);

    const bodies = { type: `"First secret"`, other: '[{"id":1,"type":"shoot"}]' };
    // What someone with full access to the database could do, or a release that is wrong.
    const changes: [table: 'matches' | 'versions', change: string, logged: string][] = [
      ['matches', `seed = case seed when '00002a' then '00002b' else '00002a' end`, 'log'],
      ['matches', `player_bot = case player_bot when 'A' then 'B' else 'A' end`, 'log'],
      ['matches', `log_hash = '${'0'.repeat(64)}'`, 'log'],
      ['matches', `winner = case winner when 'A' then 'B' else 'A' end`, 'another result'],
      [
        'matches',
        `reason = case reason when 'destroyed' then 'turn-limit' else 'destroyed' end`,
        'another result',
      ],
      ['matches', `turns = turns + 1`, 'another result'],
      ['matches', `map_id = 'arena-2'`, '(engine 1.1.0)'],
      // The one before, which would give these scripts another log.
      ['matches', `engine_version = '1.0.0'`, 'log'],
      ['matches', `engine_version = '0.9.0'`, '(engine 0.9.0)'],
      ['matches', `engine_version = 'First secret'`, '(engine unknown)'],
      ['versions', `script = '{"astVersion":1,"body":${bodies.other}}'`, 'log'],
      ['versions', `script = '{"astVersion":1,"body":${bodies.type}}'`, 'could not be played'],
    ];
    for (const [table, change, why] of changes) {
      await tamper(db, table, change);
      // The scripts of a version never change, so for those only what isn't kept can notice it.
      const elsewhere = await all(await getMatch(first, id));
      const answers = table === 'matches' ? [await ask(), elsewhere] : [elsewhere];
      const isSwapped = change.startsWith('player_bot');
      const [owner, other] = isSwapped ? [first, second] : [second, first];
      answers.push(await all(await getTrace(owner, id, 'A')));
      for (const { status, body, headers } of answers) {
        expect(status, change).toBe(500);
        expect(body, change).toBe('{"error":"replay-mismatch"}');
        expect(headers, change).toContainEqual(['cache-control', 'no-store']);
      }
      // Someone else doesn't even learn that.
      expect((await getTrace(other, id, 'A')).status, change).toBe(403);
      for (const line of world.logged().split('\n').slice(-answers.length)) {
        expect(line).toMatch(new RegExp(`^Replay: match ${id} [a-zA-Z0-9 .()]+\\.$`));
        expect(line).toContain(why);
        expect(line).not.toMatch(/secret|player_|shoot|body/);
      }
      if (table === 'versions') continue;
      await tamper(
        db,
        table,
        `(seed, player_bot, log_hash, winner, reason, turns, map_id, engine_version) = (select
          seed, player_bot, log_hash, winner, reason, turns, map_id, engine_version
          from original where original.id = matches.id)`,
      );
      expect(await ask(), change).toEqual(unchanged);
    }
  });

  it('gets an error when the database stands still, and works again afterwards', async ({
    world,
    database: { db, url },
  }) => {
    const { second, played } = await meet(world);
    const id = sideOf(played, 'A');
    const { close, ...impatient } = openDatabase(url, { queryTimeout: 1_000 });
    const isReachable = () => Promise.resolve(true);
    const app = createApp({ ...world.options, database: { ...impatient, isReachable } });
    const ask = async (path = '') => all(await app.request(`/api/matches/${id}${path}`));
    const holder = await connect(url);
    try {
      // Until the scripts are read, everything works.
      await holder.query('begin; lock table versions');
      const stuck = await Promise.all([ask(), ask(), ask()]);
      for (const { status, body } of stuck) {
        expect(status).toBe(500);
        expect(body).toBe('{"error":"internal"}');
      }
      await holder.query('rollback');
      expect((await ask()).status).toBe(200);
      expect((await getTrace(second, id, 'A')).status).toBe(200);
      expect(await db.$count(matches)).toBe(10);
      expect(world.logged()).toMatch(/API: GET \/api\/matches\/:id failed \(unknown\)\.$/);
    } finally {
      await holder.end();
      await close();
    }
  });
});

it('that would have to wait too long is refused, with the time to try again', async ({
  world,
  database: { db, transaction },
}) => {
  const me = await addPlayer(db);
  const ids: string[] = [];
  while (ids.length <= MAX_WAITING) {
    ids.push(...(await addSeries(db, me, await addPlayer(db), outcomes(5))));
  }
  // Everything is answered but the question for the scripts.
  const { promise: gate, resolve: release } = Promise.withResolvers<undefined>();
  const slow = new Proxy(db, {
    get: (target, key) => {
      if (key !== 'select') return Reflect.get(target, key) as unknown;
      return (fields: object) => {
        const query = target.select(fields as Parameters<typeof target.select>[0]);
        if (!('script' in fields)) return query;
        return {
          from: (table: typeof versions) => ({
            where: (is: SQL) => gate.then(() => query.from(table).where(is)),
          }),
        };
      };
    },
  });
  const isReachable = () => Promise.resolve(true);
  const database = { db: slow, transaction, isReachable };
  // As if they came from many visitors.
  const app = createApp({ ...world.options, database, visitorLimits: 'none' });
  const answers = ids
    .slice(0, MAX_WAITING + 1)
    .map(async (id) => app.request(`/api/matches/${id}`));
  // Whichever came last. The others wait.
  const refused = await Promise.race(answers);
  expect(refused.status).toBe(429);
  expect(await refused.json()).toEqual({ error: 'rate-limited' });
  expect(refused.headers.get('retry-after')).toBe('5');
  release(undefined);
  const statuses = (await Promise.all(answers)).map(({ status }) => status);
  // These logs were never real.
  expect(statuses.filter((status) => status === 500)).toHaveLength(MAX_WAITING);
});

describe('a trace', () => {
  it('is the bot’s own, from both sides, and only for its owner', async ({ world }) => {
    const { first, second, played } = await meet(world);
    for (const bot of ['A', 'B'] as const) {
      const id = sideOf(played, bot);
      const { log } = matchSchema.parse(await (await getMatch(second, id)).json());
      const scripts = bot === 'A' ? { A: hunter, B: sentry } : { A: sentry, B: hunter };
      const { traces } = playMatch({ map: arena1, seed: log.seed, scripts });

      const mine = await getTrace(second, id, bot);
      expect(mine.headers.get('cache-control')).toBe('no-store');
      expect(mine.headers.get('content-type')).toBe('application/json');
      const run = matchTraceSchema.parse(await mine.json());
      expect(run).toMatchObject({ builtIn: false, versionNumber: 1, botName: 'Second secret' });
      expect(run.script).toEqual(hunter);
      expect(run.trace).toEqual(traces[bot]);

      const theirs = matchTraceSchema.parse(
        await (await getTrace(first, id, otherBot(bot))).json(),
      );
      expect(theirs).toMatchObject({ builtIn: false, botName: 'First secret' });
      expect(theirs.script).toEqual(sentry);
      expect(theirs.trace).toEqual(traces[otherBot(bot)]);

      // Nobody gets the other side, and nothing in the answer depends on the match.
      const stranger = await join(world, `stranger-${bot}`);
      const refused = await all(await getTrace(stranger, id, bot));
      expect(refused).toMatchObject({ status: 403, body: '{"error":"not-your-bot"}' });
      expect(await all(await getTrace(second, id, otherBot(bot)))).toEqual(refused);
      expect(await all(await getTrace(first, id, bot))).toEqual(refused);
      const visitor = await all(await getTrace(world.browser(), id, bot));
      expect(visitor).toMatchObject({ status: 401, body: '{"error":"signed-out"}' });
      expect(visitor.headers).toContainEqual(['cache-control', 'no-store']);
    }
    expect(world.logged()).toBe('');
  });

  it('isn’t for a session that ended, and a HEAD request gets no more', async ({ world }) => {
    const { second, played } = await meet(world);
    const id = sideOf(played, 'A');
    const cookies = [...second.cookies];
    await second.signOut();
    for (const [name, value] of cookies) second.cookies.set(name, value);
    const ended = await all(await getTrace(second, id, 'A'));
    expect(ended).toMatchObject({ status: 401, body: '{"error":"signed-out"}' });
    const path = `/api/matches/${id}/trace?bot=A`;
    const head = await world.browser().request(path, { method: 'HEAD' });
    expect(head.status).toBe(401);
  });

  it('of an old match has the version that played it', async ({ world, database: { db } }) => {
    const { first, second, played } = await meet(world);
    const id = sideOf(played, 'A');
    const before = await all(await getTrace(second, id, 'A'));
    const log = await all(await getMatch(second, id));
    await finishRuns(db);
    await submit(second, { botName: 'Newer secret', script: charger });
    await submit(first, { botName: 'Newer too', script: charger });
    await work(world);
    expect(await all(await getTrace(second, id, 'A'))).toEqual(before);
    expect(await all(await getMatch(second, id))).toEqual(log);
    expect((await getTrace(first, id, 'A')).status).toBe(403);
    // And a match of the new one has the new one.
    const [latest] = (await list(second, await idOf(second))).matches;
    const run = await getTrace(second, latest?.id ?? '', latest?.bot ?? '');
    expect(await run.json()).toMatchObject({ versionNumber: 2, botName: 'Newer secret' });
  });

  it('of a built-in bot is for everyone, and its opponent’s isn’t', async ({
    world,
    database: { db, url },
  }) => {
    await updateDatabase(url);
    const owner = await join(world, '1');
    await submit(owner, { botName: 'My secret', script: charger });
    await work(world);
    const { matches: played, more } = await list(owner, await idOf(owner));
    expect(more).toBe(true);
    const other = await join(world, '2');
    for (const { id, bot, opponent } of played.slice(0, 4)) {
      const house = otherBot(bot);
      const answers = [];
      for (const browser of [world.browser(), other, owner]) {
        answers.push(await all(await getTrace(browser, id, house)));
      }
      expect(new Set(answers.map((answer) => JSON.stringify(answer))).size).toBe(1);
      const [answer] = answers;
      expect(answer?.headers).toContainEqual(['cache-control', 'no-store']);
      const run = matchTraceSchema.parse(JSON.parse(answer?.body ?? ''));
      expect(run).toMatchObject({ builtIn: true, name: opponent.name });
      const scripts = new Map(Object.entries(builtInPrograms));
      expect(run.script).toEqual(scripts.get(opponent.name.toLowerCase()));
      expect(run.trace.bot).toBe(house);
      expect((await getTrace(world.browser(), id, bot)).status).toBe(401);
      expect((await getTrace(other, id, bot)).status).toBe(403);
      expect((await getTrace(owner, id, bot)).status).toBe(200);
    }
    expect(await db.$count(versions)).toBe(4);
  });
});

describe('a series that isn’t finished', () => {
  it('shows nothing of itself to anyone', async ({ world, database }) => {
    const { db } = database;
    const owner = await join(world, '1');
    const rival = await join(world, '2');
    await enter(database, await idOf(rival), sentry);
    await finishRuns(db);
    await addPlayer(db);
    const versionId = await enter(database, await idOf(owner), hunter);
    const run = { versionId, worker: randomUUID() };
    await claimRun(db, run.worker, versionId);
    let seed = 0;
    await plan(database, run, () => (0xabc000 + (seed += 1)).toString(16));
    const { open } = await readPlan(db, run);
    const [done, unfinished] = open;
    if (!done || !unfinished) throw new Error('There are not two series.');
    await finishSeries(database, run, done, await playSeries(done));
    // Played but not counted. The code stores both at once, so this is only by hand.
    const played = await playSeries(unfinished);
    for (const { id, winner, reason, turns, logHash } of played.slice(0, 5)) {
      const result = { playedAt: new Date(), winner, reason, turns, logHash };
      await db.update(matches).set(result).where(eq(matches.id, id));
    }

    const people = [world.browser(), owner, rival];
    const everyone = await db.select({ id: players.id }).from(players);
    const seeds = await db.select().from(matches).where(eq(matches.seriesId, unfinished.id));
    const hidden = [unfinished.id, ...seeds.flatMap(({ id, seed }) => [id, seed])];
    for (const browser of people) {
      const missing = randomUUID();
      const paths = (id: string) => [
        `/api/matches/${id}`,
        ...['A', 'B'].map((bot) => `/api/matches/${id}/trace?bot=${bot}`),
        ...everyone.map((player) => `/api/matches?player=${player.id}&before=${id}`),
      ];
      for (const { id } of unfinished.matches) {
        for (const [index, path] of paths(id).entries()) {
          const nothing = await all(await browser.request(paths(missing)[index] ?? ''));
          expect(await all(await browser.request(path)), path).toEqual(nothing);
          if (index < 3) expect(nothing).toMatchObject({ status: 404 });
        }
      }
      const open = [
        ...everyone.map(({ id }) => `/api/matches?player=${id}`),
        ...['/api/leaderboard', '/api/me', `/api/versions/${versionId}`],
        ...done.matches.map(({ id }) => `/api/matches/${id}`),
      ];
      for (const path of open) {
        const { body } = await all(await browser.request(path));
        for (const text of hidden) expect(body, path).not.toContain(text);
      }
    }
    // The other series of the same run is there.
    expect((await list(owner, await idOf(owner))).matches).toHaveLength(10);
    const { entries } = (await (await owner.request('/api/leaderboard')).json()) as {
      entries: { seriesPlayed: number }[];
    };
    expect(entries.map(({ seriesPlayed }) => seriesPlayed).sort()).toEqual([0, 1, 1]);
    expect(world.logged()).toBe('');
  });
});

describe('a player’s matches', () => {
  it('are listed newest first, in either role, page by page', async ({
    world,
    database: { db },
  }) => {
    const me = await addPlayer(db);
    const others = [await addPlayer(db), await addPlayer(db), await addPlayer(db)];
    const expected: { id: string; opponent: string; bot: BotId; outcome: Outcome }[] = [];
    const flip = { win: 'loss', draw: 'draw', loss: 'win' } as const;
    const add = async (other: { id: string; versionId: string }, mine: boolean, at: Date) => {
      const results = outcomes(3, 4);
      const ids = await addSeries(
        db,
        ...((mine ? [me, other] : [other, me]) as [typeof me, typeof me]),
        results,
        at,
      );
      const rows = ids.map((id, index) => {
        const playerBot: BotId = index % 2 === 0 ? 'A' : 'B';
        const result = results[index] ?? 'draw';
        return {
          ...{ id, opponent: other.id, bot: mine ? playerBot : otherBot(playerBot) },
          outcome: mine ? result : flip[result],
        };
      });
      expected.unshift(...rows.reverse());
    };
    for (const [index, other] of others.entries()) {
      await add(other, index % 2 === 0, new Date(1_800_000_000_000 + index * 20));
      await add(other, index % 2 === 1, new Date(1_800_000_000_010 + index * 20));
    }
    // Not mine.
    const [strangers] = [await addSeries(db, others[0] ?? me, others[1] ?? me, outcomes(5))];

    const visitor = world.browser();
    const listed: MatchSummary[] = [];
    for (let more = true; more;) {
      const page = await list(visitor, me.id, listed.at(-1)?.id);
      expect(page.matches).toHaveLength(20);
      listed.push(...page.matches);
      ({ more } = page);
    }
    expect(
      listed.map(({ id, opponent, bot, outcome }) => ({ id, opponent: opponent.id, bot, outcome })),
    ).toEqual(expected);
    expect(listed[0]).toMatchObject({ reason: 'destroyed', turns: 9 });

    // From any match on, not only from the end of a page.
    for (const [index, { id }] of expected.entries()) {
      const { matches: page, more } = await list(visitor, me.id, id);
      const rest = expected.slice(index + 1);
      expect(page.map((match) => match.id)).toEqual(rest.slice(0, 20).map((match) => match.id));
      expect(more).toBe(rest.length > 20);
    }
    const nothing = { matches: [], more: false };
    expect(await list(visitor, me.id, strangers[0])).toEqual(nothing);
    expect(await list(visitor, me.id, randomUUID())).toEqual(nothing);
    expect(await list(visitor, randomUUID())).toEqual(nothing);

    // New ones don't shift the older pages.
    const second = await list(visitor, me.id, expected[19]?.id);
    const [extra] = [await addPlayer(db)];
    await add(extra, true, new Date(1_900_000_000_000));
    expect(await list(visitor, me.id, expected[29]?.id)).toEqual(second);
  });

  it('have times in the order of the list when they were really ranked', async ({
    world,
    database: { db, url },
  }) => {
    await updateDatabase(url);
    const owner = await join(world, '1');
    await submit(owner);
    await work(world);
    const { matches: first } = await list(owner, await idOf(owner));
    const { matches: rest } = await list(owner, await idOf(owner), first.at(-1)?.id);
    const times = [...first, ...rest].map(({ playedAt }) => playedAt);
    expect(times).toHaveLength(30);
    expect(times).toEqual([...times].sort().reverse());
    const rows = await db
      .select({ at: matches.playedAt, end: series.finishedAt })
      .from(matches)
      .innerJoin(series, eq(series.id, matches.seriesId));
    for (const { at, end } of rows) expect(Number(at)).toBeLessThanOrEqual(Number(end));
  });
});

it('everything can be read while many players are ranked', async ({
  world,
  database: { db, url },
}) => {
  await updateDatabase(url);
  const entrants = await Promise.all(
    Array.from({ length: 8 }, (_, index) => join(world, String(index + 1))),
  );
  const ids = await Promise.all(entrants.map(idOf));
  for (const browser of entrants) expect((await submit(browser)).status).toBe(201);
  const app = createApp({ ...world.options, visitorLimits: 'none' });
  const progress = { done: false };
  let reads = 0;
  const read = async (path: string) => {
    const response = await app.request(path);
    expect(response.status, path).toBe(200);
    reads += 1;
    return response.json();
  };
  const readers = ids.map(async (id) => {
    do {
      const { matches: listed } = matchListSchema.parse(await read(`/api/matches?player=${id}`));
      const [latest] = listed;
      if (latest) matchSchema.parse(await read(`/api/matches/${latest.id}`));
      // The answer is checked against the contract before it's sent.
      await read('/api/leaderboard?pageSize=5&page=2');
    } while (!progress.done);
  });
  await Promise.all(world.work.splice(0).map((run) => run()));
  progress.done = true;
  await Promise.all(readers);
  expect(reads).toBeGreaterThan(24);
  const { rows } = await db.execute(sql`select from ranking_runs where status <> 'ranked'`);
  expect(rows).toEqual([]);
  expect(world.logged()).toBe('');
});
