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
 * What `Blockly.inject` needs for these blocks. Without `media`, Blockly loads files from its own
 * site. Turning blocks off and writing comments on them are left out, as a script can't hold either.
 */
export const blocklyOptions = (): Blockly.BlocklyOptions => ({
  theme: blockTheme(),
  renderer: 'zelos',
  media: '/blockly/',
  sounds: false,
  disable: false,
  comments: false,
});
