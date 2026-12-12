// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Deterministic integer math.
 *
 * Floating point and functions such as `Math.pow` or `Math.sin` may differ
 * between browsers. Game rules that must be verifiable should only use
 * integers; these helpers make that comfortable.
 */

/** 100% expressed in basis points. `2500` = 25%. */
export const BP = 10_000;

/** Clamps `v` to [min, max]. */
export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** Integer division rounding down (also for negatives). */
export function floorDiv(a: number, b: number): number {
  if (b === 0) throw new RangeError('floorDiv: division by zero');
  return Math.floor(a / b);
}

/** Applies a percentage in basis points: `applyBp(200, 1500)` → 30. */
export function applyBp(value: number, bp: number): number {
  // Split past 2^53 (a price of 10^12 × 10,000 bp is 10^16): the float product was off by one now
  // and then, and every machine must get the same whole number.
  if (Number.isSafeInteger(value * bp)) return floorDiv(value * bp, BP);
  const q = Math.floor(value / BP), r = value - q * BP; // 0 ≤ r < BP, also for negative values
  return q * bp + floorDiv(r * bp, BP);
}

/** Exact integer square root (floor) for safe integers. */
export function isqrt(n: number): number {
  if (!(n >= 0) || !Number.isFinite(n)) throw new RangeError(`isqrt: needs a finite number ≥ 0 (${n})`); // NaN returned NaN
  n = Math.floor(n);
  if (n < 2) return n;
  let x = Math.floor(Math.sqrt(n)); // estimate, corrected below
  while (x * x > n) x--;
  while ((x + 1) * (x + 1) <= n) x++;
  return x;
}

/**
 * Exact integer power (integer base, exponent >= 0). Throws when the result is not a safe integer:
 * past 2^53 it would be rounded, and machines must agree on every digit.
 */
export function ipow(base: number, exp: number): number {
  // A negative or fractional exponent returned 1 (or stopped early) without a word.
  if (!Number.isSafeInteger(exp) || exp < 0) throw new RangeError(`ipow: the exponent must be a whole number ≥ 0 (${exp})`);
  // Squaring: a few steps for any exponent (a loop of `exp` steps froze on ipow(1, 1e12)).
  let r = 1, b = base, e = exp;
  while (e > 0) {
    if (e % 2 === 1) r *= b;
    e = Math.floor(e / 2);
    if (e > 0) b *= b;
    if (!Number.isSafeInteger(r) || (e > 0 && !Number.isSafeInteger(b) && Math.abs(base) > 1)) break;
  }
  if (!Number.isSafeInteger(r) || e > 0) throw new RangeError(`ipow: ${base}^${exp} is past 2^53 (it would not be exact)`);
  return r;
}

/** Integer linear interpolation; `t` in basis points (0..10000). */
export function lerpBp(a: number, b: number, t: number): number {
  return a + applyBp(b - a, t); // exact past 2^53, as applyBp
}

/** Throws if `v` is not a safe integer. Handy in debug builds. */
export function assertInt(v: number, name = 'value'): number {
  if (!Number.isSafeInteger(v)) throw new TypeError(`${name} must be an integer, got ${v}`);
  return v;
}
