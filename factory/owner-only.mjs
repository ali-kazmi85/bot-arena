// The one list of paths whose changes wait for the owner to merge: the factory itself, and the
// contracts. factory/merge.mjs enforces it, and the docs and the skill point here.

/** What factory/merge.mjs runs. It refuses to run unless these are the same as on `main`. */
export const MERGE_CODE = ['factory', 'scripts/gh-read.mjs'];

/** Files, and folders with everything in them. */
export const OWNER_ONLY = [
  ...MERGE_CODE,
  '.claude',
  '.github',
  'CLAUDE.md',
  'docs/factory.md',
  'packages/contracts',
  'scripts/run-lock.mjs',
  'scripts/process-lock.mjs',
];

/**
 * One spelling for all those that name the same file where case doesn't matter, as on macOS.
 * Upper case first, since only that turns letters such as `ſ` into plain ones.
 * @param {string} path
 */
const fold = (path) => path.normalize('NFD').toUpperCase().toLowerCase();

/**
 * Whether a change to `path` waits for the owner. A path above a listed one does too: it can only
 * be a file, a symlink or a submodule that takes the place of the folder.
 * @param {string} path
 */
export function isOwnerOnly(path) {
  const changed = `${fold(path)}/`;
  return OWNER_ONLY.some((entry) => {
    const listed = `${fold(entry)}/`;
    return changed.startsWith(listed) || listed.startsWith(changed);
  });
}
