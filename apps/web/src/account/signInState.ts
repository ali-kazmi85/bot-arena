/** How long to wait for the server, in milliseconds. */
const TIMEOUT = 5_000;

/**
 * Whether signing in can work now. `missing` is a site without ranked play, where trying again makes
 * no sense. `unreachable` is a server that is down, or has lost its database.
 */
export type SignInState = 'ready' | 'missing' | 'unreachable';

export async function askSignInState(signal?: AbortSignal): Promise<SignInState> {
  try {
    const timeout = AbortSignal.timeout(TIMEOUT);
    const response = await fetch('/api/health', {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const { database, signIn } = (await response.json()) as Record<string, unknown>;
    if (database === 'not-configured') return 'missing';
    if (signIn !== undefined && signIn !== 'configured') return 'missing';
    return response.ok ? 'ready' : 'unreachable';
  } catch {
    return 'unreachable';
  }
}

export const signInIsMissing =
  'Signing in isn’t available on this site right now. You can still build bots and run practice matches.';
