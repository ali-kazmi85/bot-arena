import { useSyncExternalStore } from 'react';
import type { CameraModel } from './cameraModel.ts';
import styles from './CameraSwitch.module.css';
import { labelOf, type Cast } from './cast.ts';
import { Switch } from './Switch.tsx';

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
          Follow <bdi className={styles.name}>{labelOf(cast, 'A')}</bdi>
        </>
      ),
    },
  ] as const;
  return (
    <Switch
      label="Camera"
      options={options}
      value={name}
      onChoose={(chosen) => {
        camera.choose(chosen);
      }}
    />
  );
}
