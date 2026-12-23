import type { EventLog } from '@bot-arena/contracts';
import { memo, useMemo } from 'react';
import { accountOf, plainText, type Sentence } from './account.ts';
import type { Cast } from './cast.ts';
import styles from './TurnAccount.module.css';
import { Words } from './Words.tsx';

interface Props {
  log: EventLog;
  turn: number;
  isPlaying: boolean;
  cast: Cast;
}

function Sentences({ account, cast }: { account: Sentence[]; cast: Cast }) {
  return account.map((sentence, index) => (
    <p key={index}>
      <Words {...{ sentence, cast }} />
    </p>
  ));
}

/**
 * Every different account in the match, one over the other and unseen. They keep the room that the
 * longest one needs, so that nothing below moves from turn to turn.
 */
const Room = memo(function Room({ log, cast }: { log: EventLog; cast: Cast }) {
  const accounts = new Map<string, Sentence[]>();
  for (let turn = 0; turn <= log.turns.length; turn += 1) {
    const account = accountOf(log, turn, cast);
    accounts.set(account.map(plainText).join('\n'), account);
  }
  return [...accounts].map(([text, account]) => (
    <div key={text} className={styles.room} aria-hidden="true">
      <Sentences {...{ account, cast }} />
    </div>
  ));
});

/** What happened in a turn, in plain words. */
export function TurnAccount({ log, turn, isPlaying, cast }: Props) {
  const account = useMemo(() => accountOf(log, turn, cast), [log, turn, cast]);
  const title = turn === 0 ? 'Start' : `Turn ${turn}`;
  return (
    <section aria-label="What happened">
      <h2 className={styles.title}>{title}</h2>
      <div className={styles.account}>
        <Room {...{ log, cast }} />
        <div data-part="account">
          <Sentences {...{ account, cast }} />
        </div>
      </div>
      {/* Read out after a step, a jump or a pause, but not on every turn while it plays. */}
      <p className={styles.spoken} role="status" aria-atomic="true">
        {!isPlaying && `${title} of ${log.turns.length}. ${account.map(plainText).join(' ')}`}
      </p>
    </section>
  );
}
