/** Changes needed to turn `a` into `b`, where swapping two neighbouring letters is one change. */
function distance(a: string, b: string): number {
  let beforeLast: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, column) => column);
  for (let row = 1; row <= a.length; row += 1) {
    const current = [row];
    for (let column = 1; column <= b.length; column += 1) {
      const same = a[row - 1] === b[column - 1];
      const swapped = a[row - 1] === b[column - 2] && a[row - 2] === b[column - 1];
      current.push(
        Math.min(
          (last[column] ?? 0) + 1,
          (current[column - 1] ?? 0) + 1,
          (last[column - 1] ?? 0) + (same ? 0 : 1),
          swapped ? (beforeLast[column - 2] ?? 0) + 1 : Infinity,
        ),
      );
    }
    beforeLast = last;
    last = current;
  }
  return last[b.length] ?? 0;
}

const LONGEST_WORD = 20;

/**
 * The candidate that `word` was probably meant to be. Capitals and punctuation around the word
 * don't count as mistakes, and longer candidates allow a second one.
 */
export function suggest(word: string, candidates: readonly string[]): string | null {
  if (word.length > LONGEST_WORD) return null;
  const plain = word.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  let best: string | null = null;
  let fewest = Infinity;
  for (const candidate of candidates) {
    const changes = distance(plain, candidate);
    if (changes <= (candidate.length < 6 ? 1 : 2) && changes < fewest) {
      best = candidate;
      fewest = changes;
    }
  }
  return best;
}
