import { useSyncExternalStore } from 'react';
import type { CameraModel } from '../cameraModel.ts';
import { labelOf, type Cast } from '../cast.ts';
import { Switch } from '../Switch.tsx';
import styles from './ArenaViewer.module.css';

/** Follow stays with the viewer's own bot, or else with the first one, and says which that is. */
export function CameraSwitch({ camera, cast }: { camera: CameraModel; cast: Cast }) {
  const name = useSyncExternalStore(camera.subscribe, () => camera.name);
  const options = [
    { value: 'overhead', content: 'Overhead' },
    { value: 'orbit', content: 'Orbit' },
    {
      value: 'follow',
      content: cast.you ? (
        'Follow you'
      ) : (
        <>
          Follow <bdi>{labelOf(cast, 'A')}</bdi>
        </>
      ),
    },
  ] as const;
  return (
    <div className={styles.cameras}>
      {name === 'orbit' && <p>Drag to turn the camera</p>}
      <Switch
        label="Camera"
        options={options}
        value={name}
        onChoose={(chosen) => {
          camera.choose(chosen);
        }}
      />
    </div>
  );
}
