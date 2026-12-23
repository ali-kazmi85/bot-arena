import { fileName } from './names.ts';

/** Long enough for any browser to have started reading the file. */
const KEEP_FOR_MS = 60_000;

/** Saves text as a file on the player's device, without sending it anywhere. */
export function downloadText(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName(name);
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, KEEP_FOR_MS);
}
