import { Switch } from './Switch.tsx';
import type { ViewerChoice } from './useViewerChoice.ts';

const VIEWS = [
  { value: '3D', content: '3D arena' },
  { value: '2D', content: '2D grid' },
] as const;

export function ViewerSwitch({ choice: { is3D, choose } }: { choice: ViewerChoice }) {
  return (
    <Switch
      label="View"
      options={VIEWS}
      value={is3D ? '3D' : '2D'}
      onChoose={(view) => {
        choose(view === '3D');
      }}
    />
  );
}
