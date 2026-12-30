// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Choosing who does what without asking anyone: rendezvous hashing. Every device gets the same
 * answer, and removing a candidate only moves what it had.
 */
/** A stable 32-bit score of `key` for candidate `id`: FNV-1a over "key|id", then the Murmur3 finaliser. */
export function rendezvousScore(key: string, id: string): number {
  let h = 0x811c9dc5;
  const text = `${key}|${id}`;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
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
