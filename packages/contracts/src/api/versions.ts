import { z } from 'zod';
import { programSchema } from '../ast.ts';
import {
  botNameSchema,
  idSchema,
  outcomeSchema,
  rankSchema,
  ratingSchema,
  versionNumberSchema,
} from './fields.ts';
import { playerSchema } from './players.ts';

// Everything here goes only to the version's owner.

export const MAX_VERSIONS_PER_DAY = 10;
export const MAX_OPPONENTS = 5;
export const MATCHES_PER_SERIES = 10;
export const STARTING_RATING = 1200;
/** Also the most that one series can change a rating by. */
export const K_FACTOR = 32;

const MAX_MATCHES = MAX_OPPONENTS * MATCHES_PER_SERIES;

/** The server takes the script and works out everything else, so there is no field for a result. */
export const submitRequestSchema = z.strictObject({
  botName: botNameSchema,
  script: programSchema,
});
export type SubmitRequest = z.infer<typeof submitRequestSchema>;

/** A finished series of matches against one opponent, from the owner's side. */
export const seriesSchema = z
  .strictObject({
    opponent: playerSchema,
    /** Before the series. */
    opponentRating: ratingSchema,
    /** In the order they were played. */
    matches: z
      .array(
        z
          .strictObject({
            id: idSchema,
            outcome: outcomeSchema,
            /** Only there if the winner won because it took more energy. */
            byEnergy: z.literal(true).optional(),
          })
          .refine(({ outcome, byEnergy }) => !(byEnergy && outcome === 'draw'), {
            path: ['byEnergy'],
            error: 'Energy can’t have decided a draw.',
          }),
      )
      .length(MATCHES_PER_SERIES),
    /** 1 for a win and 0.5 for a draw. */
    points: z.number().min(0).max(MATCHES_PER_SERIES).multipleOf(0.5),
    /** What the series did to the owner's rating, to one decimal. */
    ratingChange: z.number().min(-K_FACTOR).max(K_FACTOR).multipleOf(0.1),
  })
  .superRefine(({ matches, points }, context) => {
    const expected = count(matches, 'win') + count(matches, 'draw') / 2;
    if (points === expected) return;
    const message = `These matches are worth ${expected} points, not ${points}.`;
    context.addIssue({ code: 'custom', path: ['points'], message });
  });
export type Series = z.infer<typeof seriesSchema>;

const count = (matches: { outcome: string }[], outcome: string) =>
  matches.filter((match) => match.outcome === outcome).length;

/** A series that was counted twice would repeat its opponent and its matches. */
const seriesList = (min: number) =>
  z
    .array(seriesSchema)
    .min(min)
    .max(MAX_OPPONENTS)
    .superRefine((all, context) => {
      const opponents = new Set(all.map(({ opponent }) => opponent.id));
      if (opponents.size < all.length) {
        context.addIssue({ code: 'custom', message: 'Each series must have its own opponent.' });
      }
      const ids = all.flatMap(({ matches }) => matches.map(({ id }) => id));
      if (new Set(ids).size < ids.length) {
        context.addIssue({ code: 'custom', message: 'Each match can be listed only once.' });
      }
    });

/** Each series counts as soon as it finishes, so a failed run keeps the ones it finished. */
export const rankingSchema = z.discriminatedUnion('status', [
  z
    .strictObject({
      status: z.literal('ranking'),
      /** Includes the matches of series that haven't finished. */
      matchesPlayed: z.int().min(0).max(MAX_MATCHES),
      /** `null` until the opponents are chosen, and so before any match. */
      matchesTotal: z.int().min(1).max(MAX_MATCHES).multipleOf(MATCHES_PER_SERIES).nullable(),
      /** Those finished so far. */
      series: seriesList(0),
    })
    .superRefine(({ matchesPlayed, matchesTotal, series }, context) => {
      const least = series.length * MATCHES_PER_SERIES;
      const most = matchesTotal ?? 0;
      if (matchesPlayed >= least && matchesPlayed <= most) return;
      const message = `Between ${least} and ${most} matches can have been played, not ${matchesPlayed}.`;
      context.addIssue({ code: 'custom', path: ['matchesPlayed'], message });
    }),
  z
    .strictObject({
      status: z.literal('ranked'),
      matchesPlayed: z.int().min(1).max(MAX_MATCHES),
      matchesWon: z.int().min(0).max(MAX_MATCHES),
      ratingBefore: ratingSchema,
      /**
       * When the run finished. It can differ from `ratingBefore` plus the changes, because other
       * players' runs can also change this rating in the meantime.
       */
      ratingAfter: ratingSchema,
      /** The player's place when the run finished. */
      rank: rankSchema,
      series: seriesList(1),
    })
    .superRefine(({ matchesPlayed, matchesWon, series }, context) => {
      const matches = series.flatMap((one) => one.matches);
      if (matchesPlayed !== matches.length) {
        const message = `The series have ${matches.length} matches, not ${matchesPlayed}.`;
        context.addIssue({ code: 'custom', path: ['matchesPlayed'], message });
      }
      const won = count(matches, 'win');
      if (matchesWon !== won) {
        const message = `The series have ${won} wins, not ${matchesWon}.`;
        context.addIssue({ code: 'custom', path: ['matchesWon'], message });
      }
    }),
  z.strictObject({ status: z.literal('failed'), series: seriesList(0) }),
]);
export type Ranking = z.infer<typeof rankingSchema>;

export const versionSchema = z.strictObject({
  id: idSchema,
  number: versionNumberSchema,
  botName: botNameSchema,
  /** Whether this is the player's active bot, which is always their latest version. */
  active: z.boolean(),
  script: programSchema,
  ranking: rankingSchema,
});
export type Version = z.infer<typeof versionSchema>;

/** Enough to link to the player's active bot and to show that it's being ranked. */
export const activeVersionSchema = z.strictObject({
  id: idSchema,
  number: versionNumberSchema,
  botName: botNameSchema,
  status: z.enum(['ranking', 'ranked', 'failed']),
});
