import { useId, useRef, useState, type ReactNode } from 'react';
import { Dialog } from '../ui/Dialog.tsx';
import fields from '../ui/Field.module.css';
import { displayNameProblem, nameRefusals } from './displayName.ts';
import { NameRules } from './NameRules.tsx';
import { SignInLink } from './SignInLink.tsx';
import { accountStore } from './useAccount.ts';

interface Props {
  /** The name so far. */
  name: string | null;
  onClose: () => void;
}

export function NameDialog({ name, onClose }: Props) {
  const [problem, setProblem] = useState<ReactNode>(null);
  const [isSaving, setIsSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  /** The name is only for the player who opened this. */
  const [isStill] = useState(() => accountStore.hold());

  const save = async (typed: string): Promise<boolean> => {
    setIsSaving(true);
    setProblem(null);
    const result = await accountStore.setName(typed, isStill);
    setIsSaving(false);
    if (result === 'saved') return true;
    setProblem(
      result === 'signed-out' ? (
        <>
          You’re no longer signed in, so the name wasn’t saved. <SignInLink>Sign in</SignInLink>
        </>
      ) : result === 'other-player' ? (
        'Who is signed in to this browser has changed. Close this and check who it is.'
      ) : (
        nameRefusals[result](typed)
      ),
    );
    input.current?.focus();
    return false;
  };

  return (
    <Dialog
      title={name === null ? 'Choose a display name' : 'Change your display name'}
      action={isSaving ? 'Saving…' : 'Save name'}
      onClose={onClose}
      onAction={(form) => {
        // Enter again while it's being saved.
        if (isSaving) return false;
        const value = form.get('name');
        const typed = typeof value === 'string' ? value.trim() : '';
        const found = displayNameProblem(typed);
        if (found === null) return save(typed);
        setProblem(found);
        input.current?.focus();
        return false;
      }}
    >
      <div className={fields.field}>
        <label htmlFor={id}>Display name</label>
        <input
          ref={input}
          id={id}
          name="name"
          defaultValue={name ?? ''}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-invalid={problem !== null}
          aria-describedby={`${id}-problem ${id}-rules`}
        />
        <div className={fields.error} id={`${id}-problem`} role="alert">
          {problem}
        </div>
        <NameRules id={`${id}-rules`} />
      </div>
    </Dialog>
  );
}
