import { lazy, type ComponentProps } from 'react';
import { fetchPictures } from '../../blocks/media.ts';
import { LoadBoundary } from '../../ui/LoadBoundary.tsx';

export async function loadBlockEditor() {
  fetchPictures();
  // Blockly measures its labels once, so the blocks would have the wrong width in another font.
  const font = document.fonts.load('600 1em Barlow').catch(() => []);
  const [editor] = await Promise.all([import('./BlockEditor.tsx'), font]);
  return editor;
}
const BlockEditor = lazy(loadBlockEditor);

/** The block editor, downloaded when a block script is opened. */
export function LazyBlockEditor(props: ComponentProps<typeof BlockEditor>) {
  return (
    <LoadBoundary name="The block editor">
      <BlockEditor {...props} />
    </LoadBoundary>
  );
}
