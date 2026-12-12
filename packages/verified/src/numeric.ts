// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Smoothing on any plain state: numbers are blended, everything else is taken as it is. Used to
 * smooth corrections and to draw states between two that arrived.
 */

type Plain = Record<string, unknown>;
const isPlain = (v: unknown): v is Plain => typeof v === 'object' && v !== null && !Array.isArray(v);

/** `a − b` on every number of two states of the same shape (nothing where they differ). */
export function difference(a: unknown, b: unknown): unknown {
  if (typeof a === 'number' && typeof b === 'number') return Number.isFinite(a - b) ? a - b : undefined;
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) return a.map((x, i) => difference(x, b[i]));
  if (isPlain(a) && isPlain(b)) {
    const out: Plain = {};
    for (const k of Object.keys(b)) if (Object.hasOwn(a, k)) out[k] = difference(a[k], b[k]);
    return out;
  }
  return undefined;
}

/** `state + delta × f` on every number `delta` has; the rest of `state` unchanged. */
export function offsetBy<S>(state: S, delta: unknown, f: number): S {
  if (delta === undefined || f === 0) return state;
  if (typeof state === 'number' && typeof delta === 'number') return (state + delta * f) as S;
  if (Array.isArray(state) && Array.isArray(delta)) return state.map((x, i) => offsetBy(x, delta[i], f)) as S;
  if (isPlain(state) && isPlain(delta)) {
    const out: Plain = { ...state };
    for (const k of Object.keys(delta)) if (Object.hasOwn(out, k)) out[k] = offsetBy(out[k], delta[k], f);
    return out as S;
  }
  return state;
}

/**
 * Catmull-Rom (a cubic Hermite curve with tangents from the neighbours) between `p1` and `p2` at
 * `t` in [0, 1], on every number; the rest taken from `p2` when `t` passes the middle, else `p1`.
 */
export function curve<S>(p0: S, p1: S, p2: S, p3: S, t: number): S {
  const go = (a: unknown, b: unknown, c: unknown, d: unknown): unknown => {
    if (typeof b === 'number' && typeof c === 'number') {
      const x0 = typeof a === 'number' ? a : b;
      const x3 = typeof d === 'number' ? d : c;
      const t2 = t * t, t3 = t2 * t;
      return 0.5 * (2 * b + (-x0 + c) * t + (2 * x0 - 5 * b + 4 * c - x3) * t2 + (-x0 + 3 * b - 3 * c + x3) * t3);
    }
    if (Array.isArray(b) && Array.isArray(c) && b.length === c.length) {
      const arr = (v: unknown) => (Array.isArray(v) && v.length === b.length ? v : undefined);
      return b.map((x, i) => go(arr(a)?.[i], x, c[i], arr(d)?.[i]));
    }
    if (isPlain(b) && isPlain(c)) {
      const out: Plain = {};
      const obj = (v: unknown) => (isPlain(v) ? v : undefined);
      for (const k of Object.keys(c)) out[k] = Object.hasOwn(b, k) ? go(obj(a)?.[k], b[k], c[k], obj(d)?.[k]) : c[k];
      return out;
    }
    return t < 0.5 ? b : c;
  };
  return go(p0, p1, p2, p3) as S;
}

/** The smoothstep weight (a cubic Hermite ease) of `t` in [0, 1]: slow at both ends. */
export const ease = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};
