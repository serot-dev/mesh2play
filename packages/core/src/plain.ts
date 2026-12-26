// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Plain, frozen state: what several machines run together must be the same thing on all of them, and
 * nobody may change it behind the others' backs.
 */

/** Values checked and frozen by `plain` already: not looked at again. */
const known = new WeakSet<object>();
/** Levels of objects within objects, at most (one inside itself would never end). */
const MAX_DEPTH = 100;

/**
 * `value` as every machine gets it (as it is after a trip through JSON), frozen all the way down:
 * no `undefined` in objects (`null` in arrays), 0 for −0. It is `value` itself where there was
 * nothing to change; parts that came out of `plain` before are not looked at again, so checking a
 * state in which little changed costs little. Throws a `TypeError` that says where for what JSON
 * cannot carry: `NaN`, an infinite number, a `Map`, a `Date`, an object of a class, a function, an
 * object inside itself.
 *
 * ```ts
 * const state = plain({ hp: 100, at: { x: 0, y: -0 }, target: undefined }); // { hp: 100, at: { x: 0, y: 0 } }
 * state.hp--; // TypeError: it is frozen
 * plain({ hp: 0 / 0 }); // TypeError: state.hp is NaN
 * ```
 */
export function plain<T>(value: T, name = 'state'): T {
  try {
    return walk(value, 0) as T;
  } catch (e) {
    if (e instanceof NotPlain) throw new TypeError(`${name}${e.at.join('')} is ${e.what}`, { cause: e });
    throw e;
  }
}

/** What is wrong, and where (filled in on the way out: naming every value on the way in would cost more than checking it). */
class NotPlain extends Error {
  readonly at: string[] = [];
  constructor(readonly what: string) {
    super(what);
  }
  in(where: string): this {
    this.at.unshift(where);
    return this;
  }
}

const SAME = 'the same everywhere';

function walk(v: unknown, depth: number): unknown {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new NotPlain(`${v}: only finite numbers are ${SAME}`);
    return v === 0 ? 0 : v; // (−0 becomes 0, as in JSON)
  }
  if (typeof v !== 'object') throw new NotPlain(`${v === undefined ? 'undefined' : `a ${typeof v}`}: only plain JSON values are ${SAME}`);
  if (known.has(v)) return v;
  if (depth >= MAX_DEPTH) throw new NotPlain('inside itself, or too deep');
  const out = Array.isArray(v) ? list(v, depth) : fields(v as Record<string, unknown>, depth);
  Object.freeze(out);
  known.add(out);
  return out;
}

/** The array itself, or another once something in it had to change. */
function list(v: readonly unknown[], depth: number): readonly unknown[] {
  let next: unknown[] | undefined;
  for (let i = 0; i < v.length; i++) {
    const x = v[i];
    let y: unknown = null;
    if (x !== undefined) try {
      y = walk(x, depth + 1);
    } catch (e) {
      throw e instanceof NotPlain ? e.in(`[${i}]`) : e;
    }
    if (next) next.push(y);
    else if (!Object.is(x, y)) next = [...v.slice(0, i), y];
  }
  return next ?? v;
}

/** The object itself, or another once something in it had to change. */
function fields(v: Record<string, unknown>, depth: number): Record<string, unknown> {
  const proto = Object.getPrototypeOf(v) as object | null;
  // (A plain object of another window or test realm has its own `Object.prototype`: the one above it is null.)
  if (proto !== null && Object.getPrototypeOf(proto) !== null) throw new NotPlain(`a ${v.constructor?.name || 'class instance'}: only plain JSON values are ${SAME}`);
  const keys = Object.keys(v);
  let next: Record<string, unknown> | undefined;
  const put = (o: Record<string, unknown>, k: string, y: unknown) => {
    // (`__proto__` as a key of its own, not the object's prototype.)
    if (k === '__proto__') Object.defineProperty(o, k, { value: y, enumerable: true, configurable: true, writable: true });
    else o[k] = y;
  };
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]!, x = v[k];
    let y: unknown;
    if (x !== undefined) try {
      y = walk(x, depth + 1);
    } catch (e) {
      throw e instanceof NotPlain ? e.in(`.${k}`) : e;
    }
    if (!next && (x === undefined || !Object.is(x, y))) {
      next = {};
      for (let j = 0; j < i; j++) put(next, keys[j]!, v[keys[j]!]);
    }
    if (next && x !== undefined) put(next, k, y);
  }
  return next ?? v;
}
