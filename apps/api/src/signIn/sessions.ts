import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, lte } from 'drizzle-orm';
import type { Database } from '../database/client.ts';
import { players, sessions } from '../database/schema.ts';
import { codeOf } from '../errorCode.ts';

type Db = Database['db'];

/**
 * How long a session lasts, in seconds: 30 days from signing in, however much it's used. Players
 * come back now and then, and signing in again is two clicks. A fixed end needs no write for every
 * request, and a cookie that was copied stops working by itself.
 */
export const SESSION_TIME = 30 * 24 * 60 * 60;

const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');

/** Signs in the player with this Google ID, who may be new, and returns the new session's token. */
export async function startSession(
  { db, transaction }: Pick<Database, 'db' | 'transaction'>,
  googleSubject: string,
  /** The session this browser had until now, which ends. */
  previous: string | undefined,
  now: Date,
): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await transaction(async (tx) => {
    // Two tabs of a new player can get here at the same moment.
    await tx.insert(players).values({ googleSubject }).onConflictDoNothing({
      target: players.googleSubject,
    });
    const [player] = await tx
      .select({ id: players.id })
      .from(players)
      .where(eq(players.googleSubject, googleSubject));
    if (!player) throw new Error('The player is not there');
    if (previous) await tx.delete(sessions).where(eq(sessions.tokenHash, hashOf(previous)));
    await tx.insert(sessions).values({
      tokenHash: hashOf(token),
      playerId: player.id,
      createdAt: now,
      expiresAt: new Date(now.getTime() + SESSION_TIME * 1000),
    });
  });
  await removeExpired(db, now);
  return token;
}

/** Keeps the table small without a scheduled job. Nobody can use these rows, so it may fail. */
async function removeExpired(db: Db, now: Date): Promise<void> {
  try {
    await db.delete(sessions).where(lte(sessions.expiresAt, now));
  } catch (error) {
    console.error(`Sign-in: could not remove old sessions (${codeOf(error)}).`);
  }
}

/** The ID of the player this token signs in, if its session hasn't ended. */
export async function findPlayerId(db: Db, token: string, now: Date): Promise<string | undefined> {
  const [session] = await db
    .select({ playerId: sessions.playerId })
    .from(sessions)
    .where(and(eq(sessions.tokenHash, hashOf(token)), gt(sessions.expiresAt, now)));
  return session?.playerId;
}

export async function endSession(db: Db, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, hashOf(token)));
}
