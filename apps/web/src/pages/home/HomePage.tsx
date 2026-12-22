import { useState } from 'react';
import type { BuiltInBotId } from '../../bots/builtInBots.ts';
import { ButtonLink } from '../../ui/ButtonLink.tsx';
import { usePageTitle } from '../../ui/usePageTitle.ts';
import { workshopLink } from '../workshop/workshopLink.ts';
import { ArenaPicture } from './ArenaPicture.tsx';
import { BotPicker } from './BotPicker.tsx';
import styles from './HomePage.module.css';

const key = [
  { label: 'Your bot', color: 'var(--color-you)', shape: 'M8 1l7 14H1z' },
  { label: 'Opponent', color: 'var(--color-opponent)', shape: 'M1 1h14v14H1z' },
  { label: 'Energy, restores 1 health', color: 'var(--color-energy)', shape: 'M8 0l8 8-8 8-8-8z' },
];

export function HomePage() {
  usePageTitle();
  const [bot, setBot] = useState<BuiltInBotId>('hunter');

  return (
    <div className={styles.page}>
      <div>
        <h1>
          Script a robot. <br />
          Watch it fight.
        </h1>
        <p className={styles.intro}>
          Pick a bot that already works, change one thing, and run a match. You don’t need an
          account or any code.
        </p>
        <BotPicker chosen={bot} onChoose={setBot} />
        <div className={styles.actions}>
          <ButtonLink variant="main" to={workshopLink(bot, 'blocks')}>
            Build with blocks
          </ButtonLink>
          <ButtonLink variant="text" to={workshopLink(bot, 'text')}>
            Write it as text
          </ButtonLink>
        </div>
      </div>
      <div className={styles.picture}>
        <ArenaPicture />
        <ul className={styles.key}>
          {key.map(({ label, color, shape }) => (
            <li key={label}>
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                <path d={shape} fill={color} />
              </svg>
              {label}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
