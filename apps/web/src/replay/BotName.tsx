import type { ComponentProps } from 'react';
import { MAX_HEALTH, type BotId } from '@bot-arena/contracts';
import styles from './BotName.module.css';
import { isTriangle, labelOf, type Cast } from './cast.ts';

interface Props extends Pick<ComponentProps<'div'>, 'ref' | 'style'> {
  cast: Cast;
  bot: BotId;
  /** Shown beside the name, for an arena that has it nowhere else. */
  health?: number;
}

/** A bot's name in an arena. Whoever draws the arena puts it beside the bot. */
export function BotName({ cast, bot, health, ...place }: Props) {
  return (
    <div
      className={`${styles.name} ${isTriangle(cast, bot) ? styles.you : styles.opponent}`}
      {...place}
    >
      <bdi>{labelOf(cast, bot)}</bdi>
      {health !== undefined && (
        <span className={styles.health} data-part={`bars-${bot}`}>
          {Array.from({ length: MAX_HEALTH }, (_, index) => (
            <i key={index} className={index < health ? styles.full : undefined} />
          ))}
        </span>
      )}
    </div>
  );
}
