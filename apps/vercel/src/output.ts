// Writes the site in Vercel's Build Output API format, version 3:
// https://vercel.com/docs/build-output-api
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'vite';

/** Matched in order, ignoring case, against the path alone. */
export type Route = { handle: 'filesystem' } | { src: string; dest?: string; status?: number };

const routes: Route[] = [
  { src: '^/api(?:/.*)?$', dest: '/api' },
  { handle: 'filesystem' },
  // A script or font from an earlier deployment. The page would be the wrong answer to those.
  { src: '^/assets/.*$', status: 404 },
  // The app's own pages, such as /workshop, which it shows itself.
  { src: '^/.*$', dest: '/index.html' },
];

const functionConfig = {
  runtime: 'nodejs24.x',
  handler: 'index.mjs',
  launcherType: 'Nodejs',
  // In seconds, with the work after a response. It's the most that every plan allows. A ranking
  // needs a few, and one that is cut off is picked up again.
  maxDuration: 300,
};

const writeJson = (path: string, value: unknown) => {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
};

/** Builds the web app and the API into `folder`. The result needs nothing from outside it. */
export async function buildOutput(folder: string): Promise<void> {
  await build({
    root: resolve(import.meta.dirname, '../../web'),
    logLevel: 'warn',
    build: { outDir: join(folder, 'static'), emptyOutDir: true },
  });

  const api = join(folder, 'functions/api.func');
  await build({
    configFile: false,
    root: resolve(import.meta.dirname, '..'),
    logLevel: 'warn',
    ssr: { noExternal: true },
    build: {
      ssr: 'src/function.ts',
      outDir: api,
      emptyOutDir: true,
      rolldownOptions: { output: { entryFileNames: functionConfig.handler } },
    },
  });
  writeJson(join(api, '.vc-config.json'), functionConfig);
  writeJson(join(folder, 'config.json'), { version: 3, routes });
}
