// What the address of a version shows while there is no version to show.
import { Button } from '../../ui/Button.tsx';
import { ButtonLink } from '../../ui/ButtonLink.tsx';
import { MessagePage } from '../../ui/MessagePage.tsx';

export const Loading = () => <p role="status">The ranking is loading…</p>;

export const CutOff = ({ onRetry }: { onRetry: () => void }) => (
  <MessagePage
    title="The server can’t be reached"
    message="This page keeps trying. The ranking doesn’t need it: the results will be here when the connection is back."
  >
    <Button variant="main" onClick={onRetry}>
      Try now
    </Button>
  </MessagePage>
);

export const tooMany =
  'The server got too many requests from here in a short time. This page goes on by itself in a moment.';

export const Limited = () => (
  <MessagePage title="The ranking comes in a moment" message={tooMany}>
    {null}
  </MessagePage>
);

export const NotFound = () => (
  <MessagePage
    title="Version not found"
    message="Either there is no version at this address, or another player submitted it. Only they can see it."
  >
    <ButtonLink variant="main" to="/workshop">
      See your scripts
    </ButtonLink>
  </MessagePage>
);
