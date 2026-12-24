import { returnPathSchema, SIGN_IN_ERROR_PARAM, signInQuerySchema } from '@bot-arena/contracts';
import type { SignInError } from '@bot-arena/contracts';

const isPage = (path: string) => !/^\/api(?:[/?]|$)/i.test(path);

/** The contract's path, but not one of the API, which isn't a page and could lead in circles. */
export const pageSchema = returnPathSchema.refine(isPage);

export const startQuerySchema = signInQuerySchema.extend({ returnTo: pageSchema.optional() });

/** Where to send the browser: `page` without an earlier try's error, and with this one's. */
export function returnAddress(page: string, error?: SignInError): string {
  const [path = '/', query = ''] = page.split('?');
  const kept = query
    .split('&')
    .filter((part) => part !== '' && part.split('=')[0] !== SIGN_IN_ERROR_PARAM);
  if (error) kept.push(`${SIGN_IN_ERROR_PARAM}=${error}`);
  return kept.length > 0 ? `${path}?${kept.join('&')}` : path;
}
