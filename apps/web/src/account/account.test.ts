import { displayNameSchema, returnPathSchema, SIGN_IN_ERROR_PARAM } from '@bot-arena/contracts';
import { apiExamples } from '@bot-arena/contracts/fixtures';
import { describe, expect, it } from 'vitest';
import { displayNameProblem } from './displayName.ts';
import { takeSignInError } from './signInError.ts';
import { returnTo, signInLink } from './signInLink.ts';
import { AccountStore, FRESH_TIME, type Account } from './store.ts';

/** The same numbers every time. */
function randomFrom(seed: number) {
  let state = seed;
  return (below: number) => (state = (state * 48_271) % 2_147_483_647) % below;
}

describe('where to come back to', () => {
  const at = (address: string, state: unknown = null) => {
    const [pathname = '', query] = address.split('?');
    return returnTo({ pathname, search: query === undefined ? '' : `?${query}`, state });
  };

  it('is the screen the player is on', () => {
    for (const address of [
      '/',
      '/workshop',
      '/workshop?bot=hunter&editor=blocks',
      '/workshop?script=0123456789abcdef',
      '/replays/practice/0123456789abcdef',
      '/replays/ranked/00000000-0000-4000-8000-000000000064',
      '/replays?before=00000000-0000-4000-8000-000000000064',
      '/leaderboard?page=2',
    ]) {
      expect(at(address)).toBe(address);
    }
    expect(signInLink('/workshop?bot=hunter&editor=blocks')).toBe(
      '/api/auth/sign-in/google?returnTo=%2Fworkshop%3Fbot%3Dhunter%26editor%3Dblocks',
    );
  });

  it('is the script that a bot link opened, because the history entry stays behind', () => {
    const state = { script: '0123456789abcdef' };
    expect(at('/workshop?bot=hunter&editor=blocks', state)).toBe(
      '/workshop?script=0123456789abcdef',
    );
    expect(at('/', { bot: 'hunter' })).toBe('/');
    expect(at('/replays', state)).toBe('/replays');
  });

  it('is always something the server accepts', () => {
    const random = randomFrom(3);
    const pieces = ['/', '//', 'a', 'B', '7', '_', '-', '?', '&', '=', '.', '%2f', '\\', 'é', ':'];
    let kept = 0;
    for (let index = 0; index < 20_000; index += 1) {
      const rest = Array.from({ length: random(7) }, () => pieces[random(pieces.length)]);
      const address = `/${rest.join('')}`;
      const page = at(address);
      expect(returnPathSchema.safeParse(page).success, address).toBe(true);
      kept += Number(page === address && page !== '/');
    }
    expect(kept).toBeGreaterThan(500);
    expect(at(`/${'a'.repeat(199)}`)).toHaveLength(200);
    expect(at(`/${'a'.repeat(200)}`)).toBe('/');
    expect(at('/workshop', { script: '../x' })).toBe('/');
  });
});

describe('the reason in the address', () => {
  const take = (address: string) => {
    const seen: string[] = [];
    const page = {
      location: { href: `https://arena.example${address}` },
      history: {
        state: 'kept',
        replaceState: (state: unknown, _title: string, url: URL) => {
          expect(state).toBe('kept');
          seen.push(url.pathname + url.search);
        },
      },
    };
    return [takeSignInError(page as unknown as Window), ...seen];
  };

  it('is taken out, and nothing else', () => {
    expect(SIGN_IN_ERROR_PARAM).toBe('signInError');
    expect(take('/?signInError=cancelled')).toEqual(['cancelled', '/']);
    expect(take('/a?x=1&signInError=failed&y')).toEqual(['failed', '/a?x=1&y']);
    expect(take('/a?signInError=failed&signInError=x')).toEqual(['failed', '/a']);
    expect(take('/a?signInError=%3Cb%3E')).toEqual([null, '/a']);
    expect(take('/a?signInError')).toEqual([null, '/a']);
    expect(take('/a?signInErrors=failed')).toEqual([null]);
    expect(take('/')).toEqual([null]);
  });
});

it('finds a problem with exactly the names that the contract refuses', () => {
  const random = randomFrom(5);
  const pieces = ['a', 'Z', '0', '9', '_', '-', ' ', '.', 'é', '\n', 'ı'];
  let accepted = 0;
  for (let index = 0; index < 20_000; index += 1) {
    const length = random(24);
    const all = random(4) === 0 ? pieces.length : 6;
    const name = Array.from({ length }, () => pieces[random(all)]).join('');
    const isValid = displayNameSchema.safeParse(name).success;
    accepted += Number(isValid);
    expect(displayNameProblem(name) === null, JSON.stringify(name)).toBe(isValid);
  }
  expect(accepted).toBeGreaterThan(5_000);
});

describe('the account', () => {
  const [me] = apiExamples.getMe.success;
  if (!me) throw new Error('There is no example');
  const other = { ...me, name: 'kilovolt' };

  /** A page whose requests wait until the test answers them. */
  function openPage(cookie = 'bot-arena-signed-in=1') {
    const waiting: {
      path: string;
      answer: (status: number, body?: unknown, retryAfter?: number) => Promise<void>;
    }[] = [];
    const timers = new Map<() => void, number>();
    const page = {
      cookie,
      /** As in a browser that doesn't let a page change its cookies. */
      keepsCookie: false,
      isHidden: false,
      random: 0,
      time: 0,
      fetch: (path: string) =>
        new Promise<Response>((resolve, reject) => {
          waiting.push({
            path,
            answer: async (status, body = {}, retryAfter) => {
              const headers = { ...(retryAfter && { 'retry-after': String(retryAfter) }) };
              const text = status === 204 ? null : JSON.stringify(body);
              if (status === 0) reject(new TypeError('offline'));
              else resolve(new Response(text, { status, headers }));
              // The store may have to load the contracts first.
              await new Promise((done) => setTimeout(done, 50));
            },
          });
        }),
    };
    const store = new AccountStore({
      fetch: page.fetch,
      cookies: () => page.cookie,
      setCookie: (cookie) => {
        expect(cookie).toBe('bot-arena-signed-in=; Max-Age=0; Path=/; SameSite=Lax');
        if (!page.keepsCookie) page.cookie = '';
      },
      now: () => page.time,
      isHidden: () => page.isHidden,
      random: () => page.random,
      wait: (milliseconds, done) => {
        timers.set(done, page.time + milliseconds);
        return () => timers.delete(done);
      },
    });
    /** Lets time pass, and everything happen that waits for it. */
    const pass = (milliseconds: number) => {
      page.time += milliseconds;
      for (const [done, at] of timers) {
        if (at > page.time) continue;
        timers.delete(done);
        done();
      }
    };
    const seen: Account['kind'][] = [];
    store.subscribe(() => seen.push(store.getSnapshot().kind));
    const next = () => {
      const request = waiting.shift();
      if (!request) throw new Error('Nothing was asked');
      return request;
    };
    return { page, store, seen, waiting, next, timers, pass };
  }

  it('is nobody’s without the server’s cookie, and nothing is asked', async () => {
    for (const cookie of [
      '',
      'x=1',
      'bot-arena-signed-in=',
      'xbot-arena-signed-in=1',
      'a=bot-arena-signed-in=1',
    ]) {
      const { store, waiting } = openPage(cookie);
      await store.look();
      expect(store.getSnapshot()).toEqual({ kind: 'signed-out' });
      expect(waiting).toEqual([]);
    }
  });

  it('is asked for once at a time, and again after a minute', async () => {
    const { page, store, waiting, next } = openPage('a=1; bot-arena-signed-in=1; b=2');
    expect(store.getSnapshot()).toEqual({ kind: 'loading' });
    const looks = [store.look(), store.look()];
    expect(waiting).toHaveLength(1);
    const request = next();
    expect(request.path).toBe('/api/me');
    await request.answer(200, me);
    await Promise.all(looks);
    expect(store.getSnapshot()).toEqual({ kind: 'signed-in', me });

    page.time = FRESH_TIME - 1;
    await store.look();
    expect(waiting).toEqual([]);
    page.time = FRESH_TIME;
    const look = store.look();
    // What is known stays on the screen.
    expect(store.getSnapshot().kind).toBe('signed-in');
    await next().answer(200, other);
    await look;
    expect(store.getSnapshot()).toEqual({ kind: 'signed-in', me: other });
  });

  it('is gone from the screen at once when someone signed in again, and asked for anew', async () => {
    const { page, store, waiting, next } = openPage('bot-arena-signed-in=first');
    void store.look();
    await next().answer(200, me);
    // Nothing changed, so nothing is asked.
    await store.look();
    expect(waiting).toEqual([]);

    page.cookie = 'bot-arena-signed-in=second';
    void store.look();
    expect(store.getSnapshot()).toEqual({ kind: 'loading' });
    const late = next();
    // And once more, before the server answered.
    page.cookie = 'bot-arena-signed-in=third';
    void store.look();
    const last = next();
    await late.answer(200, me);
    expect(store.getSnapshot()).toEqual({ kind: 'loading' });
    await last.answer(200, other);
    expect(store.getSnapshot()).toEqual({ kind: 'signed-in', me: other });

    page.cookie = '';
    void store.look();
    expect(store.getSnapshot()).toEqual({ kind: 'signed-out' });
    expect(waiting).toEqual([]);
  });

  it('is asked for within the minute if something else doesn’t fit', async () => {
    const { store, next } = openPage();
    void store.look();
    await next().answer(200, me);
    void store.lookAgain();
    await next().answer(401, { error: 'signed-out' });
    expect(store.getSnapshot()).toEqual({ kind: 'signed-out', hasExpired: true });
  });

  it('stays when the server is down later, and ends when the server says so', async () => {
    const { page, store, next } = openPage();
    void store.look();
    await next().answer(200, me);
    for (const status of [0, 500, 503]) {
      page.time += FRESH_TIME;
      void store.look();
      await next().answer(status);
      expect(store.getSnapshot()).toEqual({ kind: 'signed-in', me });
    }
    // It asks again the next time, without waiting a minute.
    void store.look();
    await next().answer(401, { error: 'signed-out' });
    expect(store.getSnapshot()).toEqual({ kind: 'signed-out', hasExpired: true });
  });

  it('can’t be reached at first, or gets an answer that makes no sense', async () => {
    for (const [status, body] of [
      [0],
      [500],
      [404],
      [200, {}],
      [200, { ...me, email: 'x' }],
    ] as const) {
      const { store, seen, next } = openPage();
      void store.look();
      await next().answer(status, body);
      expect(seen).toEqual(['unavailable']);
      void store.look();
      await next().answer(200, me);
      expect(seen).toEqual(['unavailable', 'loading', 'signed-in']);
    }
  });

  describe('when the server gets too many requests', () => {
    const limited = [429, { error: 'rate-limited' }] as const;

    it('waits as long as it was asked to, and then goes on by itself', async () => {
      const { store, seen, waiting, next, timers, pass } = openPage();
      void store.look();
      await next().answer(...limited, 20);
      expect(store.getSnapshot()).toEqual({ kind: 'unavailable', retryAfter: 20 });
      // Coming back to the tab, or a button, doesn't ask sooner.
      pass(19_999);
      void store.look();
      void store.lookAgain();
      expect(waiting).toEqual([]);
      pass(1);
      expect(waiting).toHaveLength(1);
      await next().answer(...limited, 1);
      expect(store.getSnapshot()).toEqual({ kind: 'unavailable', retryAfter: 1 });
      // Less and less often, whatever it says.
      pass(1_999);
      expect(waiting).toEqual([]);
      pass(1);
      await next().answer(200, me);
      expect(store.getSnapshot()).toEqual({ kind: 'signed-in', me });
      // It never said that it was loading, which would have blinked.
      expect(seen).toEqual(['unavailable', 'unavailable', 'signed-in']);
      expect(timers.size).toBe(0);
    });

    it('a signed-in player stays signed in', async () => {
      const { store, seen, waiting, next, pass } = openPage();
      void store.look();
      await next().answer(200, me);
      pass(FRESH_TIME);
      void store.look();
      await next().answer(...limited, 60);
      expect(store.getSnapshot()).toEqual({ kind: 'signed-in', me });
      pass(59_999);
      void store.look();
      expect(waiting).toEqual([]);
      pass(1);
      await next().answer(200, other);
      expect(store.getSnapshot()).toEqual({ kind: 'signed-in', me: other });
      expect(new Set(seen)).toEqual(new Set(['signed-in']));
    });

    it('someone who signs in meanwhile comes after the wait, and nobody asks once signed out', async () => {
      const { page, store, waiting, next, pass, timers } = openPage('bot-arena-signed-in=first');
      void store.look();
      const early = next();
      page.cookie = 'bot-arena-signed-in=second';
      void store.look();
      await next().answer(...limited, 5);
      // About the one before, and it doesn't end the wait.
      await early.answer(200, me);
      expect(waiting).toEqual([]);
      pass(5_000);
      await next().answer(...limited, 5);
      page.cookie = 'bot-arena-signed-in=third';
      void store.look();
      expect(store.getSnapshot()).toEqual({ kind: 'loading' });
      expect(waiting).toEqual([]);
      pass(5_000);
      await next().answer(...limited, 5);
      page.cookie = '';
      pass(60_000);
      expect(store.getSnapshot()).toEqual({ kind: 'signed-out' });
      expect(waiting).toEqual([]);
      expect(timers.size).toBe(0);
    });

    it('and then can’t be reached, a button works again', async () => {
      const { store, next, pass } = openPage();
      void store.look();
      await next().answer(...limited, 5);
      pass(5_000);
      await next().answer(0);
      expect(store.getSnapshot()).toEqual({ kind: 'unavailable' });
      void store.look();
      await next().answer(200, me);
      expect(store.getSnapshot().kind).toBe('signed-in');
    });
  });

  it('ignores an answer from before the player signed out or changed the name', async () => {
    const { store, next, page } = openPage();
    void store.look();
    const old = next();
    const out = store.signOut();
    await next().answer(204);
    expect(await out).toBe(true);
    await old.answer(200, me);
    expect(store.getSnapshot()).toEqual({ kind: 'signed-out' });

    page.cookie = 'bot-arena-signed-in=2';
    void store.look();
    await next().answer(200, me);
    page.time += FRESH_TIME;
    void store.look();
    const stale = next();
    const naming = store.setName('kilovolt');
    await next().answer(200, other);
    expect(await naming).toBe('saved');
    await stale.answer(200, me);
    expect(store.getSnapshot()).toEqual({ kind: 'signed-in', me: other });
  });

  describe('when someone else signs in while the server is busy', () => {
    const FIRST = 'bot-arena-signed-in=first';
    const SECOND = 'bot-arena-signed-in=second';
    const names = { ...me, name: 'someone' };

    /** The first player is on the screen, and `act` is what they did last. */
    async function during<T>(act: (store: AccountStore) => Promise<T>, cookie = FIRST) {
      const opened = openPage(cookie);
      void opened.store.look();
      await opened.next().answer(200, me);
      const done = act(opened.store);
      return { ...opened, done, late: opened.next() };
    }

    it('a late answer about the first one never replaces the second', async () => {
      const answers = [
        [200, names],
        [200, { name: 1 }],
        [401, { error: 'signed-out' }],
        [409, { error: 'name-taken' }],
        [502, null],
        [0],
      ] as const;
      for (const [status, body] of answers) {
        for (const hasNoticed of [true, false]) {
          // A session from before the cookie had a random value is one like any other.
          for (const cookie of [FIRST, 'bot-arena-signed-in=1']) {
            const { page, store, waiting, next, done, late } = await during(
              (one) => one.setName('someone'),
              cookie,
            );
            page.cookie = SECOND;
            if (hasNoticed) void store.look();
            await late.answer(status, body);
            expect(await done).toBe(status === 401 ? 'signed-out' : 'other-player');
            expect(store.getSnapshot()).toEqual({ kind: 'loading' });
            expect(waiting).toHaveLength(1);
            await next().answer(200, other);
            expect(store.getSnapshot()).toEqual({ kind: 'signed-in', me: other });
          }
        }
      }
    });

    it('the same goes for signing out, and for asking who it is', async () => {
      for (const status of [204, 500, 0]) {
        const { page, store, next, done, late } = await during((one) => one.signOut());
        page.cookie = SECOND;
        await late.answer(status);
        expect(await done).toBe(true);
        await next().answer(200, other);
        expect(store.getSnapshot()).toEqual({ kind: 'signed-in', me: other });
      }
      // Nothing told this tab about the change.
      const { page, store, next, late } = await during((one) => one.lookAgain());
      page.cookie = SECOND;
      await late.answer(200, me);
      expect(store.getSnapshot()).toEqual({ kind: 'loading' });
      await next().answer(200, other);
      expect(store.getSnapshot()).toEqual({ kind: 'signed-in', me: other });
    });

    it('nothing is sent for the first one, and the second one isn’t renamed or signed out', async () => {
      for (const [cookie, result] of [
        [SECOND, 'other-player'],
        ['', 'signed-out'],
      ] as const) {
        const { page, store, next, waiting } = openPage(FIRST);
        void store.look();
        await next().answer(200, me);
        const isStill = store.hold();
        expect(isStill()).toBe(true);
        page.cookie = cookie;
        expect(isStill()).toBe(false);
        const paths = () => waiting.splice(0).map(({ path }) => path);
        const naming = store.setName('someone');
        expect(paths()).toEqual(cookie ? ['/api/me'] : []);
        expect(await naming).toBe(result);
        // Such as a dialog that was open the whole time, though the tab knows by now.
        const again = store.setName('someone', isStill);
        expect(paths()).toEqual([]);
        expect(await again).toBe(result);
      }
      const { page, store, next, waiting } = openPage(FIRST);
      void store.look();
      await next().answer(200, me);
      page.cookie = SECOND;
      const leaving = store.signOut();
      expect(waiting.map(({ path }) => path)).toEqual(['/api/me']);
      expect(await leaving).toBe(true);
    });

    it('the browser forgets a sign-in that is over, and never the one that came after it', async () => {
      const acts: [string, (store: AccountStore) => Promise<unknown>, number, unknown][] = [
        ['signing out', (one) => one.signOut(), 204, undefined],
        ['asking who it is', (one) => one.lookAgain(), 401, { error: 'signed-out' }],
        ['a new name', (one) => one.setName('someone'), 401, { error: 'signed-out' }],
      ];
      for (const [name, act, status, body] of acts) {
        const over = await during(act);
        await over.late.answer(status, body);
        await over.done;
        expect(over.page.cookie, name).toBe('');
        expect(over.store.getSnapshot().kind, name).toBe('signed-out');
        // The browser tells the page about the change, and the player comes back to the tab.
        const account = over.store.getSnapshot();
        await over.store.look();
        over.page.time += FRESH_TIME;
        await over.store.look();
        expect(over.store.getSnapshot(), name).toBe(account);
        expect(over.waiting, name).toEqual([]);

        for (const hasNoticed of [true, false]) {
          const { page, store, next, done, late } = await during(act);
          page.cookie = SECOND;
          if (hasNoticed) void store.look();
          await late.answer(status, body);
          expect(page.cookie, name).toBe(SECOND);
          await next().answer(200, other);
          await done;
          expect(page.cookie, name).toBe(SECOND);
          expect(store.getSnapshot(), name).toEqual({ kind: 'signed-in', me: other });
        }

        // It ended in another tab first.
        const gone = await during(act);
        gone.page.cookie = '';
        await gone.late.answer(status, body);
        await gone.done;
        expect(gone.store.getSnapshot(), name).toEqual({ kind: 'signed-out' });
      }
    });

    it('a browser that keeps the cookie isn’t asked about it in a loop', async () => {
      const { page, store, waiting, next } = openPage(FIRST);
      page.keepsCookie = true;
      void store.look();
      await next().answer(401, { error: 'signed-out' });
      expect(store.getSnapshot()).toEqual({ kind: 'signed-out', hasExpired: true });
      expect(waiting).toEqual([]);
    });
  });

  it('is still there if signing out fails', async () => {
    for (const status of [0, 500, 403]) {
      const { store, next } = openPage();
      void store.look();
      await next().answer(200, me);
      const out = store.signOut();
      await next().answer(status);
      expect(await out).toBe(false);
      expect(store.getSnapshot().kind).toBe('signed-in');
    }
  });

  it.each([
    // Such as a site whose settings are wrong for a while.
    [500, { error: 'internal' }],
    // A proxy's own answers.
    [401, undefined],
    [401, null],
    [401, 'Log in'],
    [401, { error: 'unauthorized' }],
    [200, 'Log in'],
  ])('is only gone if the API itself says so, and not after %s %j', async (status, body) => {
    const fresh = openPage();
    void fresh.store.look();
    await fresh.next().answer(status, body);
    expect(fresh.store.getSnapshot()).toEqual({ kind: 'unavailable' });
    expect(fresh.page.cookie).toBe('bot-arena-signed-in=1');

    const { page, store, next } = openPage();
    void store.look();
    await next().answer(200, me);
    void store.lookAgain();
    await next().answer(status, body);
    const naming = store.setName('someone');
    await next().answer(status, body);
    expect(await naming).toBe('failed');
    const leaving = store.signOut();
    await next().answer(status, body);
    expect(await leaving).toBe(false);
    expect(store.getSnapshot()).toEqual({ kind: 'signed-in', me });
    expect(page.cookie).toBe('bot-arena-signed-in=1');
  });

  it('is asked for anew after a lost sign-out, whatever an older answer says', async () => {
    for (const isOldFirst of [true, false]) {
      const { page, store, next } = openPage();
      void store.look();
      await next().answer(200, me);
      page.time += FRESH_TIME;
      let isKnown = false;
      void store.look().then(() => (isKnown = true));
      const old = next();
      const out = store.signOut();
      await next().answer(0);
      expect(await out).toBe(false);
      const fresh = next();
      if (isOldFirst) await old.answer(200, me);
      // Whoever waited for the older one has to wait for this one.
      expect(isKnown).toBe(false);
      await fresh.answer(401, { error: 'signed-out' });
      if (!isOldFirst) await old.answer(200, me);
      expect(store.getSnapshot()).toEqual({ kind: 'signed-out', hasExpired: true });
      expect(page.cookie).toBe('');
    }
  });

  it('is gone after all if only the answer to signing out got lost', async () => {
    for (const [status, asks] of [
      [0, true],
      [500, true],
      [403, false],
      [429, false],
    ] as const) {
      const { store, next, waiting } = openPage();
      void store.look();
      await next().answer(200, me);
      const out = store.signOut();
      await next().answer(status);
      expect(await out).toBe(false);
      expect(waiting).toHaveLength(asks ? 1 : 0);
      expect(store.getSignOutTrouble()).toBe(asks ? 'unknown' : 'failed');
      if (!asks) continue;
      await next().answer(401, { error: 'signed-out' });
      expect(store.getSnapshot()).toEqual({ kind: 'signed-out', hasExpired: true });
      expect(store.getSignOutTrouble()).toBeNull();
    }
  });

  describe('while it isn’t known whether signing out worked', () => {
    /** Signs out, but the answer gets lost, and so does the one to who it is. */
    async function openUnsure() {
      const opened = openPage();
      const { store, next } = opened;
      void store.look();
      await next().answer(200, me);
      const out = store.signOut();
      await next().answer(0);
      expect(await out).toBe(false);
      await next().answer(500, { error: 'internal' });
      expect(store.getSignOutTrouble()).toBe('unknown');
      expect(store.getSnapshot()).toEqual({ kind: 'signed-in', me });
      return opened;
    }

    it('asks again by itself, ever more slowly, until the server says that it did', async () => {
      const { page, store, next, waiting, pass, timers } = await openUnsure();
      expect([...timers.values()]).toEqual([5_000]);
      let pause = 5;
      for (const [random, seconds] of [
        ...[[0, 10] as const, [0, 20] as const, [0, 40] as const, [0, 60] as const],
        ...[[0, 60] as const, [0.5, 75] as const, [1, 90] as const],
      ]) {
        pass(pause * 1_000);
        page.random = random;
        await next().answer(0);
        expect([...timers.values()]).toEqual([page.time + seconds * 1_000]);
        pause = seconds;
      }
      pass(89_999);
      expect(waiting).toEqual([]);
      pass(1);
      expect(waiting.map(({ path }) => path)).toEqual(['/api/me']);
      await next().answer(401, { error: 'signed-out' });
      expect(store.getSnapshot()).toEqual({ kind: 'signed-out', hasExpired: true });
      expect(store.getSignOutTrouble()).toBeNull();
      expect(page.cookie).toBe('');
      expect(timers.size).toBe(0);
    });

    it('isn’t settled by “signed in”, because the server can still get to it', async () => {
      const { page, store, next, pass } = await openUnsure();
      for (const seconds of [5, 10, 20]) {
        pass(seconds * 1_000);
        await next().answer(200, me);
        expect(store.getSignOutTrouble()).toBe('unknown');
        expect(store.getSnapshot()).toEqual({ kind: 'signed-in', me });
      }
      pass(40_000);
      await next().answer(401, { error: 'signed-out' });
      expect(store.getSnapshot()).toEqual({ kind: 'signed-out', hasExpired: true });
      expect(page.cookie).toBe('');
    });

    it.each([429, 403, 0, 500])('isn’t settled by a later try that gets %s', async (status) => {
      const { store, next, pass, waiting } = await openUnsure();
      const seen: unknown[] = [];
      store.subscribe(() => seen.push(store.getSignOutTrouble()));
      const out = store.signOut();
      expect(store.getSignOutTrouble()).toBe('unknown');
      await next().answer(status, { error: 'rate-limited' });
      expect(await out).toBe(false);
      // A refusal isn't asked about at once.
      if (status === 0 || status === 500) await next().answer(200, me);
      expect(waiting).toEqual([]);
      pass(5_000);
      await next().answer(200, me);
      // The message stays there all the time, so it's only read out once.
      expect(new Set(seen)).toEqual(new Set(['unknown']));
      pass(10_000);
      await next().answer(401, { error: 'signed-out' });
      expect(store.getSnapshot()).toEqual({ kind: 'signed-out', hasExpired: true });
      expect(store.getSignOutTrouble()).toBeNull();
    });

    it('is settled by a later try that works', async () => {
      const { store, next, pass, waiting } = await openUnsure();
      const out = store.signOut();
      await next().answer(204);
      expect(await out).toBe(true);
      expect(store.getSignOutTrouble()).toBeNull();
      expect(store.getSnapshot()).toEqual({ kind: 'signed-out' });
      pass(1_000_000);
      expect(waiting).toEqual([]);
    });

    it('stops asking after some ten minutes, but not for a player who comes back', async () => {
      const { page, store, next, pass, timers, waiting } = await openUnsure();
      const start = page.time;
      let last = start;
      let asked = 0;
      while (page.time - start < 20 * 60_000) {
        pass(1_000);
        if (waiting.length === 0) continue;
        await next().answer(200, me);
        last = page.time;
        asked += 1;
      }
      expect(asked).toBe(11);
      expect(timers.size).toBe(0);
      expect((last - start) / 60_000).toBeGreaterThan(8);
      expect((last - start) / 60_000).toBeLessThan(12);
      expect(store.getSignOutTrouble()).toBe('unknown');
      for (const status of [200, 0]) {
        void store.look();
        await next().answer(status, me);
        expect(timers.size).toBe(0);
      }
      // Trying again starts over.
      const out = store.signOut();
      await next().answer(429);
      expect(await out).toBe(false);
      expect([...timers.values()]).toEqual([page.time + 5_000]);
    });

    it('asks nothing while the tab is hidden, and goes on when it’s shown', async () => {
      const { page, store, next, pass, waiting } = await openUnsure();
      page.isHidden = true;
      for (let index = 0; index < 50; index += 1) pass(30_000);
      expect(waiting).toEqual([]);
      page.isHidden = false;
      void store.look();
      await next().answer(500);
      pass(5_000);
      expect(waiting).toHaveLength(1);
    });

    it('leaves a refused first try alone: the player is still signed in', async () => {
      const { store, next, timers } = openPage();
      void store.look();
      await next().answer(200, me);
      for (const status of [429, 403]) {
        const out = store.signOut();
        expect(store.getSignOutTrouble()).toBeNull();
        await next().answer(status);
        expect(await out).toBe(false);
        expect(store.getSignOutTrouble()).toBe('failed');
        expect(timers.size).toBe(0);
      }
      void store.lookAgain();
      await next().answer(200, me);
      expect(store.getSignOutTrouble()).toBe('failed');
      // Now it isn't clear any more.
      const out = store.signOut();
      await next().answer(0);
      expect(await out).toBe(false);
      expect(store.getSignOutTrouble()).toBe('unknown');
    });

    it('asks no sooner than the server wants', async () => {
      const { next, pass, waiting } = await openUnsure();
      pass(10_000);
      await next().answer(429, { error: 'rate-limited' }, 50);
      pass(49_999);
      expect(waiting).toEqual([]);
      pass(1);
      expect(waiting).toHaveLength(1);
    });

    it('goes on after a change of the name, and stops for another sign-in', async () => {
      const { page, store, next, pass, waiting } = await openUnsure();
      pass(10_000);
      const asked = next();
      const naming = store.setName('nightshift');
      await next().answer(200, me);
      expect(await naming).toBe('saved');
      // From before the change, so it doesn't count.
      await asked.answer(200, me);
      expect(store.getSignOutTrouble()).toBe('unknown');
      pass(20_000);
      expect(waiting).toHaveLength(1);
      page.cookie = 'bot-arena-signed-in=2';
      void store.look();
      expect(store.getSignOutTrouble()).toBeNull();
      await next().answer(500);
      await next().answer(200, other);
      pass(1_000_000);
      expect(waiting).toEqual([]);
      expect(store.getSnapshot()).toEqual({ kind: 'signed-in', me: other });
    });
  });

  it('says why a name isn’t saved', async () => {
    for (const [status, body, result, kind] of [
      [409, { error: 'name-taken' }, 'name-taken', 'signed-in'],
      [409, { error: 'name-reserved' }, 'name-reserved', 'signed-in'],
      [400, { error: 'invalid-request', issues: [] }, 'invalid-request', 'signed-in'],
      [401, { error: 'signed-out' }, 'signed-out', 'signed-out'],
      [429, { error: 'rate-limited' }, 'rate-limited', 'signed-in'],
      [500, { error: 'internal' }, 'failed', 'signed-in'],
      [502, null, 'failed', 'signed-in'],
      [200, { name: 1 }, 'failed', 'signed-in'],
      [0, {}, 'failed', 'signed-in'],
    ] as const) {
      const { store, next } = openPage();
      void store.look();
      await next().answer(200, me);
      const naming = store.setName('nightshift');
      await next().answer(status, body);
      expect(await naming).toBe(result);
      expect(store.getSnapshot().kind).toBe(kind);
    }
  });
});
