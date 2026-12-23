import * as Blockly from 'blockly/core';
import { MEDIA } from './media.ts';
import { palette, PaletteFlyout } from './palette.ts';
import { RENDERER } from './renderer.ts';
import './blocks.css';

/** The design tokens the blocks use, by the job each has. */
export const TOKENS = {
  action: '--color-action',
  sensor: '--color-sensor',
  loop: '--color-logic',
  if: '--color-logic-deep',
  edge: '--color-background',
  dots: '--color-line',
  font: '--font-body',
} as const;

/** Blockly works out shades of its own from a block's color, so it can't be given a variable. */
function token(name: keyof typeof TOKENS): string {
  return getComputedStyle(document.documentElement).getPropertyValue(TOKENS[name]).trim();
}

function blockTheme(): Blockly.Theme {
  const style = (name: keyof typeof TOKENS) => ({
    colourPrimary: token(name),
    colourSecondary: token(name),
    colourTertiary: token('edge'),
  });
  return Blockly.Theme.defineTheme('bot-arena', {
    name: 'bot-arena',
    blockStyles: {
      action: style('action'),
      sensor: style('sensor'),
      loop: style('loop'),
      if: style('if'),
    },
    // 17 px, as `blocks.css` has it.
    fontStyle: { family: token('font'), weight: '600', size: 12.75 },
  });
}

/** What a caller can't change: the look, and settings that keep a script valid and private. */
type Fixed = 'theme' | 'renderer' | 'media' | 'sounds' | 'disable' | 'comments' | 'plugins';

/**
 * Puts a workspace for these blocks in an element of the page, with the palette beside it. It takes
 * the other options of `Blockly.inject`. Call the workspace's `dispose` when it's done with.
 */
export function injectBlocks(
  container: Element,
  { move, ...options }: Omit<Blockly.BlocklyOptions, Fixed> = {},
): Blockly.WorkspaceSvg {
  const workspace = Blockly.inject(container, {
    toolbox: palette,
    collapse: true,
    trashcan: false,
    grid: { spacing: 26, length: 2, colour: token('dots') },
    ...options,
    move: { scrollbars: true, ...move },
    theme: blockTheme(),
    renderer: RENDERER,
    plugins: { flyoutsVerticalToolbox: PaletteFlyout },
    // Without this, Blockly loads files from its own site.
    media: MEDIA,
    sounds: false,
    // A script can't hold a block that is turned off, or a comment on one.
    disable: false,
    comments: false,
  });
  // `sounds` is only about files. Blockly also beeps, in the workspace and in the palette's own.
  for (const each of [workspace, workspace.getFlyout()?.getWorkspace()]) {
    each?.getAudioManager().setMuted(true);
  }
  return workspace;
}
