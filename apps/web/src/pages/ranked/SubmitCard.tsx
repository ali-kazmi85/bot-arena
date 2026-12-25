import type { Me, Program } from '@bot-arena/contracts';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { displayNameProblem, nameRefusals } from '../../account/displayName.ts';
import { NameRules } from '../../account/NameRules.tsx';
import { SignInLink } from '../../account/SignInLink.tsx';
import { signInIsMissing } from '../../account/signInState.ts';
import { accountIsLimited } from '../../account/useAccountRetry.ts';
import { accountStore, useAccount } from '../../account/useAccount.ts';
import { ask } from '../../ranked/api.ts';
import { handover, ignoreHeldEnter } from '../../ranked/handover.ts';
import { unseen } from '../../ranked/useUnseen.ts';
import { submit } from '../../ranked/submission.ts';
import { Button } from '../../ui/Button.tsx';
import { ButtonLink } from '../../ui/ButtonLink.tsx';
import fields from '../../ui/Field.module.css';
import { scriptLink, type BotLinkState } from '../workshop/workshopLink.ts';
import { versionLink } from './rankedLink.ts';
import { submitMessage, type SubmitProblem } from './submitMessages.tsx';
import styles from './SubmitPage.module.css';

interface Props {
  /** The script's ID in this browser. */
  id: string;
  botName: string;
  /** What to submit, or `null` while there is something to fix. */
  program: Program | null;
  /** Makes sure that there is a script to edit, and returns its ID. */
  toEdit: () => string;
}

/** The card of the design: signing in, then a display name if there is none, then the button. */
export function SubmitCard({ id, botName, program, toEdit }: Props) {
  const account = useAccount();
  const card = useRef<HTMLDivElement>(null);
  const who = account.kind === 'signed-in' ? account.me.id : account.kind;
  /** The server asked to wait, and the account comes by itself after that. */
  const isLimited = account.kind === 'unavailable' && account.retryAfter !== undefined;
  /**
   * It's only about whoever was signed in when it came up. It doesn't come back with them, because
   * its buttons belong to a form that is gone by then.
   */
  const [said, setSaid] = useState<{ message: ReactNode; who: string } | null>(null);
  if (said && said.who !== who) setSaid(null);
  const message = said?.message ?? null;
  const setMessage = (next: ReactNode) => {
    const now = accountStore.getSnapshot();
    setSaid({ message: next, who: now.kind === 'signed-in' ? now.me.id : now.kind });
  };

  // The control that was used can be gone with the player's session, and the focus with it. So is
  // the one that asked again who is signed in.
  const [hasAsked, setHasAsked] = useState(false);
  useEffect(() => {
    if ((message !== null || hasAsked) && document.activeElement === document.body)
      card.current?.focus();
  }, [message, account, hasAsked]);

  const signInTrouble = {
    missing: signInIsMissing,
    unreachable:
      'The server can’t be reached, so you can’t sign in right now. Check your connection, then try again. Your script is still here.',
  };

  let body: ReactNode;
  if (!program) {
    body = (
      <>
        <h2>Not ready yet</h2>
        <p>A bot can only be submitted when it can run.</p>
        <Edit variant="main" id={id} toEdit={toEdit}>
          Go back and fix it
        </Edit>
      </>
    );
  } else if (account.kind === 'signed-in') {
    body = (
      <SubmitForm
        key={account.me.id}
        me={account.me}
        id={id}
        botName={botName}
        program={program}
        onMessage={setMessage}
      />
    );
  } else if (account.kind === 'signed-out') {
    body = (
      <>
        <h2>Sign in to submit</h2>
        <p>
          Your bot stays exactly as it is. You’ll come straight back here, and if you’re new, you’ll
          choose your display name for the leaderboard.
        </p>
        <div className={styles.signIn}>
          <SignInLink
            variant="main"
            onTrouble={(trouble) => {
              setMessage(trouble && signInTrouble[trouble]);
            }}
          >
            Sign in with Google to submit
          </SignInLink>
        </div>
      </>
    );
  } else {
    const isLoading = account.kind === 'loading';
    body = (
      <>
        <h2>
          {isLoading
            ? 'Loading your account…'
            : isLimited
              ? 'Your account comes in a moment'
              : 'Your account can’t be reached'}
        </h2>
        <p>
          {isLoading
            ? 'This takes a moment.'
            : isLimited
              ? `${accountIsLimited} Your script is still here.`
              : 'Check your connection, then try again. Your script is still here.'}
        </p>
        {/* What takes its place submits, so it isn't the button that gets the player there. */}
        <Button variant="main" aria-disabled>
          Submit to ranked play
        </Button>
      </>
    );
  }

  return (
    <div className={styles.card} ref={card} tabIndex={-1} onKeyDown={ignoreHeldEnter}>
      {body}
      <div className={styles.message} role="alert">
        {message}
      </div>
      {program && (
        <Edit variant="text" id={id} toEdit={toEdit}>
          Keep editing
        </Edit>
      )}
      {program &&
        !isLimited &&
        (account.kind === 'unavailable' || (hasAsked && account.kind === 'loading')) && (
          <Button
            variant="secondary"
            aria-disabled={account.kind === 'loading'}
            onClick={() => {
              setHasAsked(true);
              void accountStore.look();
            }}
          >
            Try again
          </Button>
        )}
    </div>
  );
}

interface EditProps extends Pick<Props, 'id' | 'toEdit'> {
  variant: 'main' | 'text';
  children: ReactNode;
}

function Edit({ variant, id, toEdit, children }: EditProps) {
  const navigate = useNavigate();
  return (
    <ButtonLink
      variant={variant}
      to={scriptLink(id)}
      onClick={(event) => {
        const other = toEdit();
        if (other === id) return;
        event.preventDefault();
        void navigate(scriptLink(other));
      }}
    >
      {children}
    </ButtonLink>
  );
}

interface FormProps extends Pick<Props, 'id' | 'botName'> {
  me: Me;
  program: Program;
  onMessage: (message: ReactNode) => void;
}

/** For a signed-in player. It submits only when they press the button, and one at a time. */
function SubmitForm({ me, id, botName, program, onMessage }: FormProps) {
  const fieldId = useId();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [nameProblem, setNameProblem] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  /** For a second click before the page has drawn the first one. */
  const busy = useRef(false);
  const isHere = useRef(true);
  useEffect(() => {
    isHere.current = true;
    return () => {
      isHere.current = false;
    };
  }, []);
  const submitButton = useRef<HTMLButtonElement>(null);
  /** What earlier tries say about the next one. */
  const [past, setPast] = useState<string | null>(null);
  const [isRetry, setIsRetry] = useState(false);

  const refuseName = (problem: string) => {
    setNameProblem(problem);
    input.current?.focus();
  };

  /** Returns why it didn't work, or `null`. */
  const send = async (
    isStill: () => boolean,
    confirmed: string | null,
  ): Promise<SubmitProblem | null> => {
    const request = { botName, script: program };
    const known = { past: confirmed ?? past, isRetry };
    const result = await submit(ask, { playerId: me.id, isStill, request, ...known });
    if (result.kind === 'submitted') {
      // The header and this screen know the player's active version from it.
      void accountStore.lookAgain();
      // Also for a player who has left this screen, so that no other one tells the results. It's
      // theirs: `submit` says so only to the player who pressed the button.
      unseen.start(result.id, 0);
      if (!isHere.current) return null;
      handover.submitted = result.id;
      const state: BotLinkState = { script: id };
      // Back leads here and not to Google. The button then says that this script was submitted.
      void navigate(versionLink(result.id), { state });
      return null;
    }
    if (result.kind === 'unknown') {
      setIsRetry(true);
      setPast(known.past);
    }
    return result;
  };

  /** Says it to whoever is there by then, so it says nothing of the player who may be gone. */
  const explain = async (problem: SubmitProblem) => {
    let { kind } = problem;
    if (kind === 'signed-out' || kind === 'other-player' || kind === 'unsure') {
      await accountStore.lookAgain();
      const now = accountStore.getSnapshot().kind;
      if (kind !== 'unsure' && now === 'signed-out') kind = 'signed-out';
      if (kind === 'signed-out' && now === 'signed-in') kind = 'other-player';
      onMessage(submitMessage({ kind }, new Date()));
    } else if (problem.kind === 'same') {
      // A button of its own. The one that was pressed only ever says this again, so neither a
      // second click nor a held key can go on without the player.
      onMessage(
        <>
          {submitMessage(problem, new Date())}
          <Button
            variant="secondary"
            onClick={() => {
              submitButton.current?.focus();
              start('', problem.id);
            }}
          >
            Submit it again
          </Button>
        </>,
      );
    } else {
      onMessage(submitMessage(problem, new Date()));
    }
  };

  /** `confirmed` is the version that the player was told is the same, and wants to go past. */
  const press = async (typed: string, confirmed: string | null) => {
    const isStill = accountStore.hold();
    onMessage(null);
    setNameProblem(null);
    if (me.name === null && confirmed === null) {
      const problem = displayNameProblem(typed);
      if (problem !== null) {
        refuseName(problem);
        return;
      }
      const saved = await accountStore.setName(typed, isStill);
      if (saved === 'signed-out' || saved === 'other-player') {
        await explain({ kind: saved });
        return;
      }
      if (saved !== 'saved') {
        refuseName(nameRefusals[saved](typed));
        return;
      }
    }
    const problem = await send(isStill, confirmed);
    if (problem) await explain(problem);
  };

  function start(typed: string, confirmed: string | null) {
    if (busy.current) return;
    busy.current = true;
    setIsBusy(true);
    void press(typed, confirmed).finally(() => {
      busy.current = false;
      setIsBusy(false);
    });
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        start(input.current?.value.trim() ?? '', null);
      }}
    >
      <h2>{me.name === null ? 'Choose your name and submit' : `Submit as ${me.name}`}</h2>
      <p>You’re signed in. Your bot is exactly as you left it.</p>
      {me.name === null && (
        <div className={fields.field}>
          <label htmlFor={fieldId}>Display name on the leaderboard</label>
          <input
            ref={input}
            id={fieldId}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-invalid={nameProblem !== null}
            aria-describedby={`${fieldId}-problem ${fieldId}-rules`}
          />
          <div className={fields.error} id={`${fieldId}-problem`} role="alert">
            {nameProblem}
          </div>
          <NameRules id={`${fieldId}-rules`} />
        </div>
      )}
      <Button
        ref={submitButton}
        variant="main"
        type="submit"
        aria-disabled={isBusy}
        onClick={(event) => {
          // This button can be where the editor's was, by the second click of a double click.
          if (event.detail > 1) event.preventDefault();
        }}
      >
        {isBusy
          ? 'Submitting…'
          : me.name === null
            ? 'Save name and submit'
            : 'Submit to ranked play'}
      </Button>
    </form>
  );
}
