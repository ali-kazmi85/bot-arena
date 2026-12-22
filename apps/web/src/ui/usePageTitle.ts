import { useEffect } from 'react';

/** Names the browser tab after the screen. Without a name, it's just "Bot Arena". */
export function usePageTitle(name?: string) {
  useEffect(() => {
    document.title = name ? `${name} · Bot Arena` : 'Bot Arena';
  }, [name]);
}
