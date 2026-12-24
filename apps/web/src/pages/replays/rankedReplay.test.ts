import type { BotId, MatchTrace, Player } from '@bot-arena/contracts';
import { arena1 } from '@bot-arena/contracts';
import { playMatch } from '@bot-arena/engine';
import { builtInPrograms } from '@bot-arena/script';
import { expect, it } from 'vitest';
import { openReplay } from '../../replay/openReplay.ts';
import { botsToAskFor, castOf, extrasOf, sideOf, submittedBy } from './rankedReplay.ts';

const player = (id: string, name = id, builtIn = false): Player => ({ id, name, builtIn });
const [me, other, sentry] = [player('me'), player('other'), player('s', 'Sentry', true)];

const versions = { A: builtInPrograms.hunter, B: builtInPrograms.sentry };
const { log, traces } = playMatch({ map: arena1, seed: '000004', scripts: versions });
const own = (bot: BotId): MatchTrace => ({
  ...{ builtIn: false, versionId: 'v', versionNumber: 2, botName: 'Secret' },
  ...{ script: versions[bot], trace: traces[bot] },
});
/** What a server would send that gave everything to everyone. */
const everything = { A: own('A'), B: own('B') };

it.each<[string, Player, Player, string | null, BotId | undefined, BotId[]]>([
  ['a visitor', me, other, null, undefined, []],
  ['someone else', me, other, 'third', undefined, []],
  ['the first player', me, other, 'me', 'A', ['A']],
  ['the second player', me, other, 'other', 'B', ['B']],
  ['a visitor, with a built-in bot', me, sentry, null, undefined, ['B']],
  ['someone else, with a built-in bot', sentry, me, 'third', undefined, ['A']],
  ['a player against a built-in bot', me, sentry, 'me', 'A', ['A', 'B']],
  ['the same from the other side', sentry, me, 'me', 'B', ['A', 'B']],
  // The database allows neither of these.
  ['a player against themselves', me, me, 'me', 'A', ['A']],
  ['the ID of a built-in bot', sentry, other, 's', undefined, ['A']],
])('asks for and shows only what %s may see', (_, A, B, viewer, you, bots) => {
  const players = { A, B };
  expect(viewer === null ? undefined : sideOf(players, viewer)).toBe(you);
  const cast = castOf(players, you);
  expect(cast.names).toEqual({ A: A.name, B: B.name });
  expect(botsToAskFor(cast)).toEqual(bots);

  // Even if the server sent all of it.
  const extras = extrasOf(cast, everything);
  const { replay } = openReplay(log, extras);
  const shown = Object.keys(replay?.scripts ?? {});
  // Bot A isn't the built-in Sentry here, whatever it's called, so nothing of it is shown.
  expect(shown).toEqual(bots.filter((bot) => bot === you || bot === 'B'));
  expect(Object.keys(replay?.traces ?? {})).toEqual(shown);
  expect(submittedBy(cast, everything)).toEqual(you ? everything[you] : null);
  expect(JSON.stringify(cast)).not.toContain('Secret');
});

it('takes a built-in bot’s answer for nobody’s own', () => {
  const cast = castOf({ A: me, B: other }, 'A');
  const wrong: MatchTrace = {
    ...{ builtIn: true, name: 'Hunter' },
    ...{ script: versions.A, trace: traces.A },
  };
  expect(submittedBy(cast, { A: wrong })).toBeNull();
  expect(openReplay(log, extrasOf(cast, { A: wrong })).replay?.scripts).toEqual({});
});

it('knows no built-in bot by a name that the game doesn’t have', () => {
  const cast = castOf({ A: me, B: player('x', 'Retired', true) }, undefined);
  expect(cast.builtIn).toEqual({});
  expect(botsToAskFor(cast)).toEqual([]);
});
