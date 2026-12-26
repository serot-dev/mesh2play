// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `sin`, `atan2`, `exp`, `pow`… with the same digits on every machine.
 *
 * JavaScript leaves the last digits of `Math.sin` and its family to each browser's engine: two
 * players running the same step can get 0.4794255386042030 and …029, and from there on hold two
 * different states. These use only `+ − × ÷` and the square root, which are the same everywhere.
 */

import { fnv1a } from './hash';

const HALF_PI = 1.5707963267948966;
/** π/2 in two parts (the first with its last bits at zero), so taking many of them away loses nothing. */
const PIO2_HI = 1.57079632673412561417, PIO2_LO = 6.07710050650619224932e-11;
const LN2_HI = 6.93147180369123816490e-1, LN2_LO = 1.90821492927058770002e-10;

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
/** Which half of a double holds its exponent. */
const HIGH = /* @__PURE__ */ (() => {
  f64[0] = 1;
  return u32[1] === 0x3ff00000 ? 1 : 0;
})();

/** 2^k, exact. */
function pow2(k: number): number {
  if (k > 1023) return pow2(1023) * pow2(k - 1023);
  if (k < -1022) return k < -1100 ? 0 : pow2(-1022) * pow2(k + 1022);
  f64[0] = 0;
  u32[HIGH] = (k + 1023) << 20;
  return f64[0]!;
}

const horner = (z: number, c: readonly number[]): number => {
  let r = 0;
  for (let i = c.length - 1; i >= 0; i--) r = r * z + c[i]!;
  return r;
};

const SIN = [-1.66666666666666324348e-1, 8.33333333332248946124e-3, -1.98412698298579493134e-4, 2.75573137070700676789e-6, -2.50507602534068634195e-8, 1.58969099521155010221e-10];
const COS = [4.16666666666666019037e-2, -1.38888888888741095749e-3, 2.48015872894767294178e-5, -2.75573143513906633035e-7, 2.08757232129817482790e-9, -1.13596475577881948265e-11];
const ATAN = [3.33333333333329318027e-1, -1.99999999998764832476e-1, 1.42857142725034663711e-1, -1.11111104054623557880e-1, 9.09088713343650656196e-2, -7.69187620504482999495e-2, 6.66107313738753120669e-2, -5.83357013379057348645e-2, 4.97687799461593236017e-2, -3.65315727442169155270e-2, 1.62858201153657823623e-2];
const EXP = [1.66666666666666019037e-1, -2.77777777770155933842e-3, 6.61375632143793436117e-5, -1.65339022054652515390e-6, 4.13813679705723846039e-8];
const LOG = [6.666666666666735130e-1, 3.999999999940941908e-1, 2.857142874366239149e-1, 2.222219843214978396e-1, 1.818357216161805012e-1, 1.531383769920937332e-1, 1.479819860511658591e-1];

const kSin = (x: number): number => x + x * x * x * horner(x * x, SIN);
const kCos = (x: number): number => {
  const z = x * x;
  return 1 - (z / 2 - z * z * horner(z, COS));
};

/** The sine of `x + turn × π/2`. */
function turned(x: number, turn: number): number {
  if (!Number.isFinite(x)) return NaN;
  if (Math.abs(x) > 1e6) x %= 4 * HALF_PI; // (the remainder is exact; the turns lost are the same everywhere)
  const n = Math.round(x / HALF_PI), r = x - n * PIO2_HI - n * PIO2_LO;
  const q = (((n + turn) % 4) + 4) % 4;
  const s = q % 2 === 0 ? kSin(r) : kCos(r);
  return q > 1 ? -s : s;
}

function atan(x: number): number {
  if (Number.isNaN(x)) return NaN;
  if (x < 0) return -atan(-x);
  if (x > 1e17) return HALF_PI;
  // To [0, tan(π/8)], where the series is short.
  if (x > 2.414213562373095) return HALF_PI - atan(1 / x);
  if (x > 0.41421356237309503) return HALF_PI / 2 + atan((x - 1) / (x + 1));
  const z = x * x;
  return x - x * z * horner(z, ATAN);
}

function atan2(y: number, x: number): number {
  if (Number.isNaN(x) || Number.isNaN(y)) return NaN;
  if (y === 0) return x < 0 || Object.is(x, -0) ? (Object.is(y, -0) ? -2 * HALF_PI : 2 * HALF_PI) : y;
  if (x === 0) return y > 0 ? HALF_PI : -HALF_PI;
  if (!Number.isFinite(y)) return (y > 0 ? 1 : -1) * (Number.isFinite(x) ? HALF_PI : x > 0 ? HALF_PI / 2 : 1.5 * HALF_PI);
  if (!Number.isFinite(x)) return x > 0 ? (y > 0 ? 0 : -0) : (y > 0 ? 2 : -2) * HALF_PI;
  const a = atan(Math.abs(y / x)), r = x > 0 ? a : 2 * HALF_PI - a;
  return y > 0 ? r : -r;
}

function exp(x: number): number {
  if (Number.isNaN(x)) return NaN;
  if (x > 709.782712893384) return Infinity;
  if (x < -745.1332191019411) return 0;
  const k = Math.round(x * 1.4426950408889634), hi = x - k * LN2_HI, lo = k * LN2_LO, r = hi - lo;
  const z = r * r, c = r - z * horner(z, EXP);
  return (1 - (lo - (r * c) / (2 - c) - hi)) * pow2(k);
}

function log(x: number): number {
  if (Number.isNaN(x) || x < 0) return NaN;
  if (x === 0) return -Infinity;
  if (x === Infinity) return Infinity;
  let k = 0;
  if (x < 2.2250738585072014e-308) {
    x *= 18014398509481984; // 2^54: a number so small keeps fewer digits
    k = -54;
  }
  f64[0] = x;
  const high = u32[HIGH]!;
  k += (high >>> 20) - 1023;
  u32[HIGH] = (high & 0xfffff) | 0x3ff00000;
  let m = f64[0]!;
  if (m > 1.4142135623730951) {
    m /= 2;
    k++;
  }
  const f = m - 1, s = f / (2 + f), z = s * s, h = (f * f) / 2;
  return k * LN2_HI - (h - (s * (h + z * horner(z, LOG)) + k * LN2_LO) - f);
}

function pow(x: number, y: number): number {
  if (y === 0) return 1;
  if (Number.isNaN(x) || Number.isNaN(y)) return NaN;
  // A whole exponent: multiplied out.
  if (Number.isInteger(y) && Math.abs(y) <= 1024) {
    let r = 1, b = x;
    for (let e = Math.abs(y); e > 0; e = Math.floor(e / 2)) {
      if (e % 2 === 1) r *= b;
      if (e > 1) b *= b;
    }
    return y < 0 ? 1 / r : r;
  }
  if (x < 0) return Number.isInteger(y) ? (y % 2 === 0 ? 1 : -1) * exp(y * log(-x)) : NaN;
  if (x === 0) return y > 0 ? 0 : Infinity;
  if (x === 1) return 1;
  return exp(y * log(x));
}

function hypot(x: number, y: number): number {
  const a = Math.max(Math.abs(x), Math.abs(y)), b = Math.min(Math.abs(x), Math.abs(y));
  if (a === 0 || !Number.isFinite(a)) return a;
  const r = b / a;
  return a * Math.sqrt(1 + r * r);
}

/**
 * Trigonometry, exponentials and powers for what several machines run together (a shared thing's
 * `step`, a rollback simulation): the same digits in every browser, within a few units of the last
 * digit of the true value. `Math.sqrt`, `abs`, `floor`, `round`, `min`, `max` and the four
 * operations are the same everywhere already.
 *
 * ```ts
 * const vx = speed * dmath.cos(angle), vy = speed * dmath.sin(angle);
 * const towards = dmath.atan2(target.y - y, target.x - x);
 * ```
 */
export const dmath = Object.freeze({
  sin: (x: number): number => turned(x, 0),
  cos: (x: number): number => turned(x, 1),
  tan: (x: number): number => turned(x, 0) / turned(x, 1),
  atan,
  atan2,
  asin: (x: number): number => (Math.abs(x) > 1 ? NaN : atan2(x, Math.sqrt((1 - x) * (1 + x)))),
  acos: (x: number): number => (Math.abs(x) > 1 ? NaN : atan2(Math.sqrt((1 - x) * (1 + x)), x)),
  exp,
  log,
  pow,
  hypot,
});

let mark: string | undefined;

/**
 * What this browser's engine gets where engines may differ (the last digits of `Math.sin` and its
 * family, the order of words, how numbers and dates are written), in eight characters. Two players
 * with the same mark get the same from the same code; with another, a step that uses those may not,
 * and neither of them is cheating.
 */
export function engineMark(): string {
  if (mark !== undefined) return mark;
  const got: unknown[] = [];
  const fns = [Math.sin, Math.cos, Math.tan, Math.asin, Math.acos, Math.atan, Math.sinh, Math.cosh, Math.tanh, Math.asinh, Math.acosh, Math.atanh, Math.exp, Math.expm1, Math.log, Math.log1p, Math.log2, Math.log10, Math.cbrt];
  for (const fn of fns) for (let i = 1; i <= 40; i++) got.push(String(fn(i * 0.7310585786300049)), String(fn(i / 41)));
  for (let i = 1; i <= 40; i++) got.push(String(Math.pow(1 + i / 7, i / 3)), String(Math.atan2(i, 17.3)), String(Math.hypot(i / 3, 0.7)));
  const words = ['z', 'ä', 'a', 'Z', 'ñ', 'n', 'ch', 'cz', 'll', 'lz', 'ß', 'ss', '10', '9', '-', '_'];
  const tell = (fn: () => unknown) => {
    try {
      got.push(fn());
    } catch {
      got.push(null);
    }
  };
  tell(() => [...words].sort((a, b) => a.localeCompare(b)).join());
  tell(() => (1234567.891).toLocaleString());
  tell(() => new Date(0).toString());
  mark = fnv1a(got.join('|')).toString(16).padStart(8, '0');
  return mark;
}
