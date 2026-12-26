import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import type { BlocksEditor, BlocksView } from '../../blocks/index.ts';
import { newMatch } from '../../practice/match.ts';
import { readPracticeState, type PracticeSetup } from '../../practice/setup.ts';
import { practiceStore } from '../../practice/store.ts';
import { hasLostDraft, textOf, type Content } from '../../scripts/content.ts';
import { heldScript } from '../../ranked/heldScript.ts';
import type { RemovedScript, SavedScript } from '../../scripts/store.ts';
import { scriptStore, useScripts } from '../../scripts/useScripts.ts';
import { fetchAhead, loadArena, loadRanked, loadReplays, loadRivals } from '../../screens.ts';
import { Button } from '../../ui/Button.tsx';
import { Notice } from '../../ui/Notice.tsx';
import { usePageTitle } from '../../ui/usePageTitle.ts';
import { submitLink } from '../ranked/rankedLink.ts';
import { justRun } from '../replays/lastTurns.ts';
import { HIDDEN_RESULT, practiceReplayLink } from '../replays/replayLink.ts';
import { rivalsLink } from '../rivals/rivalsLink.ts';
import { CopyNotice } from './CopyNotice.tsx';
import { LanguageReference } from './LanguageReference.tsx';
import { LazyBlockEditor } from './LazyBlockEditor.tsx';
import { LazyTextEditor } from './LazyTextEditor.tsx';
import { changedSince, lostDraft, typeName, whyNotRun } from './messages.ts';
import { PracticePanel } from './PracticePanel.tsx';
import { SaveNotice } from './SaveNotice.tsx';
import { ScriptName } from './ScriptName.tsx';
import { ScriptPanel } from './ScriptPanel.tsx';
import { ScriptText } from './ScriptText.tsx';
import { useCopyToText } from './useCopyToText.ts';
import { useExport } from './useExport.ts';
import { WorkshopFrame } from './WorkshopFrame.tsx';
import { notedState, readEditRequest, scriptLink, stateAfterRun } from './workshopLink.ts';

interface Props {
  id: string;
  script: SavedScript | RemovedScript;
  /** What the store has for it, or `null` if it was removed while this tab had it. */
  saved: SavedScript | null;
}

export function OpenScript({ id, script, saved }: Props) {
  const { name, content, version } = script;
  usePageTitle(name);
  const navigate = useNavigate();
  const location = useLocation();
  const edit = readEditRequest(location.state);
  /** An editor that takes in another tab's change leaves the player where they are. */
  const [firstVersion] = useState(version);
  const start = version === firstVersion ? (edit ?? undefined) : undefined;
  const { warning, exportScript } = useExport();
  const copying = useCopyToText(script);
  /** What the blocks say now, which can be more than their last finished version. */
  const [view, setView] = useState<BlocksView | null>(null);
  const blockEditor = useRef<Pick<BlocksEditor, 'passOn'>>(null);
  const blockProblems = view?.problems.length ?? 0;
  const problem = useMemo(() => whyNotRun(content, blockProblems), [content, blockProblems]);
  const isSaved = saved?.problem === null;
  const { scripts } = useScripts();
  const copy = saved?.copyId ? scripts.find((other) => other.id === saved.copyId) : undefined;

  const save = (changed: Content) => {
    scriptStore.save(id, version, changed);
  };

  useEffect(() => {
    fetchAhead(loadReplays, loadArena, loadRanked, loadRivals);
  }, []);

  /** The script with the very last change. `null` if another tab's has just come in instead. */
  const scriptNow = () => {
    blockEditor.current?.passOn();
    const { scripts: all, removed } = scriptStore.getSnapshot();
    const now = all.find((other) => other.id === id) ?? removed.get(id);
    // The player has to see it first.
    return now?.version === version ? now : null;
  };

  /** For coming back from a match, or a reload. */
  const remember = (setup: PracticeSetup) => {
    try {
      void navigate(
        { search: location.search },
        { replace: true, state: stateAfterRun(location.state, setup) },
      );
    } catch {
      // Some browsers refuse too many changes in a short time. The match matters more.
    }
  };

  const run = (setup: PracticeSetup) => {
    const now = scriptNow();
    const played = now && newMatch(id, now, setup);
    if (!played) return;
    const match = practiceStore.add(played.match);
    justRun.add(match);
    remember(setup);
    void navigate(practiceReplayLink(match), { state: HIDDEN_RESULT });
  };

  const test = (setup: PracticeSetup) => {
    const now = scriptNow();
    if (now) remember(setup);
    return now;
  };

  const goToRivals = () => {
    if (scriptNow()) void navigate(rivalsLink(id));
  };

  const goToSubmit = () => {
    const now = scriptNow();
    if (!now || whyNotRun(now.content, 0) !== null) return;
    // What the screen was left with on an earlier way to Google.
    heldScript.drop();
    void navigate(submitLink(id));
  };

  return (
    <WorkshopFrame
      title={<ScriptName name={name} />}
      description={`${typeName(content.type)}, ${isSaved ? 'saved in this browser' : 'not saved'}`}
      actions={
        <>
          {content.type === 'blocks' && (
            <Button variant="outline" onClick={copying.copy}>
              Copy to a text script
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() => {
              exportScript(script);
            }}
          >
            Export file
          </Button>
        </>
      }
      notices={
        <>
          {!saved && (
            <Notice message="This script was deleted or damaged outside this tab. This is the last version that was open here.">
              <Button
                variant="secondary"
                onClick={() => {
                  const restored = scriptStore.restore(id);
                  if (restored === null) return;
                  const state = { practice: readPracticeState(notedState()) };
                  void navigate(scriptLink(restored), { replace: true, state });
                }}
              >
                Save it again
              </Button>
            </Notice>
          )}
          <SaveNotice script={saved?.problem ? saved : copy} />
          {copy && (
            <Notice
              message={`This script was also changed in another tab, and this is that version. ${
                copy.problem
                  ? 'Yours is a separate script now, but it isn’t saved.'
                  : 'Yours is saved as a separate script.'
              }`}
            >
              <Link to={scriptLink(copy.id)}>Open your version</Link>
            </Notice>
          )}
          {edit?.hasChanged && <Notice message={changedSince(edit)} />}
          {hasLostDraft(content) && <Notice message={lostDraft} />}
          <CopyNotice result={copying.result} />
          {warning !== null && <Notice message={warning} />}
        </>
      }
      // An editor belongs to the version it opened, so a late change can't undo another tab's.
      editor={
        content.type === 'blocks' ? (
          <LazyBlockEditor
            key={`${id} ${version}`}
            id={id}
            initial={content}
            start={start}
            onChange={save}
            onView={setView}
            ref={blockEditor}
          />
        ) : (
          <LazyTextEditor
            key={`${id} ${version}`}
            id={id}
            initial={content.text}
            start={start}
            onChange={(typed) => {
              save({ type: 'text', text: typed });
            }}
          />
        )
      }
      panel={
        <>
          <PracticePanel
            scriptId={id}
            name={name}
            initial={readPracticeState(location.state)}
            content={content}
            problem={problem}
            onRun={run}
            onTest={test}
            onRivals={goToRivals}
            onSubmit={goToSubmit}
          />
          {content.type === 'blocks' ? (
            <ScriptText text={view?.text ?? textOf(content)} />
          ) : (
            <LanguageReference />
          )}
          <ScriptPanel openId={id} />
        </>
      }
    />
  );
}
