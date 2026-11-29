// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Deterministic pseudo-random number generator (SFC32).
 *
 * Same seed → same sequence on every device and JS engine. This is what makes
 * simulations verifiable: an auditor can replay exactly the same hits and drops.
 *
 * @example
 * ```ts
 * const rng = new Rng(1234);
 * rng.int(1, 6);      // dice roll
 * rng.chance(2500);   // 25% chance (basis points)
 * ```
 */
export class Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  /** @param seed Integer seed (use {@link seedFrom} to combine several values). */
  constructor(seed: number) {
    this.a = 0x9e3779b9;
    this.b = 0x243f6a88;
    this.c = 0xb7e15162;
    this.d = seed >>> 0;
    for (let i = 0; i < 12; i++) this.next(); // warm up the state
  }

  /** Unsigned 32-bit integer. */
  next(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) | 0;
    return t >>> 0;
  }

  /** Float in [0, 1). Deterministic, but prefer {@link int} inside game rules. */
  float(): number {
    return this.next() / 4294967296;
  }

  /** Unbiased uniform integer in [min, max] (both inclusive). */
  int(min: number, max: number): number {
    // At most 2^32 values apart (the same rule as the native core): a wider range used to loop for
    // ever. NaN or Infinity throw; a fraction is rounded down (a stat of 1.5 is 1), so the result
    // is always a whole number.
    if (!Number.isFinite(min) || !Number.isFinite(max)) throw new RangeError(`Rng.int: bounds must be finite (${min}, ${max})`);
    min = Math.floor(min);
    max = Math.floor(max);
    if (max < min) [min, max] = [max, min];
    const range = max - min + 1;
    if (range <= 1) return min;
    if (range > 4294967296) throw new RangeError('Rng.int: range larger than 2^32');
    // Rejection sampling avoids modulo bias.
    const limit = 4294967296 - (4294967296 % range);
    let v: number;
    do v = this.next();
    while (v >= limit);
    return min + (v % range);
  }

  /** `true` with probability `bp / 10000` (basis points: 10000 = 100%). */
  chance(bp: number): boolean {
    return this.int(0, 9999) < bp;
  }

  /** Random element of a non-empty list. */
  pick<T>(list: readonly T[]): T {
    if (list.length === 0) throw new Error('Rng.pick: empty list');
    return list[this.int(0, list.length - 1)]!;
  }

  /** Shuffled copy of a list (Fisher–Yates). */
  shuffle<T>(list: readonly T[]): T[] {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  }

  /** Independent child generator (e.g. one per monster) that does not advance this one. */
  fork(...label: (string | number)[]): Rng {
    return new Rng(seedFrom(this.a, this.b, this.c, this.d, ...label));
  }

  /** Serializable state (for snapshots and replays). */
  getState(): [number, number, number, number] {
    return [this.a, this.b, this.c, this.d];
  }

  /** Restores a state returned by {@link getState}. */
  setState(s: readonly [number, number, number, number]): void {
    // A state from a save or a peer: four 32-bit integers, not all zero (an all-zero
    // generator returns 0 forever). Anything else would silently break every roll.
    const v: unknown = s;
    if (!Array.isArray(v) || v.length !== 4 || v.some((x) => !Number.isInteger(x) || x < -0x80000000 || x > 0xffffffff) || v.every((x) => x === 0)) {
      throw new RangeError('Rng: bad state');
    }
    [this.a, this.b, this.c, this.d] = s;
  }

  /** Creates a generator from a saved state. */
  static fromState(s: readonly [number, number, number, number]): Rng {
    const r = new Rng(0);
    r.setState(s);
    return r;
  }
}

/**
 * Mixes several values (numbers or strings) into a 32-bit seed.
 * Type and order matter: `seedFrom(1, 2) !== seedFrom(2, 1)`, `seedFrom('1') !== seedFrom(1)`.
 * Useful for sealed randomness: `seedFrom(beacon, monsterId, tick)`.
 */
export function seedFrom(...parts: (string | number)[]): number {
  let h = 0x811c9dc5;
  for (const p of parts) {
    const s = typeof p === 'number' ? `n${p}` : `s${p}`;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    h ^= 0xff; // part separator
    h = Math.imul(h, 0x01000193);
  }
  // Final avalanche.
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return h >>> 0;
}
