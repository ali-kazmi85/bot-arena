import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Button } from './Button.tsx';
import styles from './Dialog.module.css';

interface Props {
  title: ReactNode;
  /** The label of the button that goes ahead. */
  action: string;
  /**
   * Does it, now or after a while. An answer of false keeps the dialog open, to show why it can't.
   */
  onAction: (form: FormData) => boolean | Promise<boolean>;
  /** Called once the dialog has closed, however that happened. */
  onClose: () => void;
  /** Puts the focus on Cancel first, so that pressing Enter twice doesn't go ahead. */
  startOnCancel?: boolean;
  children: ReactNode;
}

/** Asks one thing on top of the page. Escape and Cancel leave everything as it was. */
export function Dialog({
  title,
  action,
  onAction,
  onClose,
  startOnCancel = false,
  children,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    if (startOnCancel) cancel.current?.focus();
  }, [startOnCancel]);
  // Closing it through the browser gives the focus back to the button that opened it.
  const close = () => dialog.current?.close();

  return (
    <dialog className={styles.dialog} ref={dialog} aria-labelledby={titleId} onClose={onClose}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const done = onAction(new FormData(event.currentTarget));
          if (done === true) close();
          else if (done !== false) void done.then((isDone) => isDone && close());
        }}
      >
        <h2 id={titleId}>{title}</h2>
        {children}
        <div className={styles.actions}>
          <Button variant="secondary" type="submit">
            {action}
          </Button>
          <Button variant="outline" ref={cancel} onClick={close}>
            Cancel
          </Button>
        </div>
      </form>
    </dialog>
  );
}
