import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createAdaptorServer } from '@hono/node-server';
import { Hono } from 'hono';
import { vi } from 'vitest';
import { createFakeGoogle } from '../dev/fakeGoogle.ts';
import type { Answer } from '../dev/fakeGoogle.ts';
import { createApp } from '../src/app.ts';
import type { AppOptions } from '../src/app.ts';
import { postgres } from './database.ts';
import { baseDatabaseTest } from './databaseTest.ts';

export const SITE = 'https://arena.example';
export const CALLBACK = '/api/auth/callback/google';

/** Keeps cookies the way a browser does, for one site, and never follows a redirect by itself. */
export class Browser {
  /** Each cookie as `name=value`, by name, in the order they were set. */
  readonly cookies = new Map<string, string>();
  readonly #world: World;

  constructor(world: World) {
    this.#world = world;
  }

  async request(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (!headers.has('sec-fetch-site')) headers.set('sec-fetch-site', 'same-origin');
    headers.set('cookie', [...this.cookies].map((cookie) => cookie.join('=')).join('; '));
    const app = createApp(this.#world.options);
    const response = await app.request(SITE + path, { ...init, headers });
    for (const cookie of response.headers.getSetCookie()) {
      const [, name = '', value = ''] = /^([^=]+)=([^;]*)/.exec(cookie) ?? [];
      this.cookies.delete(name);
      if (!/; Max-Age=0(;|$)/.test(cookie)) this.cookies.set(name, value);
    }
    return response;
  }

  /** Presses the button, and returns the address at the fake Google it leads to. */
  async start(returnTo?: string): Promise<string> {
    const query = returnTo === undefined ? '' : `?returnTo=${encodeURIComponent(returnTo)}`;
    const response = await this.request(`/api/auth/sign-in/google${query}`);
    return response.headers.get('location') ?? '';
  }

  /** What the fake Google sends the browser back with, for an address from `start`. */
  answer(address: string, account: string, answer: Answer = 'normal'): string {
    const back = this.#world.google.answerTo(new URL(address).searchParams, account, answer);
    return CALLBACK + new URL(back).search;
  }

  /** Comes back from Google, which is a page load from another site. Returns where it leads. */
  async comeBack(path: string): Promise<string | null> {
    const response = await this.request(path, { headers: { 'sec-fetch-site': 'cross-site' } });
    return response.headers.get('location');
  }

  /** Throws if a normal answer signs nobody in, so that a test fails here and not later. */
  async signIn(account: string, answer: Answer = 'normal', returnTo?: string) {
    const failed = (status: string) =>
      new Error(`Signing in failed (${status}). ${this.#world.logged()}`);
    const address = await this.start(returnTo);
    if (!URL.canParse(address)) throw failed(`led to ${address || 'nowhere'}`);
    const response = await this.request(this.answer(address, account, answer), {
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    const place = response.headers.get('location');
    const isSignedIn = this.token !== undefined && !place?.includes('signInError=');
    if (answer === 'normal' && !isSignedIn) {
      throw failed(`${response.status}, back to ${place ?? 'nowhere'}`);
    }
    return place;
  }

  setName(name: unknown): Promise<Response> {
    return this.request('/api/me/name', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name }),
    });
  }

  signOut(): Promise<Response> {
    return this.request('/api/auth/sign-out', { method: 'POST' });
  }

  get token(): string | undefined {
    return this.cookies.get('__Host-bot-arena-session');
  }
}

export interface World {
  google: ReturnType<typeof createFakeGoogle>;
  /** The fake Google's server, to stop. */
  server: Server;
  /** Every request makes an app with these, as when each one gets a new function on a host. */
  options: AppOptions;
  /** The API's clock. Change it with `setTime`. */
  now: Date;
  browser: () => Browser;
  /** What the API would do after its responses. It only happens if a test calls it. */
  work: (() => Promise<void>)[];
  /** Everything that was logged. */
  logged: () => string;
  clearLog: () => void;
}

/** A `databaseTest` with a site that a fake Google signs players in to. */
export const signInTest = baseDatabaseTest
  .extend<{ world: World }>({
    world: async ({ database }, use) => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const root = new Hono();
      const server = createAdaptorServer({ fetch: root.fetch }) as Server;
      await once(server.listen(0, '127.0.0.1'), 'listening');
      const { port } = server.address() as AddressInfo;
      const google = createFakeGoogle(`http://127.0.0.1:${port}/fake`, [SITE]);
      root.route('/fake', google.app);
      const now = new Date();
      const world: World = {
        google,
        server,
        now,
        work: [],
        options: {
          database: { ...database, isReachable: () => Promise.resolve(true) },
          signIn: google.settingsFor(SITE),
          clock: () => now,
          background: (work) => {
            world.work.push(work);
          },
        },
        browser: () => new Browser(world),
        logged: () => log.mock.calls.flat().map(String).join('\n'),
        clearLog: () => log.mockClear(),
      };
      try {
        await use(world);
      } finally {
        log.mockRestore();
        if (server.listening) {
          server.closeAllConnections();
          await once(server.close(), 'close');
        }
      }
    },
  })
  .skipIf(postgres === undefined);
