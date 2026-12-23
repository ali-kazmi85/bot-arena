import { useState } from 'react';

/** Why the 3D arena isn't shown, though the player chose it. */
export type ArenaProblem = 'not-loaded' | 'unavailable' | 'lost';

/** What the player last watched in, for the next replay. A reload starts with the 2D grid again. */
let was3D = false;

/** Which viewer the player chose. It's the 2D grid again after a problem, and 3D can be retried. */
export function useViewerChoice() {
  const [choice, setChoice] = useState<{ is3D: boolean; problem: ArenaProblem | null }>(() => ({
    is3D: was3D,
    problem: null,
  }));
  const change = (is3D: boolean, problem: ArenaProblem | null) => {
    was3D = is3D;
    setChoice({ is3D, problem });
  };
  return {
    ...choice,
    choose: (is3D: boolean) => {
      change(is3D, null);
    },
    fail: (problem: ArenaProblem) => {
      change(false, problem);
    },
  };
}
export type ViewerChoice = ReturnType<typeof useViewerChoice>;
