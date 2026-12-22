import { describe, expect, it } from 'vitest';
import { builtInBots } from '../../bots/builtInBots.ts';
import { readWorkshopLink, workshopLink } from './workshopLink.ts';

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
  ['', { kind: 'choose-bot', unknown: false }],
  ['?bot=&editor=blocks', { kind: 'choose-bot', unknown: false }],
  ['?editor=text', { kind: 'choose-bot', unknown: false }],
  ['?Bot=hunter&editor=text', { kind: 'choose-bot', unknown: false }],
  ['?bot=Hunter&editor=text', { kind: 'choose-bot', unknown: true }],
  ['?bot=hunter%20&editor=text', { kind: 'choose-bot', unknown: true }],
  ['?bot=%20&editor=text', { kind: 'choose-bot', unknown: true }],
  ['?bot=constructor&editor=text', { kind: 'choose-bot', unknown: true }],
  ['?bot=__proto__&editor=text', { kind: 'choose-bot', unknown: true }],
  ['?bot=0&editor=text', { kind: 'choose-bot', unknown: true }],
  ['?bot=..%2Fhunter&editor=text', { kind: 'choose-bot', unknown: true }],
  ['?bot=%3Cscript%3E&editor=text', { kind: 'choose-bot', unknown: true }],
  ['?bot=%E2%98%83&editor=text', { kind: 'choose-bot', unknown: true }],
  ['?bot=%E0%A4%A&editor=text', { kind: 'choose-bot', unknown: true }],
  [`?bot=${'x'.repeat(100_000)}&editor=text`, { kind: 'choose-bot', unknown: true }],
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
