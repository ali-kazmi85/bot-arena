import { expect, it } from 'vitest';
import { portFromEnv } from '../scripts/port.ts';

it.each([
  [undefined, 4173],
  ['', 4173],
  ['1', 1],
  ['8080', 8080],
  ['65535', 65_535],
])('reads %j as %i', (value, port) => {
  expect(portFromEnv('WEB_PORT', 4173, { WEB_PORT: value })).toBe(port);
});

it.each(
  [
    ['0', '65536', '99999', '100000', '-1', '+80', '080', '80.5', '8e3', '0x50'],
    [
      ' ',
      ' 80',
      '80 ',
      '80\n',
      '80\r\n',
      'abc',
      '80a',
      '８０',
      'NaN',
      'Infinity',
      '80;ls',
      '../80',
    ],
  ].flat(),
)('rejects %j', (value) => {
  expect(() => portFromEnv('WEB_PORT', 4173, { WEB_PORT: value })).toThrow(
    `WEB_PORT must be a whole number from 1 to 65535, but it is "${value}".`,
  );
});
