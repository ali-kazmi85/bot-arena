type Env = Record<string, string | undefined>;

/** What signing in with Google needs. docs/production.md says where each value comes from. */
export interface SignInSettings {
  clientId: string;
  clientSecret: string;
  /** The address players use, such as `https://arena.example`. Google sends them back to it. */
  siteUrl: string;
}

/**
 * Reads the settings. `undefined` if there are none, and `invalid` if some are missing or wrong,
 * which it logs by name and without the value. Practice works in all these cases.
 *
 * Throws if the fake Google is turned on. `dev/server.ts` is the only thing that runs it, and no
 * server that others can reach may start with it, whatever else its environment says.
 */
export function signInFromEnv(env: Env): SignInSettings | 'invalid' | undefined {
  refuseFakeSignIn(env);
  const clientId = env['GOOGLE_CLIENT_ID'] ?? '';
  const clientSecret = env['GOOGLE_CLIENT_SECRET'] ?? '';
  const site = env['SITE_URL'] ?? '';
  if (!clientId && !clientSecret && !site) return undefined;

  const siteUrl = originOf(site);
  const problems = [
    ...problemWith('GOOGLE_CLIENT_ID', clientId, /^[\w-]+\.apps\.googleusercontent\.com$/),
    ...problemWith('GOOGLE_CLIENT_SECRET', clientSecret, /^[\x21-\x7e]{1,200}$/),
    ...problemWith('SITE_URL', site, siteUrl === undefined ? /^$/ : /./),
  ];
  for (const problem of problems) console.error(`Sign-in: ${problem} See docs/production.md.`);
  return problems.length > 0 || siteUrl === undefined
    ? 'invalid'
    : { clientId, clientSecret, siteUrl };
}

function problemWith(name: string, value: string, valid: RegExp): string[] {
  if (value === '') return [`${name} is not set.`];
  return valid.test(value) ? [] : [`${name} doesn't look right.`];
}

export const isThisMachine = (host: string) => ['localhost', '127.0.0.1'].includes(host);

/** Only the start of an address, and with encryption unless it's this machine. */
function originOf(value: string): string | undefined {
  const url = URL.parse(value);
  if (!url || ![url.origin, `${url.origin}/`].includes(value)) return undefined;
  const isLocal = url.protocol === 'http:' && isThisMachine(url.hostname);
  return url.protocol === 'https:' || isLocal ? url.origin : undefined;
}

export function refuseFakeSignIn(env: Env): void {
  // Any value, even "false": something set it, and it has no business here.
  if (!env['FAKE_SIGN_IN']) return;
  throw new Error(
    'FAKE_SIGN_IN is set, which lets anyone sign in as anyone. It is only for `pnpm dev` and tests on this machine, so this refuses to start. Remove the variable.',
  );
}
