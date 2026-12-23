import { useState } from 'react';

/** Why the 3D arena isn't shown, though the player chose it. */
export type ArenaProblem = 'not-loaded' | 'unavailable' | 'lost';

/** What the player last chose, for the next replay. A reload starts with the 3D arena again. */
export const lastChoice = { is3D: true };

/**
 * Which viewer to show. After a problem it's the 2D grid, but that isn't the player's choice: 3D can
 * be tried again, and the next replay does so itself.
 */
export function useViewerChoice() {
  const [choice, setChoice] = useState<{ is3D: boolean; problem: ArenaProblem | null }>(() => ({
    is3D: lastChoice.is3D,
    problem: null,
  }));
  return {
    ...choice,
    choose: (is3D: boolean) => {
      lastChoice.is3D = is3D;
      setChoice({ is3D, problem: null });
    },
    fail: (problem: ArenaProblem) => {
      setChoice({ is3D: false, problem });
    },
  };
}
export type ViewerChoice = ReturnType<typeof useViewerChoice>;
