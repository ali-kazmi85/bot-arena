import { botIdSchema, MAX_HEALTH } from '@bot-arena/contracts';
import { aboutGameBot, isTriangle, type Cast } from './cast.ts';
import styles from './Health.module.css';
import type { useTurn } from './useTurn.ts';
import { healthAt } from './viewer.ts';

interface Props {
  cast: Cast;
  /** The turn on the screen, and how far it has come. */
  now: ReturnType<typeof useTurn>;
}

/** Who is fighting and the health they have left, with the viewer's own bot first. */
export function Health({ cast, now: { view, ...phase } }: Props) {
  const bots = cast.you === 'B' ? botIdSchema.options.toReversed() : botIdSchema.options;

  return (
    <ul className={styles.bots} aria-label="Health">
      {bots.map((bot) => {
        const health = healthAt(view, bot, phase);
        const triangle = isTriangle(cast, bot);
        const about = bot === cast.you ? 'you' : aboutGameBot(cast, bot);
        return (
          <li
            key={bot}
            className={triangle ? styles.you : styles.opponent}
            data-part={`health-${bot}`}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={triangle ? 'M12 1l11 21H1z' : 'M1 1h22v22H1z'} />
            </svg>
            <p>
              <bdi>{cast.names[bot]}</bdi>
              {about && <span> {about}</span>}
            </p>
            <span className={styles.pips} aria-hidden="true">
              {Array.from({ length: MAX_HEALTH }, (_, index) => (
                <span key={index} className={index < health ? styles.full : undefined} />
              ))}
            </span>
            <span className={styles.count}>
              {health}/{MAX_HEALTH}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
