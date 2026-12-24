import {
  submitRequestSchema,
  type ApiError,
  type EndpointName,
  type Me,
  type SubmitRequest,
  type Version,
} from '@bot-arena/contracts';
import { apiExamples } from '@bot-arena/contracts/fixtures';
import { builtInPrograms } from '@bot-arena/script';
import { describe, expect, it } from 'vitest';
import { randomFrom } from '../../../../packages/script/test/helpers.ts';
import type { Ask } from './api.ts';
import { submit, type Submission, type SubmitResult } from './submission.ts';

const PLAYER = '10000000-0000-4000-8000-000000000001';
const hunter: SubmitRequest = { botName: 'Hunter', script: builtInPrograms.hunter };
const sentry: SubmitRequest = { botName: 'Hunter', script: builtInPrograms.sentry };
const [justSubmitted] = apiExamples.submitVersion.success;
if (!justSubmitted) throw new Error('There is no example');

/** What a call does instead of what it should. */
type Trouble =
  /** The request never arrives. */
  | 'lost'
  /** The server does it, but the answer is lost. */
  | 'silent'
  | ApiError;

/** As much of the server as matters here: one ranking at a time, and no two versions the same. */
class FakeServer {
  readonly versions: Version[] = [];
  readonly calls: EndpointName[] = [];
  playerId = PLAYER;
  /** Changes with every sign-in, as the cookie does. */
  session = 1;
  /** Runs once the named call was answered, before the page has the answer. */
  after: Partial<Record<EndpointName, () => void>> = {};
  /** By the endpoint, for its next call. */
  troubles: Partial<Record<EndpointName, Trouble | undefined>> = {};

  store({ botName, script }: SubmitRequest): Version {
    const number = this.versions.length + 1;
    const id = `20000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
    const version = { ...justSubmitted, id, number, botName, script } as Version;
    this.versions.push(version);
    return version;
  }

  /** Ends the ranking that is under way. */
  finish(status: 'failed' = 'failed') {
    const last = this.versions.at(-1);
    if (last) last.ranking = { status, series: [] };
  }

  readonly ask: Ask = async (name, { id, body } = {}) => {
    this.calls.push(name);
    const trouble = this.troubles[name];
    this.troubles = { ...this.troubles, [name]: undefined };
    await Promise.resolve();
    const none = { refusal: { error: 'no-answer' } } as const;
    if (trouble === 'lost') return none;
    if (typeof trouble === 'object') return { refusal: trouble } as never;
    const answer = this.answer(name, id, body);
    this.after[name]?.();
    return trouble === 'silent' ? none : (answer as never);
  };

  private answer(name: EndpointName, id: string | undefined, body: unknown): unknown {
    const last = this.versions.at(-1);
    if (name === 'getMe') {
      const activeVersion = last && {
        id: last.id,
        number: last.number,
        botName: last.botName,
        status: last.ranking.status,
      };
      return {
        value: { id: this.playerId, name: 'x', activeVersion: activeVersion ?? null } as Me,
      };
    }
    if (name === 'getVersion') {
      const value = this.versions.find((version) => version.id === id);
      return value ? { value } : { refusal: { error: 'not-found' } };
    }
    if (last?.ranking.status === 'ranking') {
      return { refusal: { error: 'ranking-in-progress', versionId: last.id } };
    }
    return { value: this.store(submitRequestSchema.parse(body)) };
  }
}

/** A player at the screen, who presses the button as often as a test wants. */
function screenOf(server: FakeServer, request = hunter) {
  let past: Submission['past'] = null;
  let isRetry = false;
  return async (): Promise<SubmitResult> => {
    const { session } = server;
    const isStill = () => server.session === session;
    const result = await submit(server.ask, { playerId: PLAYER, isStill, request, past, isRetry });
    if (result.kind === 'same') past = result.id;
    if (result.kind === 'unknown') isRetry = true;
    return result;
  };
}

describe('submitting', () => {
  it('sends the script and leads to its version', async () => {
    const server = new FakeServer();
    expect(await screenOf(server)()).toEqual({ kind: 'submitted', id: server.versions[0]?.id });
    expect(server.versions).toMatchObject([hunter]);
    expect(server.calls).toEqual(['getMe', 'submitVersion']);
  });

  it('leads to the stored version after a lost answer, whether or not it’s still being ranked', async () => {
    for (const trouble of ['silent', { error: 'internal' }] as const) {
      for (const isFinished of [true, false]) {
        const server = new FakeServer();
        server.store(sentry);
        server.finish();
        const press = screenOf(server);
        server.troubles = { submitVersion: trouble };
        expect(await press()).toEqual({ kind: 'unknown' });
        // An error can come after the version was stored, too.
        if (trouble !== 'silent') server.store(hunter);
        if (isFinished) server.finish();
        expect(await press()).toEqual({ kind: 'submitted', id: server.versions[1]?.id });
        expect(server.versions).toHaveLength(2);
      }
    }
  });

  it('sends it again if the first try never arrived', async () => {
    const server = new FakeServer();
    server.store(sentry);
    server.finish();
    const press = screenOf(server);
    server.troubles = { submitVersion: 'lost' };
    expect(await press()).toEqual({ kind: 'unknown' });
    expect(await press()).toMatchObject({ kind: 'submitted' });
    expect(server.versions).toHaveLength(2);
  });

  it('asks before it submits the same again, and then does it', async () => {
    const server = new FakeServer();
    await screenOf(server)();
    server.finish();
    // As after a reload, in another tab or on another device.
    const press = screenOf(server);
    const [first] = server.versions;
    expect(await press()).toEqual({ kind: 'same', id: first?.id, number: 1 });
    expect(server.versions).toHaveLength(1);
    server.troubles = { submitVersion: 'silent' };
    expect(await press()).toEqual({ kind: 'unknown' });
    server.finish();
    expect(await press()).toEqual({ kind: 'submitted', id: server.versions[1]?.id });
    expect(server.versions).toHaveLength(2);
  });

  it('knows the same script by what is in it, and not by how it’s written', async () => {
    const reversed = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(reversed);
      if (typeof value !== 'object' || value === null) return value;
      const entries = Object.entries(value).map(([key, inner]) => [key, reversed(inner)]);
      return Object.fromEntries(entries.reverse()) as unknown;
    };
    const server = new FakeServer();
    server.store(reversed(hunter) as SubmitRequest);
    server.finish();
    expect(JSON.stringify(server.versions[0]?.script)).not.toBe(JSON.stringify(hunter.script));
    expect(await screenOf(server)()).toMatchObject({ kind: 'same' });
    const renamed = { ...hunter, botName: 'Hunter 2' };
    expect(await screenOf(server, renamed)()).toMatchObject({ kind: 'submitted' });
  });

  it('leads to a run that is under way: at once if it’s this script, and with a link if not', async () => {
    const server = new FakeServer();
    const { id } = server.store(hunter);
    expect(await screenOf(server)()).toEqual({ kind: 'submitted', id });
    for (const other of [sentry, { ...hunter, botName: 'Other' }]) {
      expect(await screenOf(server, other)()).toEqual({ kind: 'in-progress', id });
    }
    expect(server.versions).toHaveLength(1);

    // Another tab was a moment earlier.
    const quick = new FakeServer();
    const press = screenOf(quick);
    const pressed = press();
    const stored = quick.store(hunter);
    quick.troubles = {};
    expect(await pressed).toEqual({ kind: 'submitted', id: stored.id });
    expect(quick.versions).toHaveLength(1);
  });

  it('submits nothing for anyone but the player on the screen', async () => {
    const server = new FakeServer();
    server.playerId = '10000000-0000-4000-8000-000000000002';
    expect(await screenOf(server)()).toEqual({ kind: 'other-player' });
    expect(server.calls).toEqual(['getMe']);
  });

  it('sends nothing once someone else signed in, even after the first answer', async () => {
    // The active version has another script, so that it's asked for before anything is sent.
    for (const [name, calls] of [
      ['getMe', ['getMe', 'getVersion']],
      ['getVersion', ['getMe', 'getVersion']],
    ] as const) {
      for (const playerId of ['10000000-0000-4000-8000-000000000002', PLAYER]) {
        const server = new FakeServer();
        server.store(sentry);
        server.finish();
        server.after = { [name]: () => Object.assign(server, { playerId, session: 2 }) };
        expect(await screenOf(server)(), name).toEqual({ kind: 'other-player' });
        expect(server.calls).toEqual(calls);
        expect(server.versions).toHaveLength(1);
      }
    }
    // Without an active version, nothing else is asked in between.
    const server = new FakeServer();
    server.after = { getMe: () => (server.session = 2) };
    expect(await screenOf(server)()).toEqual({ kind: 'other-player' });
    expect(server.calls).toEqual(['getMe']);
  });

  it('says nothing of the player’s version if someone else signed in meanwhile', async () => {
    const change = (server: FakeServer) => () => (server.session = 2);
    // The same script, ranked already.
    const same = new FakeServer();
    same.store(hunter);
    same.finish();
    same.after = { getVersion: change(same) };
    expect(await screenOf(same)()).toEqual({ kind: 'other-player' });
    // Another one, under way.
    const busy = new FakeServer();
    busy.store({ ...sentry, botName: 'Other' });
    busy.after = { submitVersion: change(busy) };
    expect(await screenOf(busy)()).toEqual({ kind: 'other-player' });
    // While it was on its way. Nobody can tell whose it is by now.
    const late = new FakeServer();
    late.after = { submitVersion: change(late) };
    expect(await screenOf(late)()).toEqual({ kind: 'unsure' });
    const lost = new FakeServer();
    lost.after = { submitVersion: change(lost) };
    lost.troubles = { submitVersion: 'silent' };
    expect(await screenOf(lost)()).toEqual({ kind: 'unsure' });
  });

  it.each<[EndpointName, Trouble, SubmitResult]>([
    ['getMe', 'lost', { kind: 'not-sent' }],
    ['getMe', { error: 'internal' }, { kind: 'not-sent' }],
    ['getMe', { error: 'signed-out' }, { kind: 'signed-out' }],
    ['getVersion', 'lost', { kind: 'not-sent' }],
    ['getVersion', { error: 'signed-out' }, { kind: 'signed-out' }],
    ['submitVersion', 'lost', { kind: 'unknown' }],
    ['submitVersion', { error: 'internal' }, { kind: 'unknown' }],
    ['submitVersion', { error: 'signed-out' }, { kind: 'signed-out' }],
    ['submitVersion', { error: 'invalid-json' }, { kind: 'refused' }],
    ['submitVersion', { error: 'body-too-large' }, { kind: 'refused' }],
    ['submitVersion', { error: 'cross-site' }, { kind: 'refused' }],
    [
      'submitVersion',
      { error: 'daily-limit', resetsAt: '2026-12-25T00:00:00.000Z' },
      { kind: 'daily-limit', resetsAt: '2026-12-25T00:00:00.000Z' },
    ],
    ['submitVersion', { error: 'rate-limited' }, { kind: 'rate-limited', retryAfter: undefined }],
  ])('says what went wrong: %s, %o', async (name, trouble, expected) => {
    const server = new FakeServer();
    server.store(sentry);
    server.finish();
    server.troubles = { [name]: trouble };
    expect(await screenOf(server)()).toEqual(expected);
    expect(server.versions).toHaveLength(1);
  });

  it('stores one version for each decision of the player, whatever gets lost on the way', async () => {
    const random = randomFrom(34);
    const troubles = [undefined, undefined, 'lost', 'silent'] as const;
    let retried = 0;
    for (let run = 0; run < 2_000; run += 1) {
      const server = new FakeServer();
      if (random(2) === 0) {
        server.store(random(2) === 0 ? sentry : hunter);
        server.finish();
      }
      const before = server.versions.length;
      const press = screenOf(server);
      let result: SubmitResult;
      let tries = 0;
      do {
        // Most of what goes wrong does so for a while, and then no more.
        const trouble = () => (tries < 6 ? troubles[random(4)] : undefined);
        server.troubles = {
          getMe: trouble(),
          getVersion: trouble(),
          submitVersion: trouble(),
        };
        result = await press();
        tries += 1;
        // The ranking can end at any moment.
        if (random(2) === 0) server.finish();
      } while (result.kind !== 'submitted');
      retried += Number(tries > 1);
      expect(server.versions, `run ${run}`).toHaveLength(before + 1);
      expect(server.versions.at(-1)).toMatchObject({ id: result.id, ...hunter });
    }
    expect(retried).toBeGreaterThan(500);
  });
});
