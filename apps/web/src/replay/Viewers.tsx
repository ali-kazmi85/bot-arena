import { useEffect, useEffectEvent, useState } from 'react';
import { loadArena, loadedArena } from './arena3d/load.ts';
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

interface Props extends ViewerProps {
  choice: ViewerChoice;
}

/** The arena that the player chose. The 2D grid stays while the other loads, or if it can't be shown. */
export function Viewers({ choice: { is3D, problem, fail }, showSensors, ...match }: Props) {
  const [Arena, setArena] = useState(loadedArena);
  const onNotLoaded = useEffectEvent(() => {
    fail('not-loaded');
  });
  const isMissing = is3D && Arena === null;
  useEffect(() => {
    if (!isMissing) return;
    let isWanted = true;
    loadArena().then(
      (loaded) => {
        if (isWanted) setArena(() => loaded);
      },
      () => {
        if (isWanted) onNotLoaded();
      },
    );
    return () => {
      isWanted = false;
    };
  }, [isMissing]);

  return (
    <>
      {is3D && (
        <p className={styles.note} role="status">
          {Arena
            ? 'Shots, hits and sensors aren’t drawn in 3D yet. The 2D grid shows them.'
            : 'The 3D arena is loading…'}
        </p>
      )}
      {problem && (
        <p className={`${styles.note} ${styles.problem}`} role="alert">
          {PROBLEMS[problem]}
        </p>
      )}
      {is3D && Arena ? (
        <Arena {...match} onProblem={fail} />
      ) : (
        <GridViewer {...match} showSensors={showSensors} />
      )}
    </>
  );
}
