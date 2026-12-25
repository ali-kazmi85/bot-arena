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
import { flushSync } from 'react-dom';
import {
  BlocksEditor,
  type BlocksDrag,
  type BlocksHistory,
  type BlocksView,
} from '../../blocks/index.ts';
import type { BlockContent } from '../../scripts/content.ts';
import { Button } from '../../ui/Button.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import styles from './BlockEditor.module.css';
import { BlockHelp } from './BlockHelp.tsx';
import { BlockProblems } from './BlockProblems.tsx';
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
  const side = useRef<HTMLDivElement>(null);
  const helpButton = useRef<HTMLButtonElement>(null);
  const editor = useRef<BlocksEditor>(null);
  const [view, setView] = useState<BlocksView | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [drag, setDrag] = useState<BlocksDrag | null>(null);
  const [showsHelp, setShowsHelp] = useState(false);
  const helpId = useId();

  useImperativeHandle(ref, () => ({ passOn: () => editor.current?.passOn() }), []);
  const open = useEffectEvent((elements: { container: Element; side: Element }) => {
    const onView = (next: BlocksView) => {
      setView(next);
      tell(next);
    };
    const onConfirm = (text: string, answer: Question['answer']) => {
      setQuestion({ text, answer });
    };
    const listeners = { onView, onChange, onConfirm, onDrag: setDrag };
    const opened = new BlocksEditor(elements, initial, listeners, histories.get(id));
    if (start) opened.showNode(start.node);
    return opened;
  });
  useEffect(() => {
    if (!container.current || !side.current) return;
    const opened = open({ container: container.current, side: side.current });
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
      {drag && (
        <p className={drag.isOver ? styles.binOver : styles.bin}>
          <svg viewBox="0 0 32 36" aria-hidden="true">
            <path d="M2 7h28M11 7V2h10v5M5 7l2 27h18l2-27M12 14v13M20 14v13" />
          </svg>
          {drag.isOver ? 'Let go' : 'Drop here'} to delete{' '}
          {drag.blocks === 1 ? 'it' : `${drag.blocks} blocks`}
        </p>
      )}
      {/* Over the workspace and out of the way of a block that is being moved. */}
      <div className={styles.side} data-dragging={drag !== null} ref={side}>
        {showsHelp && (
          <BlockHelp
            id={helpId}
            onClose={() => {
              setShowsHelp(false);
              helpButton.current?.focus();
            }}
          />
        )}
        {problems.length > 0 && (
          <BlockProblems
            problems={problems}
            onShow={(problem) => {
              // It can be under the help.
              flushSync(() => {
                setShowsHelp(false);
              });
              editor.current?.show(problem);
            }}
            onDelete={({ blockId }) => {
              editor.current?.remove(blockId);
              if (problems.length === 1) editor.current?.focus();
            }}
          />
        )}
      </div>
      <div className={styles.bar}>
        <div className={styles.about}>
          <Button
            variant="outline"
            ref={helpButton}
            aria-expanded={showsHelp}
            aria-controls={showsHelp ? helpId : undefined}
            onClick={() => {
              setShowsHelp(!showsHelp);
            }}
          >
            What the blocks do
          </Button>
        </div>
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
