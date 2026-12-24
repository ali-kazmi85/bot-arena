// A stand-in for Google on this machine, for tests and `pnpm dev`. It speaks the same OpenID
// Connect, lets anyone sign in as anyone, and can answer in ways that Google never should.
// Nothing in `src` may import it, so it can't be in anything that is deployed.
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { html } from 'hono/html';
import { allowInsecureRequests } from 'openid-client';
import type { Issuer } from '../src/signIn/provider.ts';
import type { SignInSettings } from '../src/signIn/settings.ts';

export const answers = {
  normal: 'Sign in',
  cancelled: 'The player cancels',
  'server-error': 'Google says that it has a problem',
  'wrong-state': 'Another sign-in’s state',
  'wrong-response-issuer': 'An answer from another provider',
  'refused-code': 'The code is refused',
  'server-down': 'The code gets no answer that makes sense',
  forged: 'A token signed with another key',
  unsigned: 'A token without a signature',
  'changed-token': 'A token changed after it was signed',
  'wrong-issuer': 'A token from another provider',
  'wrong-audience': 'A token for another site',
  'wrong-nonce': 'A token from another sign-in',
  'no-nonce': 'A token without a nonce',
  'expired-token': 'A token that has expired',
  'no-token': 'No token',
  'no-subject': 'A token that doesn’t say who it is',
} as const;
export type Answer = keyof typeof answers;

interface Grant {
  subject: string;
  answer: Answer;
  redirectUri: string;
  nonce: string | undefined;
  challenge: string;
}

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
/** One for the real answers and one for forged ones. Making them takes a while, so only once. */
let pairs: ReturnType<typeof makePairs> | undefined;
const makePairs = () => {
  const make = () => generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { keys: make(), otherKeys: make() };
};
const parameters = [
  'client_id',
  'redirect_uri',
  'response_type',
  'scope',
  'state',
  'nonce',
  'code_challenge',
  'code_challenge_method',
  'prompt',
] as const;

/** `url` is where the app below is mounted. `sites` are the addresses it may send players back to. */
export function createFakeGoogle(url: string, sites: string[]) {
  const client = { clientId: 'fake-client', clientSecret: 'fake-secret' };
  const redirectUris = sites.map((site) => `${site}/api/auth/callback/google`);
  const { keys, otherKeys } = (pairs ??= makePairs());
  const grants = new Map<string, Grant>();

  function tokenFor({ subject, answer, nonce }: Grant): string | undefined {
    if (answer === 'no-token') return undefined;
    const now = Math.floor(Date.now() / 1000);
    const expiresIn = answer === 'expired-token' ? -3600 : 3600;
    const claims = {
      iss: answer === 'wrong-issuer' ? 'https://evil.example' : url,
      aud: answer === 'wrong-audience' ? 'another-client' : client.clientId,
      sub: answer === 'no-subject' ? undefined : subject,
      // Nobody asked for these. They're here so that tests can check that nobody keeps them.
      email: `${subject}@mail.example`,
      name: `Real Name ${subject}`,
      nonce: answer === 'no-nonce' ? undefined : answer === 'wrong-nonce' ? randomUUID() : nonce,
      iat: now + Math.min(0, 2 * expiresIn),
      exp: now + expiresIn,
    };
    const header = { alg: answer === 'unsigned' ? 'none' : 'RS256', kid: 'fake', typ: 'JWT' };
    const signed = `${encode(header)}.${encode(claims)}`;
    if (answer === 'unsigned') return `${signed}.`;
    const key: KeyObject = (answer === 'forged' ? otherKeys : keys).privateKey;
    const signature = sign('sha256', Buffer.from(signed), key).toString('base64url');
    if (answer !== 'changed-token') return `${signed}.${signature}`;
    return `${encode(header)}.${encode({ ...claims, sub: `not-${subject}` })}.${signature}`;
  }

  /** The address to send the browser back to, as Google would after the player's choice. */
  function answerTo(request: URLSearchParams, subject: string, answer: Answer): string {
    const redirectUri = request.get('redirect_uri') ?? '';
    const back = new URL(redirectUri);
    back.searchParams.set('iss', answer === 'wrong-response-issuer' ? 'https://evil.example' : url);
    back.searchParams.set(
      'state',
      answer === 'wrong-state' ? randomUUID() : (request.get('state') ?? ''),
    );
    if (answer === 'cancelled' || answer === 'server-error') {
      back.searchParams.set('error', answer === 'cancelled' ? 'access_denied' : 'server_error');
      return back.href;
    }
    const code = randomUUID();
    grants.set(code, {
      subject,
      answer,
      redirectUri,
      nonce: request.get('nonce') ?? undefined,
      challenge: request.get('code_challenge') ?? '',
    });
    back.searchParams.set('code', code);
    // Google adds fields of its own.
    back.searchParams.set('scope', 'openid');
    back.searchParams.set('authuser', '0');
    return back.href;
  }

  /** What is wrong with the request that the browser came with, as Google would check it. */
  function problemWith(request: URLSearchParams): string | undefined {
    const expected = {
      client_id: [client.clientId],
      redirect_uri: redirectUris,
      response_type: ['code'],
      scope: ['openid'],
      code_challenge_method: ['S256'],
    };
    return Object.entries(expected).find(
      ([name, values]) => !values.includes(request.get(name) ?? ''),
    )?.[0];
  }

  const refuse = (c: Context, error: string) => c.json({ error }, 400);

  const app = new Hono();
  app.get('/.well-known/openid-configuration', (c) =>
    c.json({
      issuer: url,
      authorization_endpoint: `${url}/authorize`,
      token_endpoint: `${url}/token`,
      jwks_uri: `${url}/certs`,
      response_types_supported: ['code'],
      subject_types_supported: ['public'],
      id_token_signing_alg_values_supported: ['RS256'],
      token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
      code_challenge_methods_supported: ['plain', 'S256'],
      authorization_response_iss_parameter_supported: true,
    }),
  );
  app.get('/certs', (c) =>
    c.json({
      keys: [
        { ...keys.publicKey.export({ format: 'jwk' }), kid: 'fake', alg: 'RS256', use: 'sig' },
      ],
    }),
  );
  app.get('/authorize', (c) => {
    const request = new URL(c.req.url).searchParams;
    const problem = problemWith(request);
    if (problem) return c.text(`Fake Google: ${problem} is wrong.`, 400);
    return c.html(
      html`<!doctype html>
        <html lang="en">
          <meta name="viewport" content="width=device-width" />
          <title>Fake Google</title>
          <h1>Fake Google</h1>
          <p>For tests and for trying the game on this machine. It accepts any account.</p>
          <form action="${url}/answer">
            ${parameters.map(
              (name) =>
                html`<input type="hidden" name="${name}" value="${request.get(name) ?? ''}" />`,
            )}
            <p>
              <label>Account <input name="account" value="1" required maxlength="255" /></label>
            </p>
            <p>
              <label
                >Answer
                <select name="answer">
                  ${Object.entries(answers).map(
                    ([answer, label]) => html`<option value="${answer}">${label}</option>`,
                  )}
                </select>
              </label>
            </p>
            <button>Continue</button>
          </form>
        </html>`,
    );
  });
  app.get('/answer', (c) => {
    const request = new URL(c.req.url).searchParams;
    const answer = request.get('answer') ?? '';
    const isKnown = (value: string): value is Answer => Object.hasOwn(answers, value);
    if (problemWith(request) || !isKnown(answer)) return c.text('Fake Google: wrong.', 400);
    return c.redirect(answerTo(request, request.get('account') ?? '', answer));
  });
  app.post('/token', async (c) => {
    const body = new URLSearchParams(await c.req.text());
    const isClient =
      body.get('client_id') === client.clientId &&
      body.get('client_secret') === client.clientSecret;
    if (!isClient) return c.json({ error: 'invalid_client' }, 401);
    const code = body.get('code') ?? '';
    const grant = grants.get(code);
    // A code works once.
    grants.delete(code);
    const challenge = createHash('sha256').update(body.get('code_verifier') ?? '');
    const isRight =
      body.get('grant_type') === 'authorization_code' &&
      grant?.redirectUri === body.get('redirect_uri') &&
      grant.challenge === challenge.digest('base64url');
    if (!isRight || grant.answer === 'refused-code') return refuse(c, 'invalid_grant');
    if (grant.answer === 'server-down') return c.text('Bad gateway', 502);
    return c.json({
      access_token: randomUUID(),
      token_type: 'Bearer',
      expires_in: 3600,
      scope: 'openid',
      id_token: tokenFor(grant),
    });
  });

  // The library marks it so that nobody uses it by mistake. This one has no HTTPS.
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  const issuer: Issuer = { url, options: { execute: [allowInsecureRequests] } };
  const settingsFor = (siteUrl: string): SignInSettings & { issuer: Issuer } => ({
    ...client,
    siteUrl,
    issuer,
  });
  return { app, answerTo, settingsFor };
}
