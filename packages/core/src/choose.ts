// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Choosing who does what without asking anyone: rendezvous hashing (every device gets the same
 * answer, and removing a candidate only moves what it had) and the power of two random choices
 * (the less loaded of two, which keeps the busiest candidate exponentially less busy).
 */
import type { Rng } from './rng';

/** A stable 32-bit score of `key` for candidate `id`: FNV-1a over "key|id", then the Murmur3 finaliser. */
export function rendezvousScore(key: string, id: string): number {
  let h = 0x811c9dc5;
  for (const ch of `${key}|${id}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * The `k` candidates with the highest rendezvous score for `key`, best first. With `weight`, a
 * candidate with twice the weight gets about twice the keys (weighted rendezvous: the score is
 * −weight / ln(u), u being the hash in (0, 1)). Ties keep the list order.
 *
 * @example
 * ```ts
 * const [owner] = rendezvous('boss-1', players, 1, (p) => p.id, (p) => p.capacity);
 * ```
 */
export function rendezvous<T>(
  key: string,
  candidates: readonly T[],
  k: number,
  id: (c: T) => string,
  weight?: (c: T) => number,
): T[] {
  const scored = candidates.map((c, i) => {
    const h = rendezvousScore(key, id(c));
    if (!weight) return { c, i, s: h };
    const w = Math.max(0, weight(c));
    return { c, i, s: w === 0 ? -Infinity : -w / Math.log((h + 1) / 4294967297) };
  });
  scored.sort((a, b) => b.s - a.s || a.i - b.i);
  return scored.slice(0, Math.max(0, k)).map((x) => x.c);
}

/**
 * The power of two choices: two candidates drawn at random, the less loaded of the two (the first
 * on a tie). Undefined for an empty list; the only one for a list of one.
 */
export function twoChoices<T>(candidates: readonly T[], load: (c: T) => number, rng: Rng): T | undefined {
  if (!candidates.length) return undefined;
  const a = candidates[rng.int(0, candidates.length - 1)]!;
  const b = candidates[rng.int(0, candidates.length - 1)]!;
  return load(b) < load(a) ? b : a;
}
