/** Returns the generator's next whole number, from 0 up to but not including 2^32. */
export type Random = () => number;

const MULTIPLIER = 6364136223846793005n;
const RANGE = 2 ** 32;
/** One redraw is already rarer than 1 in 30 million for the ranges a setup needs. */
const MAX_DRAWS = 100;

/**
 * PCG32 (the XSH-RR variant of https://www.pcg-random.org), started from a state and a stream
 * as its author's `pcg32_srandom_r` does.
 */
export function pcg32(start: bigint, stream: bigint): Random {
  const increment = (stream << 1n) | 1n;
  const advance = (from: bigint) => BigInt.asUintN(64, from * MULTIPLIER + increment);
  let state = advance(increment + start);
  return () => {
    const bits = Number(BigInt.asUintN(32, ((state >> 18n) ^ state) >> 27n));
    const rotation = Number(state >> 59n);
    state = advance(state);
    return ((bits >>> rotation) | (bits << (32 - rotation))) >>> 0;
  };
}

/**
 * A whole number from 0 up to but not including `bound`, each equally likely. It redraws the
 * few lowest numbers, which would otherwise make some results more likely than others.
 */
export function below(random: Random, bound: number): number {
  if (!Number.isInteger(bound) || bound < 1 || bound > RANGE) {
    throw new RangeError(`Can't choose between ${bound} options.`);
  }
  const lowest = RANGE % bound;
  for (let draw = 1; draw <= MAX_DRAWS; draw += 1) {
    const value = random();
    if (value >= lowest) return value % bound;
  }
  throw new Error(`No usable random number in ${MAX_DRAWS} draws.`);
}
