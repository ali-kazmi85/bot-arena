import { portFromEnv } from '../../../scripts/port.ts';

/** The run's ports. They differ from `pnpm dev`'s, so a run can start while that is open. */
export function e2ePorts() {
  return { WEB_PORT: portFromEnv('WEB_PORT', 4173), API_PORT: portFromEnv('API_PORT', 4174) };
}
