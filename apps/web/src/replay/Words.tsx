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

/**
 * The room that a sentence takes in its place, with nothing to see, read or find in the page. The
 * same rooms are kept whatever happens in a match, so they don't tell anything about it.
 */
export function Room({ sentence }: { sentence: Sentence }) {
  return (
    <p className={styles.room} aria-hidden="true">
      {sentence.map((part, index) =>
        typeof part === 'string' ? (
          <span key={index} data-room={part} />
        ) : (
          <bdi key={index} data-room={part.name} />
        ),
      )}
    </p>
  );
}
