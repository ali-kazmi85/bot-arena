import { useEffect, useEffectEvent, useLayoutEffect, useState } from 'react';
import { loadArena, type loadedArena } from './arena3d/load.ts';
import type { CameraModel } from './cameraModel.ts';
import { GridViewer } from './GridViewer.tsx';
import type { ArenaProblem, ViewerChoice } from './useViewerChoice.ts';
import type { ViewerProps } from './viewer.ts';
import styles from './Viewers.module.css';

const PROBLEMS: Record<ArenaProblem, string> = {
  'not-loaded':
    'The 3D arena couldn’t be loaded, so this is the 2D grid. Check your connection and try again.',
  unavailable: 'This browser can’t show 3D graphics right now, so this is the 2D grid.',
  lost: 'The browser stopped the 3D graphics, so this is the 2D grid. You can switch back to 3D.',
};

export type LoadedArena = ReturnType<typeof loadedArena>;

interface Props extends ViewerProps {
  choice: ViewerChoice;
  /** The 3D arena, once it's there, and its camera. */
  Arena: LoadedArena;
  onLoaded: (arena: LoadedArena) => void;
  camera: CameraModel;
}

/** The arena that the player chose. The 2D grid stays while the other loads, or if it can't be shown. */
export function Viewers({ choice, Arena, onLoaded, camera, ...match }: Props) {
  const { is3D, problem, fail } = choice;
  const onArena = useEffectEvent(onLoaded);
  const onNotLoaded = useEffectEvent(() => {
    fail('not-loaded');
  });
  const isMissing = is3D && Arena === null;
  // A replay that opens in 3D doesn't show the grid first, if the arena is there in a moment.
  const [isOpening, setIsOpening] = useState(isMissing);
  if (isOpening && !isMissing) setIsOpening(false);
  useEffect(() => {
    if (!isMissing) return;
    let isWanted = true;
    loadArena().then(
      (loaded) => {
        if (isWanted) onArena(loaded);
      },
      () => {
        if (isWanted) onNotLoaded();
      },
    );
    return () => {
      isWanted = false;
    };
  }, [isMissing]);

  // Every arena opens with the overhead camera, whichever way the one before it closed.
  useLayoutEffect(() => {
    if (!is3D) camera.choose('overhead');
  }, [is3D, camera]);

  return (
    <div className={`${styles.viewers} ${isOpening ? styles.opening : ''}`}>
      {isMissing && (
        <p className={styles.note} role="status">
          The 3D arena is loading…
        </p>
      )}
      {problem && (
        <p className={`${styles.note} ${styles.problem}`} role="alert">
          {PROBLEMS[problem]}
        </p>
      )}
      {is3D && Arena ? (
        <Arena {...match} camera={camera} onProblem={fail} />
      ) : (
        <GridViewer {...match} />
      )}
    </div>
  );
}
