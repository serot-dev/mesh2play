// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { dmath, engineMark, plain } from '../src/index';

describe('plain', () => {
  it('gives what the others get: as after a trip through JSON, frozen all the way down', () => {
    const v = { hp: 3, at: { x: -0, y: 2 }, gone: undefined, list: [1, undefined, { a: undefined, b: [-0] }], n: null, s: 'x', t: true };
    const p = plain(v) as unknown as typeof v;
    expect(p).toStrictEqual(JSON.parse(JSON.stringify(v)));
    expect(Object.is(p.at.x, 0)).toBe(true);
    expect('gone' in p).toBe(false);
    expect(() => (p.at.y = 5)).toThrow(TypeError);
    expect(() => p.list.push(3)).toThrow(TypeError);
    expect(v.gone === undefined && 'gone' in v).toBe(true); // the caller's own is not touched where it had to change
  });
  it('is the same object where nothing had to change, and does not look again at what it froze', () => {
    const a = { big: { x: 1 }, n: 1 };
    const p = plain(a);
    expect(p).toBe(a);
    let reads = 0;
    const q = plain({ ...p, n: 2 });
    expect(q.big).toBe(p.big);
    const spy = plain({ get v() { reads++; return 1; } });
    plain({ spy });
    plain({ spy });
    expect(reads).toBeLessThanOrEqual(1);
  });
  it('says where, for what JSON cannot carry', () => {
    const bad: [unknown, string][] = [
      [{ hp: NaN }, 'state.hp is NaN'], [{ a: [1, Infinity] }, 'state.a[1] is Infinity'], [{ m: new Map() }, 'state.m is a Map'], [{ d: new Date(0) }, 'state.d is a Date'],
      [{ f: () => 1 }, 'state.f is a function'], [{ b: 1n }, 'state.b is a bigint'], [undefined, 'state is undefined'], [{ u: new Uint8Array(2) }, 'state.u is a Uint8Array'], [{ c: new (class Boss {})() }, 'state.c is a Boss'],
    ];
    for (const [v, text] of bad) expect(() => plain(v), text).toThrow(text);
    const loop: Record<string, unknown> = {};
    loop.me = loop;
    expect(() => plain(loop)).toThrow('inside itself');
  });
  it('a key named __proto__ stays a key', () => {
    const p = plain({ a: JSON.parse('{"__proto__":{"x":1},"y":-0}') as Record<string, unknown> });
    expect(Object.keys(p.a)).toEqual(['__proto__', 'y']);
    expect((p.a as { x?: number }).x).toBeUndefined();
  });
});

describe('dmath', () => {
  const near = (a: number, b: number, what: string) => expect(Math.abs(a - b), `${what}: ${a} ${b}`).toBeLessThanOrEqual(4e-15 * Math.max(1, Math.abs(b)));
  it('is as good as Math', () => {
    for (let i = -400; i <= 400; i++) {
      const x = i * 0.0731, u = i / 400;
      for (const f of ['sin', 'cos', 'atan', 'exp'] as const) near(dmath[f](x), Math[f](x), `${f}(${x})`);
      for (const f of ['asin', 'acos'] as const) near(dmath[f](u), Math[f](u), `${f}(${u})`);
      if (Math.abs(Math.cos(x)) > 0.01) near(dmath.tan(x) / Math.tan(x || 1), x ? 1 : 0, `tan(${x})`);
      if (x > 0) near(dmath.log(x), Math.log(x), `log(${x})`);
      if (x > 0) near(dmath.pow(x, 1.7) / Math.pow(x, 1.7), 1, `pow(${x})`);
      near(dmath.atan2(x, 1.3), Math.atan2(x, 1.3), `atan2(${x})`);
      near(dmath.atan2(x, -1.3), Math.atan2(x, -1.3), `atan2(${x}, -)`);
      near(dmath.hypot(x, 3), Math.hypot(x, 3), `hypot(${x})`);
    }
    for (const x of [1e3, 1e5, -7e5]) {
      near(dmath.sin(x), Math.sin(x), `sin(${x})`);
      near(dmath.cos(x), Math.cos(x), `cos(${x})`);
    }
    for (const x of [1e-310, 5e-324, 1e-20, 1e300]) near(dmath.log(x) / Math.log(x), 1, `log(${x})`);
    for (const x of [-740, -700, 700, 709]) near(dmath.exp(x) / Math.exp(x), 1, `exp(${x})`);
    expect(dmath.pow(3, 5)).toBe(243);
    expect(dmath.pow(2, -2)).toBe(0.25);
    expect(dmath.pow(-2, 3)).toBe(-8);
  });
  it('has the same edges as Math', () => {
    const v = [0, -0, 1, -1, 2.5, -2.5, Infinity, -Infinity, NaN];
    for (const x of v) {
      for (const f of ['sin', 'cos', 'atan', 'exp', 'log', 'asin', 'acos'] as const) {
        const a = dmath[f](x), b = Math[f](x);
        if (!Number.isFinite(b)) expect(a, `${f}(${x})`).toBe(b);
        else near(a, b, `${f}(${x})`);
      }
      for (const y of v) {
        const a = dmath.atan2(x, y), b = Math.atan2(x, y);
        if (Number.isNaN(b)) expect(a).toBeNaN();
        else expect(Math.abs(a - b) < 1e-15 && Object.is(Math.sign(a), Math.sign(b)), `atan2(${x}, ${y}) ${a} ${b}`).toBe(true);
      }
    }
  });
  it('gives these very digits on every machine', () => {
    // (Written down once: an engine that got another digit would fail here.)
    let h = 0;
    for (let i = 1; i <= 2000; i++) for (const f of ['sin', 'cos', 'atan', 'exp', 'log'] as const) h = Math.imul(h ^ fold(dmath[f](i * 0.0137)), 0x01000193) >>> 0;
    expect(h).toBe(DIGITS);
  });
  it('an engine has one mark', () => {
    expect(engineMark()).toMatch(/^[0-9a-f]{8}$/);
    expect(engineMark()).toBe(engineMark());
  });
});

const f64 = new Float64Array(1), u32 = new Uint32Array(f64.buffer);
function fold(x: number): number {
  f64[0] = x;
  return (u32[0]! ^ u32[1]!) >>> 0;
}
const DIGITS = 4176076406;
