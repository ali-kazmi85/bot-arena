import { useState } from 'react';
import { scriptFile, type Script } from '../../scripts/content.ts';
import { downloadText } from '../../scripts/download.ts';
import { tooManyBytes } from './messages.ts';

/** Exports a script as a file. `warning` says if the last file is too big to be a text script. */
export function useExport() {
  const [warning, setWarning] = useState<string | null>(null);
  const exportScript = ({ name, content }: Script) => {
    const file = scriptFile(content);
    downloadText(name, file.text);
    setWarning(file.tooManyBytes === null ? null : tooManyBytes(file.tooManyBytes));
  };
  return { warning, exportScript };
}
