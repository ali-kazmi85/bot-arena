import { formatProgram, MAX_TEXT_BYTES } from '@bot-arena/script';
import { useState } from 'react';
import type { Content, Script } from '../../scripts/content.ts';
import { scriptStore } from '../../scripts/useScripts.ts';
import { tooBigToCopy, unfinishedCopy } from './messages.ts';

export type CopyResult = { id: string } | { refusal: string; content: Content };

/** Makes a text script of a block script, which stays as it is. */
export function useCopyToText({ name, content }: Script) {
  const [result, setResult] = useState<CopyResult | null>(null);
  const copy = () => {
    if (content.type !== 'blocks') return;
    const { text, bytes } = formatProgram(content.program);
    if (content.draft) setResult({ refusal: unfinishedCopy, content });
    else if (bytes > MAX_TEXT_BYTES) {
      setResult({ refusal: tooBigToCopy(bytes, MAX_TEXT_BYTES), content });
    } else setResult({ id: scriptStore.add({ name, content: { type: 'text', text } }) });
  };
  // A refusal is about the blocks as they were.
  const isOld = result && 'refusal' in result && result.content !== content;
  return { copy, result: isOld ? null : result };
}
