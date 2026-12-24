import type { SignInError } from '@bot-arena/contracts';

const errors: readonly string[] = ['cancelled', 'failed'] satisfies SignInError[];
const isError = (value: string | null): value is SignInError =>
  value !== null && errors.includes(value);

/**
 * Why signing in didn't work, if the player just came back from trying. It also takes that out of
 * the address, so that a reload, a bookmark or a shared link doesn't say it again.
 */
export function takeSignInError(page: Pick<Window, 'location' | 'history'>): SignInError | null {
  const url = new URL(page.location.href);
  const value = url.searchParams.get('signInError');
  if (value === null) return null;
  const kept = url.search
    .slice(1)
    .split('&')
    .filter((part) => !/^signInError(=|$)/.test(part));
  url.search = kept.join('&');
  page.history.replaceState(page.history.state, '', url);
  return isError(value) ? value : null;
}
