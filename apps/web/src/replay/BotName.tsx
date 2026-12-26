import type { ComponentProps } from 'react';
import type { BotId } from '@bot-arena/contracts';
import styles from './BotName.module.css';
import { isTriangle, labelOf, type Cast } from './cast.ts';

interface Props extends Pick<ComponentProps<'div'>, 'ref' | 'style'> {
  cast: Cast;
  bot: BotId;
}

/** A bot's name in an arena. Whoever draws the arena puts it beside the bot. */
export function BotName({ cast, bot, ...place }: Props) {
  return (
    <div
      className={`${styles.name} ${isTriangle(cast, bot) ? styles.you : styles.opponent}`}
      {...place}
    >
      <bdi>{labelOf(cast, bot)}</bdi>
    </div>
  );
}
