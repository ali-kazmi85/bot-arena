import { botIdSchema, MAX_HEALTH } from '@bot-arena/contracts';
import { useMemo, useSyncExternalStore } from 'react';
import { isTriangle } from './cast.ts';
import styles from './Health.module.css';
import { turnView } from './turnView.ts';
import { useReducedMotion } from './useReducedMotion.ts';
import { healthAt, phaseOf, type ViewerProps } from './viewer.ts';

/** Who is fighting and the health they have left, with the viewer's own bot first. */
export function Health({ replay, playback, cast }: Omit<ViewerProps, 'showSensors'>) {
  const turn = useSyncExternalStore(playback.subscribe, () => playback.turn);
  const isStill = useReducedMotion();
  const phase = () => phaseOf(isStill ? 1 : playback.progress);
  const hasActed = useSyncExternalStore(playback.subscribe, () => phase().hasActed);
  const hasArrived = useSyncExternalStore(playback.subscribe, () => phase().hasArrived);
  const view = useMemo(() => turnView(replay, turn), [replay, turn]);
  const bots = cast.you === 'B' ? botIdSchema.options.toReversed() : botIdSchema.options;

  return (
    <ul className={styles.bots} aria-label="Health">
      {bots.map((bot) => {
        const health = healthAt(view, bot, { hasActed, hasArrived });
        const triangle = isTriangle(cast, bot);
        const about = bot === cast.you ? 'you' : cast.builtIn?.[bot] && 'built-in';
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
