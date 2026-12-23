import { type BuiltInBot } from '@bot-arena/script/bots';
import { useEffect } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { startFrom } from '../../scripts/startFrom.ts';
import { scriptStore, useScripts } from '../../scripts/useScripts.ts';
import { ButtonLink } from '../../ui/ButtonLink.tsx';
import { MessagePage } from '../../ui/MessagePage.tsx';
import { OpenScript } from './OpenScript.tsx';
import { ScriptList } from './ScriptList.tsx';
import {
  readBotLinkState,
  readWorkshopLink,
  workshopLink,
  type BotLinkState,
  type Editor,
} from './workshopLink.ts';

/** Shows what the address asks for: a script, a new one from a built-in bot, or the list. */
export function WorkshopPage() {
  const [search] = useSearchParams();
  const location = useLocation();
  const { scripts, removed, unreadable } = useScripts();
  const request = readWorkshopLink(search);

  const id =
    request.kind === 'script'
      ? request.id
      : request.kind === 'open'
        ? readBotLinkState(location.state)
        : null;
  if (id !== null) {
    const saved = scripts.find((script) => script.id === id) ?? null;
    const script = saved ?? removed.get(id);
    if (script) return <OpenScript key={id} id={id} script={script} saved={saved} />;
  }

  switch (request.kind) {
    case 'open':
      return <StartFromBot bot={request.bot} editor={request.editor} />;
    case 'list':
      return <ScriptList />;
    case 'script': {
      const isUnreadable = unreadable.some((script) => script.id === request.id);
      return (
        <MessagePage
          title={isUnreadable ? 'This script can’t be read' : 'Script not found'}
          message={
            isUnreadable
              ? 'It’s still in this browser. You can export or delete it from your scripts.'
              : 'It isn’t in this browser. Scripts stay in the browser they were made in, and this one may have been deleted.'
          }
        >
          <ButtonLink variant="main" to="/">
            Choose a bot
          </ButtonLink>
          <ButtonLink variant="text" to="/workshop">
            See your scripts
          </ButtonLink>
        </MessagePage>
      );
    }
    case 'unknown-bot':
      return (
        <MessagePage
          title="Workshop"
          message="This link asks for a bot that doesn’t exist. Pick one that does to start from."
        >
          <ButtonLink variant="main" to="/">
            Choose a bot
          </ButtonLink>
        </MessagePage>
      );
    case 'choose-editor':
      return (
        <MessagePage
          title={request.bot.name}
          message="This link doesn’t say how to edit the bot. Build it with blocks or write it as text."
        >
          <ButtonLink variant="main" to={workshopLink(request.bot.id, 'blocks')}>
            Build with blocks
          </ButtonLink>
          <ButtonLink variant="text" to={workshopLink(request.bot.id, 'text')}>
            Write it as text
          </ButtonLink>
        </MessagePage>
      );
  }
}

/** Finds or makes the script a bot link asks for, and notes it in the history entry. */
function StartFromBot({ bot, editor }: { bot: BuiltInBot; editor: Editor }) {
  const navigate = useNavigate();
  const { search } = useLocation();
  useEffect(() => {
    const script = startFrom(scriptStore, bot, editor);
    void navigate({ search }, { replace: true, state: { script } satisfies BotLinkState });
  }, [bot, editor, search, navigate]);
  return null;
}
