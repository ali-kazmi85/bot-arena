const LOCAL_HOSTS = ['localhost', '127.0.0.1'];

/**
 * The address to connect to for a test or a command on a developer's machine, given the value of
 * DATABASE_URL. Throws unless it's a Postgres on this machine, without repeating any of it.
 *
 * Use what this returns, not the value itself: `pg` reads some malformed addresses differently.
 */
export function localAddress(value: string | undefined): string {
  if (!value) throw new Error('Set DATABASE_URL to a Postgres on localhost.');
  const url = URL.parse(value);
  // An option after "?", such as `host`, could lead to another server.
  const isLocal =
    url !== null &&
    /^postgres(ql)?:$/.test(url.protocol) &&
    LOCAL_HOSTS.includes(url.hostname) &&
    url.search === '' &&
    url.hash === '';
  if (!isLocal) {
    throw new Error(
      'DATABASE_URL is refused, because tests and local commands only use a database on this machine. It must be like postgres://user:password@localhost:5432/name, with localhost or 127.0.0.1 as the host and nothing after the name.',
    );
  }
  return url.href;
}
