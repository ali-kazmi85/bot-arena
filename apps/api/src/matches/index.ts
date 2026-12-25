import {
  builtInTraceSchema,
  endpoints,
  matchSchema,
  ownBotTraceSchema,
} from '@bot-arena/contracts';
import type { BotId } from '@bot-arena/contracts';
import type { Context, Hono, MiddlewareHandler } from 'hono';
import type { Database } from '../database/client.ts';
import { check, queryOf, sendError } from '../http.ts';
import { sendRateLimited } from '../rateLimit.ts';
import type { SignedIn } from '../signIn/index.ts';
import { listMatches } from './list.ts';
import { readMatch, readOwnVersion } from './read.ts';
import type { StoredMatch } from './read.ts';
import { createReplays } from './replays.ts';

/** How long to wait when too many matches are being played again, in seconds. */
const RETRY_AFTER = 5;

/** What a trace's address leads to, once that is known to exist. */
type Asked = SignedIn & { Variables: { match: StoredMatch; bot: BotId } };

/**
 * Adds a player's matches, a match's log, and one bot's script and trace.
 *
 * A trace is refused for the first of these: an address that can't be right, no such match, nobody
 * signed in, and another player's bot. Nothing private is read before that.
 */
export function addMatches(
  app: Hono,
  signedIn: MiddlewareHandler<SignedIn>,
  db: Database['db'] | undefined,
): void {
  const replays = db && createReplays(db);
  const find = async (id: string) => db && readMatch(db, id);

  app.get(endpoints.listMatches.path, async (c) => {
    const query = check(c, 'query', endpoints.listMatches.query, queryOf(c));
    if ('refusal' in query) return query.refusal;
    const { player, before } = query.value;
    return c.json(db ? await listMatches(db, player, before) : { matches: [], more: false });
  });

  app.get(endpoints.getMatch.path, async (c) => {
    const params = readId(c);
    if ('refusal' in params) return params.refusal;
    const match = await find(params.value.id);
    if (!match || !replays) return sendError(c, { error: 'not-found' });
    const result = await replays.logOf(match);
    if ('error' in result) return refuse(c, result.error);
    const { id, playedAt, sides } = match;
    const players = { A: sides.A.player, B: sides.B.player };
    const about = aboutMatch.parse({ id, playedAt: playedAt?.toISOString(), players });
    return sendJson(c, about, { log: result.log });
  });

  app.get(
    endpoints.getTrace.path,
    async (c: Context<Asked>, next) => {
      const params = readId(c);
      if ('refusal' in params) return params.refusal;
      const query = check(c, 'query', endpoints.getTrace.query, queryOf(c));
      if ('refusal' in query) return query.refusal;
      const { bot } = query.value;
      const match = await find(params.value.id);
      if (!match) return sendError(c, { error: 'not-found' });
      const { player } = match.sides[bot];
      if (player.builtIn) {
        return sendRun(c, match, bot, aboutBuiltIn.parse({ builtIn: true, name: player.name }));
      }
      c.set('match', match);
      c.set('bot', bot);
      return next();
    },
    signedIn,
    async (c: Context<Asked>) => {
      const { match, bot, playerId } = c.var;
      const { player, versionId } = match.sides[bot];
      if (player.id !== playerId) return sendError(c, { error: 'not-your-bot' });
      const version = db && (await readOwnVersion(db, playerId, versionId));
      if (!version) return sendError(c, { error: 'not-your-bot' });
      const { id, number, botName } = version;
      const about = { builtIn: false, versionId: id, versionNumber: number, botName };
      return sendRun(c, match, bot, aboutOwn.parse(about));
    },
  );

  async function sendRun(c: Context, match: StoredMatch, bot: BotId, about: object) {
    if (!replays) return sendError(c, { error: 'not-found' });
    const result = await replays.runOf(match, bot);
    return 'error' in result ? refuse(c, result.error) : sendJson(c, about, result);
  }
}

// The engine makes the rest, and its hash was compared, so checking that again would only take time.
const aboutMatch = matchSchema.omit({ log: true });
const aboutBuiltIn = builtInTraceSchema.omit({ script: true, trace: true });
const aboutOwn = ownBotTraceSchema.omit({ script: true, trace: true });

const readId = (c: Context) =>
  check(c, 'params', endpoints.getMatch.params, { id: c.req.param('id') });

function refuse(c: Context, error: 'replay-mismatch' | 'rate-limited') {
  return error === 'rate-limited' ? sendRateLimited(c, RETRY_AFTER) : sendError(c, { error });
}

/** An object with more fields whose values are JSON already. */
function sendJson(c: Context, value: object, more: Record<string, string>) {
  const fields = Object.entries(more).map(([name, json]) => `,${JSON.stringify(name)}:${json}`);
  c.header('Content-Type', 'application/json');
  return c.body(`${JSON.stringify(value).slice(0, -1)}${fields.join('')}}`);
}
