import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { hasLostDraft, textOf, type Content } from '../../scripts/content.ts';
import type { RemovedScript, SavedScript } from '../../scripts/store.ts';
import { scriptStore, useScripts } from '../../scripts/useScripts.ts';
import { Button } from '../../ui/Button.tsx';
import { Notice } from '../../ui/Notice.tsx';
import { usePageTitle } from '../../ui/usePageTitle.ts';
import { CopyNotice } from './CopyNotice.tsx';
import { LanguageReference } from './LanguageReference.tsx';
import { LazyBlockEditor } from './LazyBlockEditor.tsx';
import { LazyTextEditor } from './LazyTextEditor.tsx';
import { changedSince, lostDraft, typeName } from './messages.ts';
import { SaveNotice } from './SaveNotice.tsx';
import { ScriptName } from './ScriptName.tsx';
import { ScriptPanel } from './ScriptPanel.tsx';
import { ScriptText } from './ScriptText.tsx';
import { useCopyToText } from './useCopyToText.ts';
import { useExport } from './useExport.ts';
import { WorkshopFrame } from './WorkshopFrame.tsx';
import { readEditRequest, scriptLink } from './workshopLink.ts';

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
  const edit = readEditRequest(useLocation().state);
  /** An editor that takes in another tab's change leaves the player where they are. */
  const [firstVersion] = useState(version);
  const start = version === firstVersion ? (edit ?? undefined) : undefined;
  const { warning, exportScript } = useExport();
  const copying = useCopyToText(script);
  /** What the blocks say now, which can be more than their last finished version. */
  const [text, setText] = useState<string | null>(null);
  const isSaved = saved?.problem === null;
  const { scripts } = useScripts();
  const copy = saved?.copyId ? scripts.find((other) => other.id === saved.copyId) : undefined;

  const save = (changed: Content) => {
    scriptStore.save(id, version, changed);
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
                  if (restored !== null) void navigate(scriptLink(restored), { replace: true });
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
            initial={content}
            start={start}
            onChange={save}
            onText={setText}
          />
        ) : (
          <LazyTextEditor
            key={`${id} ${version}`}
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
          {content.type === 'blocks' ? (
            <ScriptText text={text ?? textOf(content)} />
          ) : (
            <LanguageReference />
          )}
          <ScriptPanel openId={id} />
        </>
      }
    />
  );
}
