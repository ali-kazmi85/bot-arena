import { builtInBots } from '@bot-arena/script/bots';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  noteSetup,
  readBotLinkState,
  readEditRequest,
  readWorkshopLink,
  scriptLink,
  stateAfterRun,
  workshopLink,
} from './workshopLink.ts';

const read = (search: string) => {
  const request = readWorkshopLink(new URLSearchParams(search));
  return 'bot' in request ? { ...request, bot: request.bot.id } : request;
};

describe('a link the app makes', () => {
  for (const { id } of builtInBots) {
    for (const editor of ['blocks', 'text'] as const) {
      it(`opens ${id} in ${editor}`, () => {
        const url = new URL(workshopLink(id, editor), 'http://localhost');
        expect(url.pathname).toBe('/workshop');
        expect(read(url.search)).toEqual({ kind: 'open', bot: id, editor });
      });
    }
  }
});

it.each([
  ['', { kind: 'list' }],
  ['?bot=&editor=blocks', { kind: 'list' }],
  ['?editor=text', { kind: 'list' }],
  ['?Bot=hunter&editor=text', { kind: 'list' }],
  ['?bot=Hunter&editor=text', { kind: 'unknown-bot' }],
  ['?bot=hunter%20&editor=text', { kind: 'unknown-bot' }],
  ['?bot=%20&editor=text', { kind: 'unknown-bot' }],
  ['?bot=constructor&editor=text', { kind: 'unknown-bot' }],
  ['?bot=__proto__&editor=text', { kind: 'unknown-bot' }],
  ['?bot=0&editor=text', { kind: 'unknown-bot' }],
  ['?bot=..%2Fhunter&editor=text', { kind: 'unknown-bot' }],
  ['?bot=%3Cscript%3E&editor=text', { kind: 'unknown-bot' }],
  ['?bot=%E2%98%83&editor=text', { kind: 'unknown-bot' }],
  ['?bot=%E0%A4%A&editor=text', { kind: 'unknown-bot' }],
  [`?bot=${'x'.repeat(100_000)}&editor=text`, { kind: 'unknown-bot' }],
  ['?bot=hunter', { kind: 'choose-editor', bot: 'hunter' }],
  ['?bot=hunter&editor=', { kind: 'choose-editor', bot: 'hunter' }],
  ['?bot=hunter&editor=Blocks', { kind: 'choose-editor', bot: 'hunter' }],
  ['?bot=hunter&editor=length', { kind: 'choose-editor', bot: 'hunter' }],
  ['?bot=hunter&editor=%E2%98%83', { kind: 'choose-editor', bot: 'hunter' }],
  ['?editor=text&bot=hunter&seed=8f3a2c', { kind: 'open', bot: 'hunter', editor: 'text' }],
  // The first of a repeated value counts.
  ['?bot=hunter&bot=sentry&editor=text&editor=x', { kind: 'open', bot: 'hunter', editor: 'text' }],
])('reads %.60s', (search, expected) => {
  expect(read(search)).toEqual(expected);
});

describe('a link to one of the player’s scripts', () => {
  it.each(['3f9a0c1b2d4e5f60', '', 'a b&bot=hunter', '../é🤖#?'])('keeps the ID %j', (id) => {
    const url = new URL(scriptLink(id), 'http://localhost');
    expect(url.pathname).toBe('/workshop');
    expect(read(url.search)).toEqual({ kind: 'script', id });
  });

  it('wins over a bot in the same address', () => {
    expect(read('?bot=hunter&editor=text&script=x')).toEqual({ kind: 'script', id: 'x' });
  });
});

it.each([
  [{ script: 'x' }, 'x'],
  [{ script: '' }, ''],
  [{ script: 1 }, null],
  [{ script: ['x'] }, null],
  [{ bot: 'hunter' }, null],
  [{}, null],
  [[], null],
  ['x', null],
  [null, null],
  [undefined, null],
])('reads the history entry %j', (state, id) => {
  expect(readBotLinkState(state)).toBe(id);
});

describe('what “Edit line N” asks for', () => {
  const edit = { node: 6, line: 3, column: 5, was: 'turn “é🤖” <b>', hasChanged: true };
  it('is read as it was written, and nothing else with it', () => {
    expect(readEditRequest({ edit: { ...edit, more: 1 }, script: 'x' })).toEqual(edit);
  });

  const wrong = [undefined, null, 0, -1, 1.5, NaN, Infinity, '', '3', [], {}];
  const states: unknown[] = [undefined, null, 'x', 7, [], {}, { script: 'x' }, { edit: null }];
  for (const key of Object.keys(edit)) {
    for (const value of wrong) {
      if (key === 'was' && typeof value === 'string') continue;
      states.push({ edit: { ...edit, [key]: value } });
    }
  }
  it.each(states)('is nothing in the history entry %j', (state) => {
    expect(readEditRequest(state)).toBeNull();
  });
});

it('after a run, the history entry keeps the script and the setup, but not the line to edit', () => {
  const practice = { seed: '8f3a2c', opponent: 'sentry' } as const;
  const edit = { node: 6, line: 3, column: 5, was: 'move', hasChanged: true };
  expect(stateAfterRun({ script: 'x', edit, practice: null }, practice)).toEqual({
    script: 'x',
    practice,
  });
  for (const state of [null, undefined, { edit }, 'x']) {
    expect(stateAfterRun(state, practice)).toEqual({ practice });
  }
});

describe('what the practice panel has', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const practice = { seed: '8f3a2c', opponent: 'sentry', typed: '' } as const;

  it.each([
    [
      { usr: { script: 'x', practice: null }, key: 'k', idx: 4 },
      { script: 'x', practice },
    ],
    [{ usr: null, key: 'k', idx: 4 }, { practice }],
    [{ key: 'k', idx: 4 }, { practice }],
  ])('is noted in the entry, which keeps the rest: %j', (state, usr) => {
    const history = { state, replaceState: vi.fn() };
    vi.stubGlobal('window', { history });
    noteSetup(practice);
    // Without an address, it stays as it is.
    expect(history.replaceState.mock.calls).toEqual([[{ usr, key: 'k', idx: 4 }, '']]);
  });

  it('is noted in an empty entry, and a browser that refuses is no error', () => {
    const replaceState = vi.fn(() => {
      throw new DOMException('Too many calls', 'SecurityError');
    });
    vi.stubGlobal('window', { history: { state: null, replaceState } });
    expect(() => {
      noteSetup(practice);
    }).not.toThrow();
    expect(replaceState.mock.calls).toEqual([[{ usr: { practice } }, '']]);
  });
});
