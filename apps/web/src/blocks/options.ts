import * as Blockly from 'blockly/core';

/** The design tokens the blocks use, by the job each has. */
export const TOKENS = {
  action: '--color-action',
  sensor: '--color-sensor',
  loop: '--color-logic',
  if: '--color-logic-deep',
  edge: '--color-background',
  font: '--font-body',
} as const;

/** Blockly works out shades of its own from a block's color, so it can't be given a variable. */
function blockTheme(): Blockly.Theme {
  const styles = getComputedStyle(document.documentElement);
  const token = (name: keyof typeof TOKENS) => styles.getPropertyValue(TOKENS[name]).trim();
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
    fontStyle: { family: token('font'), weight: '600', size: 12 },
  });
}

/**
 * Puts a workspace for these blocks in an element of the page. Add a `toolbox` for the palette, and
 * anything else that `Blockly.inject` takes. Call the workspace's `dispose` when it's done with.
 */
export function injectBlocks(
  container: Element,
  options: Blockly.BlocklyOptions = {},
): Blockly.WorkspaceSvg {
  const workspace = Blockly.inject(container, {
    theme: blockTheme(),
    renderer: 'zelos',
    // Without this, Blockly loads files from its own site.
    media: '/blockly/',
    sounds: false,
    move: { scrollbars: true },
    collapse: true,
    // A script can't hold a block that is turned off, or a comment on one.
    disable: false,
    comments: false,
    ...options,
  });
  // `sounds` is only about files. Blockly also beeps, in the workspace and in the palette's own.
  for (const each of [workspace, workspace.getFlyout()?.getWorkspace()]) {
    each?.getAudioManager().setMuted(true);
  }
  return workspace;
}
