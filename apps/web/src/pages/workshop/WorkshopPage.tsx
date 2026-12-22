import { useSearchParams } from 'react-router';
import { ButtonLink } from '../../ui/ButtonLink.tsx';
import { MessagePage } from '../../ui/MessagePage.tsx';
import { readWorkshopLink, workshopLink } from './workshopLink.ts';

/** Shows what the address asks for. The editors themselves come with #16, #18 and #19. */
export function WorkshopPage() {
  const [search] = useSearchParams();
  const request = readWorkshopLink(search);

  switch (request.kind) {
    case 'open':
      return (
        <MessagePage
          title={request.bot.name}
          message={`${request.editor === 'blocks' ? 'Block' : 'Text'} script. You can’t edit it here yet.`}
        >
          <ButtonLink variant="secondary" to="/">
            Choose another bot
          </ButtonLink>
        </MessagePage>
      );
    case 'choose-bot':
      return (
        <MessagePage
          title="Workshop"
          message={
            request.unknown
              ? 'This link asks for a bot that doesn’t exist. Pick one that does to start from.'
              : 'Pick a bot to start from.'
          }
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
