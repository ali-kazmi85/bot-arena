import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { connect as connectTo, createServer } from 'node:net';
import type { AddressInfo, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TLSSocket } from 'node:tls';
import { Client } from 'pg';
import { onTestFinished, vi } from 'vitest';

export interface Certificate {
  key: string;
  cert: string;
  /** For `sslrootcert`, to trust it. */
  path: string;
  remove: () => void;
}

/** A new certificate that only itself vouches for, for `name`, such as `IP:127.0.0.1`. */
export function certificateFor(name: string): Certificate {
  const folder = mkdtempSync(join(tmpdir(), 'bot-arena-certificate-'));
  const [key, path] = [join(folder, 'key.pem'), join(folder, 'cert.pem')];
  execFileSync(
    'openssl',
    [
      ...['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=test'],
      ...['-addext', `subjectAltName=${name}`, '-keyout', key, '-out', path],
    ],
    { stdio: 'pipe' },
  );
  return {
    key: readFileSync(key, 'utf8'),
    cert: readFileSync(path, 'utf8'),
    path,
    remove: () => {
      rmSync(folder, { recursive: true, force: true });
    },
  };
}

interface ProxyOptions {
  /**
   * Looks at everything the client sends. After the first `true`, that part still arrives, but
   * nothing else does, in either direction. Both connections stay open, and the server isn't told
   * when the client closes its own, as with a network that is gone.
   */
  silentFrom?: (data: Buffer) => boolean;
  /** How long to keep what a client sends first, in milliseconds, like a database that wakes up. */
  wakesIn?: number;
  /** Loses every request to cancel a query, so that Postgres goes on with it. */
  losesCancels?: boolean;
  /** Lets clients ask for an encrypted connection, and answers with this. */
  certificate?: Certificate;
}

/**
 * Gives up on each commit over this proxy after so many milliseconds, and on nothing else, until the
 * test ends or calls what it returns. A limit for every query could end another one on a busy machine.
 */
export function hurryCommits({ port }: Pick<URL, 'port'>, milliseconds: number): () => void {
  const { query } = Client.prototype as { query: (...given: unknown[]) => unknown };
  const spy = vi.spyOn(Client.prototype, 'query').mockImplementation(function (
    this: Client,
    ...given: unknown[]
  ) {
    const isHurried = given[0] === 'commit' && this.port === Number(port);
    if (isHurried) given[0] = { text: 'commit', query_timeout: milliseconds };
    return query.apply(this, given);
  });
  const stop = () => {
    spy.mockRestore();
  };
  onTestFinished(stop);
  return stop;
}

/** Whether this is a request to cancel a query, which has a connection of its own. */
const isCancel = (data: Buffer) => data.length === 16 && data.readInt32BE(4) === 80_877_102;

/** Runs `use` with the address of a database at `url` that is reached through a proxy. */
export async function withProxy(
  url: string,
  { silentFrom = () => false, wakesIn = 0, losesCancels = false, certificate }: ProxyOptions,
  use: (url: URL, received: () => string) => Promise<void>,
): Promise<void> {
  const target = new URL(url);
  const sockets = new Set<Socket>();
  const keep = (socket: Socket) => {
    sockets.add(socket);
    socket.on('error', () => undefined);
  };
  let received = '';

  const join = (client: Socket) => {
    const server = connectTo(Number(target.port || 5432), target.hostname);
    keep(server);
    let silent = false;
    let ready = Promise.resolve();
    if (wakesIn > 0) ready = new Promise((done) => setTimeout(done, wakesIn));
    client.on('data', (data) => {
      if (silent || (losesCancels && isCancel(data))) return;
      silent = silentFrom(data);
      received += data.toString('latin1');
      void ready.then(() => server.write(data));
    });
    server.on('data', (data) => {
      if (!silent) client.write(data);
    });
    for (const event of ['end', 'close']) {
      client.on(event, () => {
        if (!silent) server.destroy();
      });
    }
    server.on('close', () => {
      if (!silent) client.destroy();
    });
  };

  // Half open, or a client that says goodbye would be told that the proxy heard it.
  const proxy = createServer({ allowHalfOpen: true }, (socket) => {
    keep(socket);
    if (!certificate) {
      join(socket);
      return;
    }
    // The client asks whether it can encrypt, and starts once it gets an `S`.
    socket.once('data', () => {
      const { key, cert } = certificate;
      const encrypted = new TLSSocket(socket, { isServer: true, key, cert });
      keep(encrypted);
      join(encrypted);
      socket.write('S');
    });
  });
  await once(proxy.listen(0, '127.0.0.1'), 'listening');
  try {
    const address = new URL(url);
    address.hostname = '127.0.0.1';
    address.port = String((proxy.address() as AddressInfo).port);
    await use(address, () => received);
  } finally {
    for (const socket of sockets) socket.destroy();
    await once(proxy.close(), 'close');
  }
}
