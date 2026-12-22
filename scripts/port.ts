/** A port from the environment, or `fallback` when the variable is unset or empty. */
export function portFromEnv(name: string, fallback: number, env = process.env): number {
  const value = env[name];
  if (value === undefined || value === '') return fallback;
  const port = /^[1-9]\d{0,4}$/.test(value) ? Number(value) : NaN;
  if (!(port <= 65_535)) {
    throw new Error(`${name} must be a whole number from 1 to 65535, but it is "${value}".`);
  }
  return port;
}
