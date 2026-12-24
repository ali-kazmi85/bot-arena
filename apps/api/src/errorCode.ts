/**
 * What can safely be logged of an error: a code such as `ECONNREFUSED`, `28P01` or
 * `OAUTH_TIMEOUT`, of the error itself or of what caused it. Never the message, which can have an
 * address, a token or what a player sent.
 */
export function codeOf(error: unknown, otherwise = 'unknown'): string {
  for (let at = error; at instanceof Error; at = at.cause) {
    if ('code' in at && typeof at.code === 'string' && /^\w{1,60}$/.test(at.code)) return at.code;
  }
  return otherwise;
}
