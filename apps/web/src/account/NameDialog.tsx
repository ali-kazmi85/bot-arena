import { useId, useRef, useState, type ReactNode } from 'react';
import { Dialog } from '../ui/Dialog.tsx';
import fields from '../ui/Field.module.css';
import { displayNameProblem } from './displayName.ts';
import { SignInLink } from './SignInLink.tsx';
import type { NameResult } from './store.ts';
import { accountStore } from './useAccount.ts';

function messageFor(result: Exclude<NameResult, 'saved'>, name: string): ReactNode {
  switch (result) {
    case 'name-taken':
      return `“${name}” is already taken. Try another name.`;
    case 'name-reserved':
      return `“${name}” belongs to a built-in bot. Try another name.`;
    case 'invalid-request':
      return 'This name can’t be used. Try another one.';
    case 'signed-out':
      return (
        <>
          You’re no longer signed in, so the name wasn’t saved. <SignInLink>Sign in</SignInLink>
        </>
      );
    case 'failed':
      return 'The name couldn’t be saved. Check your connection and try again.';
  }
}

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

  const save = async (typed: string): Promise<boolean> => {
    setIsSaving(true);
    setProblem(null);
    const result = await accountStore.setName(typed);
    setIsSaving(false);
    if (result === 'saved') return true;
    setProblem(messageFor(result, typed));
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
        <p id={`${id}-rules`}>
          Other players see it on the leaderboard and in your ranked matches. 3 to 20 letters (A to
          Z), digits, _ or -.
        </p>
      </div>
    </Dialog>
  );
}
