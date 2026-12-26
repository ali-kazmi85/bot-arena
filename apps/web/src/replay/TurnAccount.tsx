import type { EventLog } from '@bot-arena/contracts';
import { memo, useMemo } from 'react';
import { accountOf, plainText, type Sentence } from './account.ts';
import type { Cast } from './cast.ts';
import { isTold, possibleAccounts } from './suspense.ts';
import styles from './TurnAccount.module.css';
import type { Phase } from './viewer.ts';
import { Room, Words } from './Words.tsx';

interface Props {
  log: EventLog;
  turn: number;
  isPlaying: boolean;
  cast: Cast;
  /** Whether nothing may be told before it's shown, not even how many turns there are. */
  isHidden: boolean;
  /** Whether that was so when the replay was opened. */
  wasHidden: boolean;
  /** How far the turn has come. */
  phase: Pick<Phase, 'hasActed' | 'hasArrived'>;
  /** Read out while it plays. */
  note: string | null;
}

function Sentences({ account, cast }: { account: Sentence[]; cast: Cast }) {
  return account.map((sentence, index) => (
    <p key={index}>
      <Words {...{ sentence, cast }} />
    </p>
  ));
}

/**
 * Accounts one over the other and unseen. They keep the room that the longest one needs, so that
 * nothing below moves from turn to turn.
 */
const Rooms = ({ accounts }: { accounts: Sentence[][] }) => (
  <div className={styles.account}>
    {accounts.map((account, index) => (
      <div key={index}>
        {account.map((sentence, order) => (
          <Room key={order} sentence={sentence} />
        ))}
      </div>
    ))}
  </div>
);

/** The room for every turn of a match whose result is known. */
const KnownRooms = memo(function KnownRooms({ log, cast }: { log: EventLog; cast: Cast }) {
  const accounts = new Map<string, Sentence[]>();
  for (let turn = 0; turn <= log.turns.length; turn += 1) {
    const account = accountOf(log, turn, cast);
    accounts.set(account.map(plainText).join('\n'), account);
  }
  return <Rooms accounts={[...accounts.values()]} />;
});

/** The room for any turn of any match. It stays when the result is shown, so nothing moves then. */
const PossibleRooms = memo(function PossibleRooms({ cast }: { cast: Cast }) {
  return possibleAccounts(cast).map((accounts, index) => <Rooms key={index} accounts={accounts} />);
});

/** What happened in a turn, in plain words. */
export function TurnAccount(props: Props) {
  const { log, turn, isPlaying, cast, isHidden, wasHidden, phase, note } = props;
  const { hasActed, hasArrived } = phase;
  const account = useMemo(
    () =>
      accountOf(log, turn, cast, (event) => !isHidden || isTold(event, { hasActed, hasArrived })),
    [log, turn, cast, isHidden, hasActed, hasArrived],
  );
  const title = turn === 0 ? 'Start' : `Turn ${turn}`;
  const place = isHidden ? title : `${title} of ${log.turns.length}`;
  return (
    <section aria-label="What happened">
      <h2 className={styles.title}>{title}</h2>
      <div className={styles.account}>
        <div>{wasHidden ? <PossibleRooms cast={cast} /> : <KnownRooms {...{ log, cast }} />}</div>
        <div data-part="account">
          <Sentences {...{ account, cast }} />
        </div>
      </div>
      {/* Read out after a step, a jump or a pause, but not on every turn while it plays. */}
      <p className={styles.spoken} role="status" aria-atomic="true">
        {isPlaying ? note : `${place}. ${account.map(plainText).join(' ')}`}
      </p>
    </section>
  );
}
