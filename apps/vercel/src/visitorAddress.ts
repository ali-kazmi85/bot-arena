import type { AppOptions } from '@bot-arena/api/app';

/**
 * The visitor's address, as Vercel gives it. Vercel overwrites `X-Forwarded-For` and doesn't pass on
 * what a client sent, "to prevent IP spoofing":
 * https://vercel.com/docs/headers/request-headers#x-forwarded-for
 *
 * So there is one address. If there are ever more, a client can only have written those before the
 * last one, so this never trusts any other.
 */
export const visitorAddress: NonNullable<AppOptions['addressOf']> = (c) =>
  c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim();
