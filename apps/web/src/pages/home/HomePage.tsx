import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { hasScripts } from '../../scripts/presence.ts';
import { ButtonLink } from '../../ui/ButtonLink.tsx';
import { usePageTitle } from '../../ui/usePageTitle.ts';
import { workshopLink } from '../workshop/workshopLink.ts';
import { ArenaPicture } from './ArenaPicture.tsx';
import { BotPicker } from './BotPicker.tsx';
import styles from './HomePage.module.css';
import { readHomeState, type HomeState } from './homeState.ts';

const key = [
  { label: 'Your bot', color: 'var(--color-you)', shape: 'M8 1l7 14H1z' },
  { label: 'Opponent', color: 'var(--color-opponent)', shape: 'M1 1h14v14H1z' },
  {
    label: 'Energy, restores 1 health and breaks ties',
    color: 'var(--color-energy)',
    shape: 'M8 0l8 8-8 8-8-8z',
  },
];

export function HomePage() {
  usePageTitle();
  const location = useLocation();
  const { bot } = readHomeState(location.state);
  const navigate = useNavigate();
  const [isReturning] = useState(hasScripts);

  return (
    <div className={styles.page}>
      <div>
        <h1>
          Script a robot. <br />
          Watch it fight.
        </h1>
        <p className={styles.goal}>Build a robot that wins from any start.</p>
        {isReturning ? (
          <p className={styles.intro}>
            <Link to="/workshop">Open your scripts</Link> to go on with one you have, or start a new
            bot below.
          </p>
        ) : (
          <p className={styles.intro}>
            Pick a bot that already works, change one thing, and run a match. You don’t need an
            account or any code.
          </p>
        )}
        <BotPicker
          chosen={bot}
          onChoose={(chosen) => {
            void navigate(
              { search: location.search },
              { replace: true, state: { bot: chosen } satisfies HomeState },
            );
          }}
        />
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
