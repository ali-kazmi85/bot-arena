import { useState } from 'react';
import { scriptFile, type Content, type Script } from '../../scripts/content.ts';
import { downloadText } from '../../scripts/download.ts';
import { useScripts } from '../../scripts/useScripts.ts';
import { tooManyBytes, unfinishedFile } from './messages.ts';

/**
 * Exports a script as a file. `warning` says what the player should know about the last file, until
 * its script changes.
 */
export function useExport() {
  const [last, setLast] = useState<{ content: Content; warning: string } | null>(null);
  const { scripts, removed } = useScripts();
  const exportScript = ({ name, content }: Script) => {
    const file = scriptFile(content);
    downloadText(name, file.text);
    if (content.type === 'blocks' && content.draft) setLast({ content, warning: unfinishedFile });
    else if (file.tooManyBytes === null) setLast(null);
    else setLast({ content, warning: tooManyBytes(file.tooManyBytes) });
  };
  const isCurrent = [...scripts, ...removed.values()].some(
    ({ content }) => content === last?.content,
  );
  return { warning: isCurrent ? (last?.warning ?? null) : null, exportScript };
}
