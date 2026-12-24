import { SUBMIT_IN_OTHER_TAB, SUBMIT_PATH } from '../pages/ranked/rankedLink.ts';
import { readBotLinkState, scriptLink } from '../pages/workshop/workshopLink.ts';

interface Place {
  pathname: string;
  search: string;
  /** The history entry's state, which is lost on the way. */
  state: unknown;
}

/** The screen to come back to after signing in. Google's page is another site, so this one closes. */
export function returnTo({ pathname, search, state }: Place): string {
  // A bot link opens a fresh copy of the bot unless its history entry says which script it opened.
  const script = pathname === '/workshop' ? readBotLinkState(state) : null;
  const address = script === null ? pathname + search : scriptLink(script);
  // What the server accepts (`returnPathSchema`), which every screen's address is. Checking it with
  // the schema itself would make each visitor download the contracts.
  const isAccepted =
    address.length <= 200 && /^\/(?:[\w-]+(?:\/[\w-]+)*\/?)?(?:\?[\w=&-]*)?$/.test(address);
  return isAccepted ? address : '/';
}

/**
 * Where a new tab ends up if this one stays open, because it has work that isn't saved. The new tab
 * could only submit an older version of the script, or none.
 */
export const returnToOtherTab = (place: Place) =>
  place.pathname === SUBMIT_PATH ? SUBMIT_IN_OTHER_TAB : returnTo(place);

export const signInLink = (page: string) =>
  `/api/auth/sign-in/google?returnTo=${encodeURIComponent(page)}`;
