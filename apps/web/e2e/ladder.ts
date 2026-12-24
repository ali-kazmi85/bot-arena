// Players with ranked matches, stored as if they had been played just now. The matches are real ones,
// so the API can play them again.
import { createHash, randomUUID } from 'node:crypto';
import type { BotId, Program } from '../../../packages/contracts/src/index.ts';
import { arena1 } from '../../../packages/contracts/src/index.ts';
import { ENGINE_VERSION, playMatch, serializeLog } from '../../../packages/engine/src/index.ts';
import { builtInPrograms } from '../../../packages/script/src/index.ts';
import { newName } from './accounts.ts';
import { query, together, type Query } from './database.ts';

export interface Entrant {
  id: string;
  versionId: string;
  name: string;
  /** What to type at the fake Google. */
  account: string;
  script: Program;
}

interface About {
  name?: string;
  botName?: string;
  rating?: number;
  script?: Program;
}

const only = async (run: Query, text: string, values: unknown[]) => {
  const [row] = (await run(text, values)) as { id: string }[];
  if (!row) throw new Error('Nothing was stored');
  return row.id;
};

/** A player whose active version was ranked. */
export async function addEntrant(about: About = {}): Promise<Entrant> {
  const { name = newName(), botName = 'Secret', rating = 1200, script } = about;
  const program = script ?? builtInPrograms.hunter;
  const account = randomUUID();
  return together(async (run) => {
    const id = await only(
      run,
      'insert into players (google_subject, name, rating) values ($1, $2, $3) returning id',
      [account, name, rating],
    );
    const versionId = await addVersion(run, id, 1, botName, program);
    return { id, versionId, name, account, script: program };
  });
}

/** Stores another version for a player, which takes the place of the one before. */
export const submitAs = (player: string, number: number, botName: string, script: Program) =>
  together((run) => addVersion(run, player, number, botName, script));

async function addVersion(
  run: Query,
  player: string,
  number: number,
  botName: string,
  script: Program,
) {
  await run('update versions set active = false where player_id = $1', [player]);
  const versionId = await only(
    run,
    `insert into versions (player_id, number, bot_name, script, active)
     values ($1, $2, $3, $4, true) returning id`,
    [player, number, botName, JSON.stringify(script)],
  );
  await run("insert into ranking_runs (version_id, status) values ($1, 'failed')", [versionId]);
  return versionId;
}

/** One of the game's own bots, as this run's database has it. */
export async function builtIn(bot: 'charger' | 'sentry' | 'hunter'): Promise<Entrant> {
  const [row] = (await query(
    `select players.id, players.name, versions.id as version from players
     join versions on player_id = players.id and active where built_in and lower(name) = $1`,
    [bot],
  )) as { id: string; name: string; version: string }[];
  if (!row) throw new Error(`There is no ${bot}`);
  const { id, name, version: versionId } = row;
  return { id, versionId, name, account: '', script: builtInPrograms[bot] };
}

/**
 * Plays and stores a finished series, and returns the IDs of its matches. The player is bot A in the
 * first one, and then every other time. `finishedAt` decides where it is in lists.
 */
export async function addSeries(player: Entrant, opponent: Entrant, finishedAt = new Date()) {
  const rows = Array.from({ length: 10 }, (_, index) => {
    const player_bot: BotId = index % 2 === 0 ? 'A' : 'B';
    const seed = ((index + 1) * 7919).toString(16).padStart(6, '0');
    const [A, B] =
      player_bot === 'A' ? [player.script, opponent.script] : [opponent.script, player.script];
    const { log } = playMatch({ map: arena1, seed, scripts: { A, B } });
    const log_hash = createHash('sha256').update(serializeLog(log)).digest('hex');
    return { position: index + 1, seed, player_bot, log_hash, ...log.result };
  });
  const stored = await together(async (run) => {
    const seriesId = await only(
      run,
      `insert into series (version_id, player_id, position, opponent_id, opponent_version_id,
       finished_at, opponent_rating, rating_change)
     select $1, $2, count(*) + 1, $3, $4, $5, 1200, 0 from series where version_id = $1
     returning id`,
      [player.versionId, player.id, opponent.id, opponent.versionId, finishedAt],
    );
    return (await run(
      `insert into matches (series_id, position, seed, map_id, engine_version, player_bot, played_at,
       winner, reason, turns, log_hash)
     select $1, position, seed, 'arena-1', $2, player_bot, $3, winner, reason, turns, log_hash
     from jsonb_to_recordset($4) as m (position int, seed text, player_bot text, winner text,
       reason text, turns int, log_hash text)
     returning id, position`,
      [seriesId, ENGINE_VERSION, finishedAt, JSON.stringify(rows)],
    )) as { id: string; position: number }[];
  });
  return stored.sort((a, b) => a.position - b.position).map(({ id }) => id);
}
