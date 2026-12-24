import { botIdSchema, builtInNameSchema, endReasonSchema } from '@bot-arena/contracts';
import type { BotId, EndReason, Program } from '@bot-arena/contracts';
import { sql } from 'drizzle-orm';
import type { AnyColumn } from 'drizzle-orm';
import {
  boolean,
  check,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// The tables of ranked play. After a change here, `pnpm db:generate` writes the migration.
//
// The database keeps these rules itself, whatever the code does. Drizzle can't describe triggers,
// so the rules that need one are in `migrations/0001_final_rows.sql`:
// - A version never changes, except for `active`, and is never removed.
// - A match that was played and a series that was finished never change and are never removed.
// And in `migrations/0003_ranked_runs.sql`:
// - A run that ended as `ranked` never changes and is never removed.
// - A match keeps its series, position, seed and sides, also before it's played.

// JavaScript's dates have milliseconds. With more digits here, a time that was read and sent back
// would no longer be equal to the stored one.
const time = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });

/** The values as SQL literals. They come from the contract, never from a request. */
const listed = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value}'`).join(', '));

/** Not NaN and not infinite. Postgres sorts NaN above everything. */
const isFinite = (column: AnyColumn) => sql`${column} > '-Infinity' and ${column} < 'Infinity'`;

const isSha256 = (column: AnyColumn) => sql`${column} ~ '^[0-9a-f]{64}$'`;

const builtInNames = builtInNameSchema.options;

export const players = pgTable(
  'players',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Google's ID for the account. Only built-in bots have none. */
    googleSubject: text('google_subject').unique('players_google_subject_unique'),
    /** `null` until the player chooses one. */
    name: text('name'),
    builtIn: boolean('built_in').notNull().default(false),
    /** With its fraction. A double comes back as exactly the number that was stored. */
    rating: doublePrecision('rating').notNull().default(1200),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (table) => [
    // "C" changes only A to Z, whatever language the database is set to. No other letters get past
    // the check below, so no two names can differ by case alone.
    uniqueIndex('players_name_unique').on(sql`lower(${table.name} collate "C")`),
    check(
      'players_name_valid',
      sql`${table.name} collate "C" ~ '^(?=[0-9_-]*[A-Za-z])[A-Za-z0-9_-]{3,20}$'`,
    ),
    check(
      'players_name_reserved',
      sql`case when ${table.builtIn}
        then ${table.name} is not null and ${table.name} in (${listed(builtInNames)})
        else ${table.name} is null or lower(${table.name} collate "C") not in (${listed(builtInNames.map((name) => name.toLowerCase()))})
      end`,
    ),
    check(
      'players_google_subject_valid',
      sql`case when ${table.builtIn}
        then ${table.googleSubject} is null
        else ${table.googleSubject} is not null and length(${table.googleSubject}) between 1 and 255
      end`,
    ),
    check('players_rating_finite', isFinite(table.rating)),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    /** The SHA-256 of the cookie's token, so that nobody can sign in with what is stored here. */
    tokenHash: text('token_hash').primaryKey(),
    playerId: uuid('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    createdAt: time('created_at').notNull().defaultNow(),
    expiresAt: time('expires_at').notNull(),
  },
  (table) => [
    check('sessions_token_hash_valid', isSha256(table.tokenHash)),
    check('sessions_expiry_valid', sql`${table.expiresAt} > ${table.createdAt}`),
  ],
);

export const versions = pgTable(
  'versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    playerId: uuid('player_id')
      .notNull()
      .references(() => players.id),
    number: integer('number').notNull(),
    botName: text('bot_name').notNull(),
    /** The AST, with its `astVersion`. */
    script: jsonb('script').$type<Program>().notNull(),
    /** Clear the old version's before setting the new one's, in one transaction. */
    active: boolean('active').notNull(),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (table) => [
    unique('versions_player_number_unique').on(table.playerId, table.number),
    uniqueIndex('versions_one_active')
      .on(table.playerId)
      .where(sql`${table.active}`),
    // For the references from `series`, which name a version together with its player.
    unique('versions_id_player_unique').on(table.id, table.playerId),
    check('versions_number_valid', sql`${table.number} >= 1`),
    check('versions_bot_name_valid', sql`char_length(${table.botName}) between 1 and 40`),
    check(
      'versions_script_valid',
      sql`jsonb_typeof(${table.script}) = 'object' and ${table.script} ? 'astVersion'`,
    ),
  ],
);

/** How the ranking of a version is going. A version has one run, which a retry continues. */
export const rankingRuns = pgTable(
  'ranking_runs',
  {
    versionId: uuid('version_id')
      .primaryKey()
      .references(() => versions.id),
    status: text('status', { enum: ['ranking', 'ranked', 'failed'] })
      .notNull()
      .default('ranking'),
    /** When the run last showed that it's alive. An old one can be picked up again. */
    heartbeatAt: time('heartbeat_at').notNull().defaultNow(),
    /** Who is working on the run: a random ID, new each time that someone picks it up. */
    worker: uuid('worker'),
    /** How often it was picked up since it last finished a series. */
    attempts: integer('attempts').notNull().default(0),
    ratingBefore: doublePrecision('rating_before'),
    /** This and `rank` are from when the run finished. */
    ratingAfter: doublePrecision('rating_after'),
    rank: integer('rank'),
  },
  (table) => [
    index('ranking_runs_unfinished')
      .on(table.heartbeatAt)
      .where(sql`${table.status} = 'ranking'`),
    check('ranking_runs_status_valid', sql`${table.status} in ('ranking', 'ranked', 'failed')`),
    check(
      'ranking_runs_result_complete',
      sql`case when ${table.status} = 'ranked'
        then num_nonnulls(${table.ratingBefore}, ${table.ratingAfter}, ${table.rank}) = 3
        else num_nonnulls(${table.ratingAfter}, ${table.rank}) = 0
      end`,
    ),
    check(
      'ranking_runs_ratings_finite',
      sql`${isFinite(table.ratingBefore)} and ${isFinite(table.ratingAfter)}`,
    ),
    check('ranking_runs_rank_valid', sql`${table.rank} >= 1`),
  ],
);

/** Ten matches against one opponent. All of a run's are stored when its opponents are chosen. */
export const series = pgTable(
  'series',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** The version being ranked. */
    versionId: uuid('version_id')
      .notNull()
      .references(() => rankingRuns.versionId),
    /** Whose version it is, here so that the database can compare it with the opponent. */
    playerId: uuid('player_id').notNull(),
    opponentId: uuid('opponent_id').notNull(),
    /** What the opponent plays with, even if they submit another version meanwhile. */
    opponentVersionId: uuid('opponent_version_id').notNull(),
    /** From 1, in the order the ratings are updated. */
    position: integer('position').notNull(),
    /** Set together with the two below, in the transaction that updates both ratings. */
    finishedAt: time('finished_at'),
    /** Before the series. */
    opponentRating: doublePrecision('opponent_rating'),
    /** Added to the player's rating and taken from the opponent's. */
    ratingChange: doublePrecision('rating_change'),
  },
  (table) => [
    foreignKey({
      name: 'series_version_fk',
      columns: [table.versionId, table.playerId],
      foreignColumns: [versions.id, versions.playerId],
    }),
    foreignKey({
      name: 'series_opponent_version_fk',
      columns: [table.opponentVersionId, table.opponentId],
      foreignColumns: [versions.id, versions.playerId],
    }),
    unique('series_opponent_unique').on(table.versionId, table.opponentId),
    unique('series_position_unique').on(table.versionId, table.position),
    // For a player's finished series in either role, newest first: their matches and the leaderboard.
    index('series_finished_by_player')
      .on(table.playerId, table.finishedAt, table.id)
      .where(sql`${table.finishedAt} is not null`),
    index('series_finished_by_opponent')
      .on(table.opponentId, table.finishedAt, table.id)
      .where(sql`${table.finishedAt} is not null`),
    check('series_not_against_self', sql`${table.playerId} <> ${table.opponentId}`),
    check('series_position_valid', sql`${table.position} >= 1`),
    check(
      'series_result_complete',
      sql`num_nonnulls(${table.finishedAt}, ${table.opponentRating}, ${table.ratingChange}) in (0, 3)`,
    ),
    check(
      'series_ratings_finite',
      sql`${isFinite(table.opponentRating)} and ${isFinite(table.ratingChange)}`,
    ),
  ],
);

/** One match: what is needed to play it again (ADR-006) and, once it was played, its result. */
export const matches = pgTable(
  'matches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    seriesId: uuid('series_id')
      .notNull()
      .references(() => series.id),
    /** From 1, in the order they're played. */
    position: integer('position').notNull(),
    seed: text('seed').notNull(),
    mapId: text('map_id').notNull(),
    engineVersion: text('engine_version').notNull(),
    /** Which bot the version being ranked is. The opponent's is the other one. */
    playerBot: text('player_bot').$type<BotId>().notNull(),
    /** Set together with the result below. */
    playedAt: time('played_at'),
    /** `null` for a draw, and until the match was played. */
    winner: text('winner').$type<BotId>(),
    reason: text('reason').$type<EndReason>(),
    turns: integer('turns'),
    /** The SHA-256 of the canonical event log. */
    logHash: text('log_hash'),
  },
  (table) => [
    unique('matches_position_unique').on(table.seriesId, table.position),
    unique('matches_seed_unique').on(table.seriesId, table.seed),
    check('matches_position_valid', sql`${table.position} >= 1`),
    check('matches_seed_valid', sql`${table.seed} ~ '^[0-9a-f]{6}$'`),
    check('matches_player_bot_valid', sql`${table.playerBot} in (${listed(botIdSchema.options)})`),
    check('matches_winner_valid', sql`${table.winner} in (${listed(botIdSchema.options)})`),
    check('matches_reason_valid', sql`${table.reason} in (${listed(endReasonSchema.options)})`),
    check('matches_turns_valid', sql`${table.turns} >= 1`),
    check('matches_log_hash_valid', isSha256(table.logHash)),
    check(
      'matches_result_complete',
      sql`num_nonnulls(${table.playedAt}, ${table.reason}, ${table.turns}, ${table.logHash}) = 4
        or num_nonnulls(${table.playedAt}, ${table.reason}, ${table.turns}, ${table.logHash}, ${table.winner}) = 0`,
    ),
  ],
);
