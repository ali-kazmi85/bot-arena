import { Link } from 'react-router';
import { useScripts } from '../../scripts/useScripts.ts';
import { Notice } from '../../ui/Notice.tsx';
import { SaveNotice } from './SaveNotice.tsx';
import { ScriptName } from './ScriptName.tsx';
import type { CopyResult } from './useCopyToText.ts';
import { scriptLink } from './workshopLink.ts';

/** Says where the copy is, or why there is none. */
export function CopyNotice({ result }: { result: CopyResult | null }) {
  const { scripts } = useScripts();
  if (!result) return null;
  if ('refusal' in result) return <Notice message={result.refusal} />;
  const copy = scripts.find(({ id }) => id === result.id);
  if (!copy) return null;
  return (
    <>
      <Notice
        message={
          <>
            Copied to the text script “<ScriptName name={copy.name} />
            ”. This block script stays as it is.
          </>
        }
      >
        <Link to={scriptLink(copy.id)}>Open the text script</Link>
      </Notice>
      <SaveNotice script={copy} />
    </>
  );
}
