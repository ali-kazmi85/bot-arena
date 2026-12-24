import type { Script } from '../scripts/content.ts';
import { readRecord, writeRecord } from '../scripts/record.ts';

const KEY = 'bot-arena:submit';

/**
 * The script on the submit screen, kept for this tab alone while it's away at Google or reloads.
 * So the player comes back to the script they left, even if another tab changed it meanwhile. If
 * the browser refuses to store it, the screen starts from the saved script again. Nothing throws.
 */
export const heldScript = {
  keep(id: string, script: Script): void {
    try {
      window.sessionStorage.setItem(KEY, JSON.stringify({ id, record: writeRecord(script) }));
    } catch {
      heldScript.drop();
    }
  },
  drop(): void {
    try {
      window.sessionStorage.removeItem(KEY);
    } catch {
      // Then there is nothing in it either.
    }
  },
  read(id: string): Script | null {
    try {
      const held = JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null') as {
        id?: unknown;
        record?: unknown;
      } | null;
      if (held?.id !== id || typeof held.record !== 'string') return null;
      const record = readRecord(held.record);
      return record.ok ? record.script : null;
    } catch {
      return null;
    }
  },
};
