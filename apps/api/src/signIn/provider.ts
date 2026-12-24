import * as openid from 'openid-client';
import { codeOf } from '../errorCode.ts';
import type { SignInSettings } from './settings.ts';

export const CALLBACK_PATH = '/api/auth/callback/google';

/** How long to wait for each answer from Google, in seconds. */
const TIMEOUT = 5;

/** What a sign-in needs again when the browser comes back. */
export interface Checks {
  state: string;
  nonce: string;
  verifier: string;
}

export interface Issuer {
  url: string;
  /** Only the fake one has any. */
  options?: openid.DiscoveryRequestOptions;
}

const GOOGLE: Issuer = { url: 'https://accounts.google.com' };

export interface Provider {
  /** The address at Google to send the browser to, and what to remember until it comes back. */
  start: () => Promise<{ url: string; checks: Checks }>;
  /**
   * Google's ID for the account that signed in, from the query that the browser came back with.
   * Throws a `SignInFailure` unless every check passes.
   */
  finish: (search: string, checks: Checks) => Promise<string>;
}

/** Has a code that is safe to log. */
export class SignInFailure extends Error {
  readonly code: string;
  constructor(error: unknown) {
    super('Signing in failed');
    // Such as `invalid_client`, which says more than that Google refused.
    const refusal = error instanceof openid.ResponseBodyError ? error.error : '';
    this.code = /^\w{1,60}$/.test(refusal) ? refusal : codeOf(error);
  }
}

/** OpenID Connect with Google: the authorization code flow, with PKCE, `state` and `nonce`. */
export function createProvider(settings: SignInSettings, issuer = GOOGLE): Provider {
  const callback = settings.siteUrl + CALLBACK_PATH;

  // Google's addresses and keys, fetched once when someone first signs in, and again if it failed.
  let discovered: Promise<openid.Configuration> | undefined;
  const discover = () =>
    (discovered ??= openid
      .discovery(new URL(issuer.url), settings.clientId, settings.clientSecret, undefined, {
        ...issuer.options,
        timeout: TIMEOUT,
        // Without this, the library trusts the connection and leaves the signature unchecked.
        execute: [openid.enableNonRepudiationChecks, ...(issuer.options?.execute ?? [])],
      })
      .catch((error: unknown) => {
        discovered = undefined;
        throw error;
      }));

  const failing = async <Value>(run: () => Promise<Value>) => {
    try {
      return await run();
    } catch (error) {
      throw new SignInFailure(error);
    }
  };

  return {
    start: () =>
      failing(async () => {
        const config = await discover();
        const checks = {
          state: openid.randomState(),
          nonce: openid.randomNonce(),
          verifier: openid.randomPKCECodeVerifier(),
        };
        const url = openid.buildAuthorizationUrl(config, {
          redirect_uri: callback,
          // No `email` and no `profile`, so Google never sends an address or a name.
          scope: 'openid',
          state: checks.state,
          nonce: checks.nonce,
          code_challenge: await openid.calculatePKCECodeChallenge(checks.verifier),
          code_challenge_method: 'S256',
          // Otherwise, whoever uses a shared computer next would be in the last account at once.
          prompt: 'select_account',
        });
        return { url: url.href, checks };
      }),
    finish: (search, checks) =>
      failing(async () => {
        const tokens = await openid.authorizationCodeGrant(
          await discover(),
          new URL(callback + search),
          {
            expectedState: checks.state,
            expectedNonce: checks.nonce,
            pkceCodeVerifier: checks.verifier,
            idTokenExpected: true,
          },
        );
        const claims = tokens.claims();
        if (!claims) throw new Error('No ID token');
        return claims.sub;
      }),
  };
}
