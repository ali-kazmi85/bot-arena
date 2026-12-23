import { lazy } from 'react';
import { LoadBoundary } from '../../ui/LoadBoundary.tsx';
import type { EditorProps } from './editor.ts';

export async function loadTextEditor() {
  // CodeMirror measures its letters when it opens, so they would be off in another font.
  const font = document.fonts.load('400 1em "JetBrains Mono"').catch(() => []);
  const [editor] = await Promise.all([import('./TextEditor.tsx'), font]);
  return editor;
}
const TextEditor = lazy(loadTextEditor);

/** The text editor, downloaded when a text script is opened. */
export function LazyTextEditor(props: EditorProps<string>) {
  return (
    <LoadBoundary name="The text editor">
      <TextEditor {...props} />
    </LoadBoundary>
  );
}
