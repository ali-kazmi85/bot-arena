import { connect } from 'node:net';
import { portFromEnv } from '../../../scripts/port.ts';

/** The run's ports. They differ from `pnpm dev`'s, so a run can start while that is open. */
export function e2ePorts() {
  return { WEB_PORT: portFromEnv('WEB_PORT', 4173), API_PORT: portFromEnv('API_PORT', 4174) };
}

function accepts(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ port, host });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => {
      resolve(false);
    });
  });
}

/** Whether anything on this machine listens on `port`. */
export async function isTaken(port: number): Promise<boolean> {
  return (await accepts(port, '127.0.0.1')) || (await accepts(port, '::1'));
}
