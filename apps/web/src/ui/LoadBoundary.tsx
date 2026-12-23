import { Component, Suspense, type ReactNode } from 'react';
import { Button } from './Button.tsx';
import { Notice } from './Notice.tsx';

interface Props {
  /** What is being loaded, as in “The editor”. */
  name: string;
  children: ReactNode;
}

/** Shows a part of the app that is downloaded on its own, or what to do if it can't be shown. */
export class LoadBoundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    const { name, children } = this.props;
    if (!this.state.failed) {
      return <Suspense fallback={<p role="status">{name} is loading…</p>}>{children}</Suspense>;
    }
    return (
      <Notice
        message={`${name} couldn’t be shown. Your scripts are safe. Check your connection, then refresh the page.`}
      >
        <Button
          variant="secondary"
          onClick={() => {
            // A browser may not ask again for a file that failed once, so trying again isn't enough.
            window.location.reload();
          }}
        >
          Refresh the page
        </Button>
      </Notice>
    );
  }
}
