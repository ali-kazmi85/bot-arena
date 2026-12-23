import { describe, expect, it } from 'vitest';
import { parseScript } from '../src/index.ts';
import {
  designScript,
  layOut,
  offsetOf,
  randomFrom,
  randomProgram,
  textAt,
  wordsOf,
} from './helpers.ts';

/** The words to color, as "kind:word". */
const wordsIn = (text: string) =>
  parseScript(text)
    .words.map((word) => `${word.kind}:${textAt(text, word)}`)
    .join(' ');

describe('the words to color', () => {
  it('are the ones the design colors', () => {
    const condition = (sensor: string, value: string) =>
      `sensor:${sensor} sensor:is sensor:${value}`;
    expect(wordsIn(designScript)).toBe(
      [
        'comment:# Hunter, second try',
        `logic:loop logic:if ${condition('scan', 'enemy')} action:shoot`,
        // “mvoe” isn't among them.
        `logic:else logic:if ${condition('scan', 'wall')} action:turn action:right`,
        `logic:else logic:if ${condition('radar', 'left')} action:turn action:left`,
        `logic:else logic:if ${condition('radar', 'right')} action:turn action:right`,
        `logic:else logic:if ${condition('radar', 'behind')} action:turn action:right`,
        'logic:else action:move action:turn action:left',
      ].join(' '),
    );
  });

  it.each([
    // Unfinished, as while it's typed.
    ['if scan', 'logic:if sensor:scan'],
    ['if scan is', 'logic:if sensor:scan sensor:is'],
    ['turn', 'action:turn'],
    ['loop 5 {', 'logic:loop logic:5'],
    // The same word has another meaning, or none, in another place.
    ['turn\nleft', 'action:turn action:left'],
    ['if radar is left {}', 'logic:if sensor:radar sensor:is sensor:left'],
    ['left', ''],
    ['loop 100 {}', 'logic:loop'],
    ['scan is enemy', ''],
    ['elif move', 'action:move'],
    ['} else {}', 'logic:else'],
    ['mvoe // move', 'comment:// move'],
    ['loop5 { move }', 'action:move'],
    [
      'move # turn left\r\n# 🤖\rshoot',
      'action:move comment:# turn left comment:# 🤖 action:shoot',
    ],
  ])('in %j', (text, words) => {
    expect(wordsIn(text)).toBe(words);
  });

  it('are every word of a valid script, once and in order', () => {
    const random = randomFrom(19);
    for (let i = 0; i < 300; i += 1) {
      const words = wordsOf(randomProgram(random, 4).body);
      const script = layOut(words, random);
      const { words: found, bytes } = parseScript(script);
      if (bytes > 10_240) continue;
      const colored = found.filter(({ kind }) => kind !== 'comment');
      expect(colored.map((word) => textAt(script, word))).toEqual(
        words.filter((word) => !/[{}]/.test(word)),
      );
      const starts = found.map(({ start }) => offsetOf(script, start));
      expect(starts).toEqual(starts.toSorted((a, b) => a - b));
    }
  });

  it('stop at the 10 KB limit', () => {
    const script = 'move\n'.repeat(3000);
    const { words } = parseScript(script);
    expect(words).toHaveLength(2048);
    expect(words.every((word) => textAt(script, word) === 'move')).toBe(true);
  });
});
