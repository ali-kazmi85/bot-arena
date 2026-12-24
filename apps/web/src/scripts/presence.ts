/** Each script has a storage key of its own, so that a damaged one can't take others with it. */
export const KEY_PREFIX = 'bot-arena:script:';

/** Whether this tab has scripts, also those it couldn't store. Whoever loads the scripts says so. */
export const openScripts = { exist: () => false };

/** Whether the player has scripts in this browser. The home page asks, and doesn't download them. */
export function hasScripts(): boolean {
  try {
    if (Object.keys(window.localStorage).some((key) => key.startsWith(KEY_PREFIX))) return true;
  } catch {
    // The browser blocks its storage.
  }
  return openScripts.exist();
}
