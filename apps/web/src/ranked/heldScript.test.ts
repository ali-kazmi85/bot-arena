import { builtInPrograms } from '@bot-arena/script';
import { afterEach, expect, it, vi } from 'vitest';
import type { Script } from '../scripts/content.ts';
import { makeDraft } from '../scripts/draft.ts';
import { heldScript } from './heldScript.ts';

afterEach(() => vi.unstubAllGlobals());

const KEY = 'bot-arena:submit';
const text: Script = { name: 'Mine 🤖', content: { type: 'text', text: '# é\r\nmove' } };
const blocks: Script = {
  name: 'Blocks',
  content: { type: 'blocks', program: builtInPrograms.hunter, draft: makeDraft([]) },
};

/** This tab's own storage. */
function openTab() {
  const data = new Map<string, string>();
  const state = { isBlocked: false, isFull: false };
  vi.stubGlobal('window', {
    get sessionStorage() {
      if (state.isBlocked) throw new DOMException('Blocked', 'SecurityError');
      return {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => {
          if (state.isFull) throw new DOMException('Full', 'QuotaExceededError');
          data.set(key, value);
        },
        removeItem: (key: string) => data.delete(key),
      };
    },
  });
  return { data, state };
}

it('gives back exactly the script, only for its own ID, until it’s dropped', () => {
  openTab();
  for (const script of [text, blocks]) {
    heldScript.keep('a', script);
    expect(heldScript.read('a')).toEqual(script);
    expect(heldScript.read('b')).toBeNull();
  }
  heldScript.drop();
  expect(heldScript.read('a')).toBeNull();
});

it('gives nothing rather than an older script when storage is full, and never throws', () => {
  const { state } = openTab();
  heldScript.keep('a', text);
  state.isFull = true;
  heldScript.keep('a', blocks);
  expect(heldScript.read('a')).toBeNull();
  state.isBlocked = true;
  heldScript.keep('a', text);
  expect(heldScript.read('a')).toBeNull();
  heldScript.drop();
});

it('takes whatever else is there for nothing', () => {
  const { data } = openTab();
  const strange = ['', '{', 'null', '7', '[]', '{}', '{"id":"a"}', '{"id":"a","record":7}'];
  for (const value of [...strange, '{"id":"a","record":"{\\"format\\":9}"}']) {
    data.set(KEY, value);
    expect(heldScript.read('a'), value).toBeNull();
  }
});
