import { builtInBots } from '@bot-arena/script/bots';
import { expect, it } from 'vitest';
import { readHomeState } from './homeState.ts';

it.each(builtInBots)('restores $id', ({ id }) => {
  expect(readHomeState({ bot: id })).toEqual({ bot: id });
});

it.each([
  [null],
  [undefined],
  ['sentry'],
  [0],
  [[]],
  [['sentry']],
  [{}],
  [{ bot: null }],
  [{ bot: '' }],
  [{ bot: 'Sentry' }],
  [{ bot: 'sentry ' }],
  [{ bot: 'nobody' }],
  [{ bot: 'constructor' }],
  [{ bot: 1 }],
  [{ bot: ['sentry'] }],
  [{ bot: { id: 'sentry' } }],
  [{ chosen: 'sentry' }],
])('starts with Hunter for %j', (state) => {
  expect(readHomeState(state)).toEqual({ bot: 'hunter' });
});
