// Serves a production build on this machine, following the routing rules in its config.json the
// way Vercel's documentation describes them. For tests and for looking at a build, not for hosting.
import { once } from 'node:events';
import { globSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, RequestListener, Server } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { localAddress } from '@bot-arena/api/local-address';
import { portFromEnv } from '../../../scripts/port.ts';
import type { Route } from './output.ts';

const types: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.cur': 'image/x-icon',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

const sendFile =
  (path: string): RequestListener =>
  (_request, response) => {
    response.setHeader('content-type', types[extname(path)] ?? 'application/octet-stream');
    response.end(readFileSync(path));
  };

const sendStatus =
  (status: number): RequestListener =>
  (_request, response) => {
    response.writeHead(status, { 'content-type': 'text/plain' }).end(String(status));
  };

/** Everything the build can answer with, by its address. */
async function readBuild(folder: string): Promise<Map<string, RequestListener>> {
  const found = new Map<string, RequestListener>();
  const files = join(folder, 'static');
  for (const file of globSync('**/*', { cwd: files })) {
    if (statSync(join(files, file)).isDirectory()) continue;
    found.set(`/${file}`, sendFile(join(files, file)));
  }
  const index = found.get('/index.html');
  if (index) found.set('/', index);

  const functions = join(folder, 'functions');
  for (const name of globSync('**/*.func', { cwd: functions })) {
    const { handler } = readJson(join(functions, name, '.vc-config.json')) as { handler: string };
    const url = pathToFileURL(join(functions, name, handler)).href;
    const module = (await import(url)) as { default: RequestListener };
    found.set(`/${name.replace(/\.func$/, '')}`, module.default);
  }
  return found;
}

function answerFor(path: string, routes: Route[], found: Map<string, RequestListener>) {
  for (const route of routes) {
    if ('handle' in route) {
      const file = found.get(path);
      if (file) return file;
    } else if (new RegExp(route.src, 'i').test(path)) {
      if (route.status !== undefined) return sendStatus(route.status);
      return found.get(route.dest ?? path) ?? sendStatus(404);
    }
  }
  return sendStatus(404);
}

/** Writes the visitor's address over whatever the client sent, as Vercel does. */
function setVisitor(request: IncomingMessage): void {
  const name = 'x-forwarded-for';
  const address = request.socket.remoteAddress ?? '';
  const { rawHeaders } = request;
  const others = rawHeaders.filter(
    (_, index) => rawHeaders[index - (index % 2)]?.toLowerCase() !== name,
  );
  request.rawHeaders = [...others, name, address];
  request.headers[name] = address;
}

/** Port 0 picks a free one. */
export async function serveBuild(folder: string, port: number): Promise<Server> {
  const { routes } = readJson(join(folder, 'config.json')) as { routes: Route[] };
  const found = await readBuild(folder);
  const server = createServer((request, response) => {
    const path = (request.url ?? '/').replace(/\?.*$/, '');
    const answer = answerFor(path, routes, found);
    setVisitor(request);
    answer(request, response);
  });
  await once(server.listen(port, '127.0.0.1'), 'listening');
  return server;
}

if (import.meta.main) {
  const port = portFromEnv('WEB_PORT', 4173);
  const folder = process.argv[2] ?? resolve(import.meta.dirname, '../../../.vercel/output');
  // The API in the build accepts any database, because that is what production needs.
  const url = process.env['DATABASE_URL'];
  if (url) process.env['DATABASE_URL'] = localAddress(url);
  await serveBuild(resolve(folder), port);
  console.log(`The production build is on http://127.0.0.1:${port}`);
}
