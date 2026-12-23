import { Link, useNavigate } from 'react-router';
import type { RemovedScript, SavedScript } from '../../scripts/store.ts';
import { scriptStore, useScripts } from '../../scripts/useScripts.ts';
import { Button } from '../../ui/Button.tsx';
import { Notice } from '../../ui/Notice.tsx';
import { usePageTitle } from '../../ui/usePageTitle.ts';
import { typeName } from './messages.ts';
import { BlockEditor, TextEditor } from './ReadOnlyEditors.tsx';
import { SaveNotice } from './SaveNotice.tsx';
import { ScriptName } from './ScriptName.tsx';
import { ScriptPanel } from './ScriptPanel.tsx';
import { useExport } from './useExport.ts';
import { WorkshopFrame } from './WorkshopFrame.tsx';
import { scriptLink } from './workshopLink.ts';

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
  const { warning, exportScript } = useExport();
  const isSaved = saved?.problem === null;
  const { scripts } = useScripts();
  const copy = saved?.copyId ? scripts.find((other) => other.id === saved.copyId) : undefined;

  return (
    <WorkshopFrame
      title={<ScriptName name={name} />}
      description={`${typeName(content.type)}, ${isSaved ? 'saved in this browser' : 'not saved'}`}
      actions={
        <Button
          variant="outline"
          onClick={() => {
            exportScript(script);
          }}
        >
          Export file
        </Button>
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
          {warning !== null && <Notice message={warning} />}
        </>
      }
      // An editor belongs to the version it opened, so a late change can't undo another tab's.
      editor={
        content.type === 'blocks' ? (
          <BlockEditor
            key={`${id} ${version}`}
            initial={content.program}
            onChange={(program) => {
              scriptStore.save(id, version, { type: 'blocks', program });
            }}
          />
        ) : (
          <TextEditor
            key={`${id} ${version}`}
            initial={content.text}
            onChange={(text) => {
              scriptStore.save(id, version, { type: 'text', text });
            }}
          />
        )
      }
      panel={<ScriptPanel openId={id} />}
    />
  );
}
