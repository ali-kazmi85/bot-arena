import {
  MATCHES_PER_SERIES,
  MAX_LEVELS,
  MAX_NODES,
  MAX_OPPONENTS,
  MAX_VERSIONS_PER_DAY,
  measureProgram,
  STARTING_RATING,
} from '@bot-arena/contracts';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useAccount } from '../../account/useAccount.ts';
import { heldScript } from '../../ranked/heldScript.ts';
import { useUnseen } from '../../ranked/useUnseen.ts';
import { hasLostDraft, programToRun, sameContent, type Script } from '../../scripts/content.ts';
import { nameProblem } from '../../scripts/names.ts';
import { scriptStore, useScripts } from '../../scripts/useScripts.ts';
import { Button } from '../../ui/Button.tsx';
import { ButtonLink } from '../../ui/ButtonLink.tsx';
import { MessagePage } from '../../ui/MessagePage.tsx';
import { Notice } from '../../ui/Notice.tsx';
import { usePageTitle } from '../../ui/usePageTitle.ts';
import { lostDraft, whyNotRun } from '../workshop/messages.ts';
import { SaveNotice } from '../workshop/SaveNotice.tsx';
import { ScriptMissing } from '../workshop/ScriptMissing.tsx';
import { ScriptName } from '../workshop/ScriptName.tsx';
import { versionLink } from './rankedLink.ts';
import { SubmitCard } from './SubmitCard.tsx';
import styles from './SubmitPage.module.css';

const TITLE = 'Submit to ranked play';

/** Design 05-submit: what will be submitted, signing in on the way, and what happens next. */
export function SubmitPage() {
  const [search] = useSearchParams();
  const account = useAccount();
  const id = search.get('script');
  if (id !== null) return <SubmitScript key={id} id={id} />;
  if (search.get('tab') === 'other') {
    return (
      <MessagePage
        title={account.kind === 'signed-in' ? 'You’re signed in' : TITLE}
        message="Your script isn’t saved, so it’s only in the tab you came from. Go back to that tab to submit it. You can close this one."
      >
        {null}
      </MessagePage>
    );
  }
  return (
    <MessagePage
      title={TITLE}
      message="Open the script you want to submit. “Submit to ranked play” is below “Run match”."
    >
      <ButtonLink variant="main" to="/workshop">
        See your scripts
      </ButtonLink>
    </MessagePage>
  );
}

function SubmitScript({ id }: { id: string }) {
  usePageTitle(TITLE);
  const { scripts, removed } = useScripts();
  const saved = scripts.find((script) => script.id === id);
  const latest = saved ?? removed.get(id);
  /** What this screen is about, whatever another tab does to the script meanwhile. */
  const [script, setScript] = useState<Script | undefined>(() => heldScript.read(id) ?? latest);

  // While the page is away or reloads. Going to another screen of the game is the end of it.
  useEffect(() => {
    if (script) heldScript.keep(id, script);
    return () => {
      heldScript.drop();
    };
  }, [id, script]);

  if (!script) return <ScriptMissing id={id} />;
  const hasChanged =
    latest !== undefined &&
    (latest.name !== script.name || !sameContent(latest.content, script.content));

  return (
    <>
      <SaveNotice script={saved} />
      {hasChanged && (
        <Notice message="The script saved in this browser is different by now. This screen still has it as it was when you came here, and that’s what you’d submit.">
          <Button
            variant="secondary"
            onClick={() => {
              setScript(latest);
            }}
          >
            Use the saved one
          </Button>
        </Notice>
      )}
      {!saved && (
        <Notice message="This script isn’t in this browser any more, but it’s still on this screen. You can submit it, or keep editing to save it again." />
      )}
      {hasLostDraft(script.content) && <Notice message={lostDraft} />}
      <Submit
        id={id}
        script={script}
        // The editor knows a script that was deleted while this tab had it, but not after a reload.
        toEdit={() => (latest ? id : scriptStore.add(script))}
      />
    </>
  );
}

interface SubmitProps {
  id: string;
  script: Script;
  /** Makes sure that there is a script to edit, and returns its ID. */
  toEdit: () => string;
}

function Submit({ id, script, toEdit }: SubmitProps) {
  const { name, content } = script;
  const { program, problem } = useMemo(
    () => ({
      program: programToRun(content),
      problem: nameProblem(name) ?? whyNotRun(content, 0, 'submit'),
    }),
    [name, content],
  );
  const account = useAccount();
  const active = account.kind === 'signed-in' ? account.me.activeVersion : null;
  const isUnseen = useUnseen().has(active?.id ?? '') && active?.status === 'ranked';
  const { nodes, levels } = measureProgram(program);

  return (
    <div className={styles.page}>
      <div>
        <h1>
          Submit <ScriptName name={name} />
          <br /> to ranked play
        </h1>
        <ul className={styles.checks}>
          {problem === null ? (
            <>
              <Check>No errors in the script</Check>
              <Check>
                Within the limits: {nodes} of {MAX_NODES} nodes, {levels} of {MAX_LEVELS} levels
                deep
              </Check>
            </>
          ) : (
            <Check failed>{problem}</Check>
          )}
        </ul>
        <SubmitCard
          id={id}
          botName={name}
          program={problem === null ? program : null}
          toEdit={toEdit}
          // What was said about another version of the script doesn't hold for this one.
          key={JSON.stringify([name, program])}
        />
      </div>
      <section className={styles.next} aria-labelledby="next">
        <h2 id="next">What happens next</h2>
        <ol>
          <li>
            <strong>This version is locked.</strong>
            <p>It becomes your active ranked bot. Editing later won’t change it.</p>
          </li>
          <li>
            <strong>It plays up to {MAX_OPPONENTS} opponents close to your rating.</strong>
            <p>
              {MATCHES_PER_SERIES} matches against each, on seeds picked after your version is
              locked. It usually takes under 30 seconds.
            </p>
          </li>
          <li>
            <strong>Your rating updates.</strong>
            <p>
              Everyone starts at {STARTING_RATING}. Your rating carries over when you submit again.
            </p>
          </li>
        </ol>
        <div className={styles.rules}>
          <p>Only you can see your script. Other players can watch your ranked matches.</p>
          <p>You can submit up to {MAX_VERSIONS_PER_DAY} versions a day.</p>
          {active && (
            <p>
              Your active bot is <ScriptName name={active.botName} />, version {active.number}.{' '}
              <Link to={versionLink(active.id)}>
                {isUnseen ? 'Turn over its results' : 'See how it did'}
              </Link>
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

function Check({ failed = false, children }: { failed?: boolean; children: ReactNode }) {
  return (
    <li className={failed ? styles.failed : undefined}>
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d={failed ? 'M3 3l14 14M17 3L3 17' : 'M1.5 10.5l6 6L18.5 3'} />
      </svg>
      {children}
    </li>
  );
}
