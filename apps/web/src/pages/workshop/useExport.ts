import { useState } from 'react';
import { scriptFile, type Script } from '../../scripts/content.ts';
import { downloadText } from '../../scripts/download.ts';
import { tooManyBytes, unfinishedFile } from './messages.ts';

/** Exports a script as a file. `warning` says what the player should know about the last file. */
export function useExport() {
  const [warning, setWarning] = useState<string | null>(null);
  const exportScript = ({ name, content }: Script) => {
    const file = scriptFile(content);
    downloadText(name, file.text);
    if (content.type === 'blocks' && content.draft) setWarning(unfinishedFile);
    else setWarning(file.tooManyBytes === null ? null : tooManyBytes(file.tooManyBytes));
  };
  return { warning, exportScript };
}
