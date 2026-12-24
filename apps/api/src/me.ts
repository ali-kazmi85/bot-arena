import { endpoints, meSchema, setNameRequestSchema } from '@bot-arena/contracts';
import type { Me } from '@bot-arena/contracts';
import { and, eq } from 'drizzle-orm';
import type { Hono, MiddlewareHandler } from 'hono';
import type { Database } from './database/client.ts';
import { players, rankingRuns, versions } from './database/schema.ts';
import { limitBody, readBody, sendError } from './http.ts';
import type { SignedIn } from './signIn/index.ts';

type Db = Database['db'];

export function addMe(app: Hono, signedIn: MiddlewareHandler<SignedIn>, db: Db | undefined): void {
  const answer = async (playerId: string) => (db ? readMe(db, playerId) : undefined);

  app.get(endpoints.getMe.path, signedIn, async (c) => {
    const me = await answer(c.get('playerId'));
    return me ? c.json(me) : sendError(c, { error: 'signed-out' });
  });

  app.put(endpoints.setName.path, signedIn, limitBody, async (c) => {
    const body = await readBody(c, setNameRequestSchema);
    if ('refusal' in body) return body.refusal;
    const refusal = db && (await setName(db, c.get('playerId'), body.value.name));
    if (refusal) return sendError(c, { error: refusal });
    const me = await answer(c.get('playerId'));
    return me ? c.json(me) : sendError(c, { error: 'signed-out' });
  });
}

async function readMe(db: Db, playerId: string): Promise<Me | undefined> {
  const [row] = await db
    .select({
      id: players.id,
      name: players.name,
      version: { id: versions.id, number: versions.number, botName: versions.botName },
      status: rankingRuns.status,
    })
    .from(players)
    .leftJoin(versions, and(eq(versions.playerId, players.id), versions.active))
    .leftJoin(rankingRuns, eq(rankingRuns.versionId, versions.id))
    .where(eq(players.id, playerId));
  if (!row) return undefined;
  const { id, name, version, status } = row;
  // A version is stored together with its run, so this is for the type.
  const activeVersion = version && { ...version, status: status ?? 'ranking' };
  return meSchema.parse({ id, name, activeVersion });
}

const refusals: Partial<Record<string, 'name-taken' | 'name-reserved'>> = {
  players_name_unique: 'name-taken',
  players_name_reserved: 'name-reserved',
};

/** The database decides, so two players who choose one name at the same moment can't both have it. */
async function setName(db: Db, playerId: string, name: string) {
  try {
    await db.update(players).set({ name }).where(eq(players.id, playerId));
    return undefined;
  } catch (error) {
    const cause = error instanceof Error ? error.cause : undefined;
    const rule = cause instanceof Error && 'constraint' in cause ? cause.constraint : undefined;
    const refusal = typeof rule === 'string' ? refusals[rule] : undefined;
    if (!refusal) throw error;
    return refusal;
  }
}
