import { VISITOR_LIMITS } from '../src/visitors.ts';

/**
 * Asks a server two times more than a visitor may in a minute, with another made-up address each
 * time, in every header that is used for one. Returns the statuses in order.
 */
export async function askFromMadeUpAddresses(server: string): Promise<number[]> {
  const statuses: number[] = [];
  for (let index = 0; index < VISITOR_LIMITS.perMinute + 2; index += 1) {
    const address = `198.51.${index >> 8}.${index & 255}`;
    const response = await fetch(`${server}/api/nope`, {
      headers: {
        'x-forwarded-for': index % 2 === 0 ? address : `${address}, 203.0.113.9`,
        'x-vercel-forwarded-for': address,
        'x-real-ip': address,
        'cf-connecting-ip': address,
        'true-client-ip': address,
        forwarded: `for=${address}`,
      },
    });
    await response.arrayBuffer();
    statuses.push(response.status);
  }
  return statuses;
}
