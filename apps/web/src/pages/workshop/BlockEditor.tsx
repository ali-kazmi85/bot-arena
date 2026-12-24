import { MAX_LEVELS, MAX_NODES } from '@bot-arena/contracts';
import {
  useEffect,
  useEffectEvent,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from 'react';
import { BlocksEditor, type BlocksHistory, type BlocksView } from '../../blocks/index.ts';
import type { BlockContent } from '../../scripts/content.ts';
import { Button } from '../../ui/Button.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import styles from './BlockEditor.module.css';
import type { EditorProps } from './editor.ts';

interface Props extends EditorProps<BlockContent> {
  /** Called with what the blocks say, at first and on every change. */
  onView: (view: BlocksView) => void;
  /** To pass on the last change at once. Blockly tells of it a moment later. */
  ref: Ref<Pick<BlocksEditor, 'passOn'>>;
}

interface Question {
  text: string;
  answer: (yes: boolean) => void;
}

/** What can be undone in each script that was open, by its ID, until the page is closed. */
const histories = new Map<string, BlocksHistory>();

/** The palette, the blocks, and what is wrong with them. Blockly comes with it, so load it lazily. */
export default function BlockEditor(props: Props) {
  const { id, initial, start, onChange, onView: tell, ref } = props;
  const container = useRef<HTMLDivElement>(null);
  const editor = useRef<BlocksEditor>(null);
  const [view, setView] = useState<BlocksView | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const headingId = useId();

  useImperativeHandle(ref, () => ({ passOn: () => editor.current?.passOn() }), []);
  const open = useEffectEvent((element: HTMLElement) => {
    const onView = (next: BlocksView) => {
      setView(next);
      tell(next);
    };
    const onConfirm = (text: string, answer: Question['answer']) => {
      setQuestion({ text, answer });
    };
    const listeners = { onView, onChange, onConfirm };
    const opened = new BlocksEditor(element, initial, listeners, histories.get(id));
    if (start) opened.showNode(start.node);
    return opened;
  });
  useEffect(() => {
    if (!container.current) return;
    const opened = open(container.current);
    editor.current = opened;
    return () => {
      histories.set(id, opened.close());
    };
  }, [id]);

  const { problems = [], nodes = 0, levels = 0 } = view ?? {};
  return (
    <div className={styles.editor}>
      <div className={styles.workspace}>
        <div ref={container} />
        {view?.isEmpty && <p className={styles.hint}>Drag blocks here to build your bot.</p>}
      </div>
      {problems.length > 0 && (
        <section className={styles.problems} aria-labelledby={headingId}>
          <h2 id={headingId}>
            <span role="status">
              {problems.length === 1 ? '1 problem to fix' : `${problems.length} problems to fix`}
            </span>
          </h2>
          <ul>
            {problems.map((problem, index) => (
              <li key={index}>
                <span className={styles.mark} aria-hidden="true">
                  !
                </span>
                <p id={`${headingId}-${index}`}>{problem.message}</p>
                <button
                  type="button"
                  aria-describedby={`${headingId}-${index}`}
                  onClick={() => editor.current?.show(problem)}
                >
                  Show block
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className={styles.bar}>
        <p className={nodes > MAX_NODES || levels > MAX_LEVELS ? styles.over : undefined}>
          {nodes} of {MAX_NODES} nodes, {levels} of {MAX_LEVELS} levels deep
        </p>
        <div className={styles.controls}>
          <Button variant="secondary" onClick={() => editor.current?.undo()}>
            Undo
          </Button>
          <Button
            variant="secondary"
            aria-label="Zoom out"
            onClick={() => editor.current?.zoom(-1)}
          >
            −
          </Button>
          <Button variant="secondary" aria-label="Zoom in" onClick={() => editor.current?.zoom(1)}>
            +
          </Button>
        </div>
      </div>
      {question && (
        <ConfirmDialog
          question={question}
          onClose={() => {
            setQuestion(null);
          }}
        />
      )}
    </div>
  );
}

/** Blockly only asks before it deletes several blocks, so it's always about that. */
function ConfirmDialog({ question, onClose }: { question: Question; onClose: () => void }) {
  const confirmed = useRef(false);
  return (
    <Dialog
      title={question.text}
      action="Delete"
      onAction={() => {
        confirmed.current = true;
        return true;
      }}
      onClose={() => {
        onClose();
        question.answer(confirmed.current);
      }}
    >
      <p>You can bring them back with Undo.</p>
    </Dialog>
  );
}
