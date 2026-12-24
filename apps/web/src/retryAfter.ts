/** How long the server asks to wait, in seconds, if it says so as a number. */
export function retryAfterOf(response: Response | null): number | undefined {
  const seconds = Number(response?.headers.get('retry-after') ?? NaN);
  return Number.isInteger(seconds) && seconds > 0 ? seconds : undefined;
}
