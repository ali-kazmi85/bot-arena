import { readBotLinkState, scriptLink } from '../pages/workshop/workshopLink.ts';

/** The screen to come back to after signing in. Google's page is another site, so this one closes. */
export function returnTo({
  pathname,
  search,
  state,
}: {
  pathname: string;
  search: string;
  /** The history entry's state, which is lost on the way. */
  state: unknown;
}): string {
  // A bot link opens a fresh copy of the bot unless its history entry says which script it opened.
  const script = pathname === '/workshop' ? readBotLinkState(state) : null;
  const address = script === null ? pathname + search : scriptLink(script);
  // What the server accepts (`returnPathSchema`), which every screen's address is. Checking it with
  // the schema itself would make each visitor download the contracts.
  const isAccepted =
    address.length <= 200 && /^\/(?:[\w-]+(?:\/[\w-]+)*\/?)?(?:\?[\w=&-]*)?$/.test(address);
  return isAccepted ? address : '/';
}

export const signInLink = (page: string) =>
  `/api/auth/sign-in/google?returnTo=${encodeURIComponent(page)}`;
