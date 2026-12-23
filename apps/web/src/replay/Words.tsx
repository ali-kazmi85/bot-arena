import { isTriangle, type Cast } from './cast.ts';
import type { Sentence } from './account.ts';
import styles from './Words.module.css';

/** A sentence about the match. If it starts with a bot, that has the bot's color. */
export function Words({ sentence, cast }: { sentence: Sentence; cast: Cast }) {
  return sentence.map((part, index) => {
    if (typeof part === 'string') return part;
    const color = isTriangle(cast, part.bot) ? styles.you : styles.opponent;
    return (
      <bdi key={index} className={index === 0 ? color : undefined}>
        {part.name}
      </bdi>
    );
  });
}
