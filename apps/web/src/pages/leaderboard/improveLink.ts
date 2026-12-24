import type { Account } from '../../account/store.ts';
import type { SavedScript } from '../../scripts/store.ts';
import { versionLink } from '../ranked/rankedLink.ts';
import { scriptLink } from '../workshop/workshopLink.ts';

/**
 * Where “Improve your bot” leads. The player's bot is the ranked one, if the script by its name is in
 * this browser, or else their only script. If it could be one of several, they choose. In a browser
 * without scripts, a ranked bot's results can bring its script back.
 */
export function improveLink(
  account: Account,
  scripts: readonly Pick<SavedScript, 'id' | 'name'>[],
): { to: string; label: string } {
  const active = account.kind === 'signed-in' ? account.me.activeVersion : null;
  const named = scripts.filter(({ name }) => name === active?.botName);
  const [only, ...others] = named.length > 0 ? named : scripts;
  const label = 'Improve your bot';
  if (only) return { to: others.length > 0 ? '/workshop' : scriptLink(only.id), label };
  if (active) return { to: versionLink(active.id), label };
  return { to: '/', label: 'Choose a bot' };
}
