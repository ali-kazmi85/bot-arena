/**
 * Whether this tab has work that isn't in the browser's storage, so that leaving the page would
 * lose it. The header asks, and mustn't download the scripts for that: whoever has some says so.
 */
export const unsavedWork = { exists: () => false };
