// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { EventBus, FixedLoop, Rng, applyBp, canonicalJson, hashState, isqrt, seedFrom } from '@mesh2play/core';

describe('Rng', () => {
  it('is deterministic for the same seed', () => {
    const a = new Rng(42), b = new Rng(42);
    for (let i = 0; i < 1000; i++) expect(a.next()).toBe(b.next());
  });

  it('differs for different seeds', () => {
    expect(new Rng(1).next()).not.toBe(new Rng(2).next());
  });

  it('int respects bounds and covers the range', () => {
    const r = new Rng(7);
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      const v = r.int(1, 6);
      expect(v).toBeGreaterThanOrEqual(1);
      expect(v).toBeLessThanOrEqual(6);
      seen.add(v);
    }
    expect(seen.size).toBe(6);
  });

  it('chance approximates the requested probability', () => {
    const r = new Rng(9);
    let hits = 0;
    for (let i = 0; i < 20000; i++) if (r.chance(2500)) hits++;
    expect(hits / 20000).toBeGreaterThan(0.23);
    expect(hits / 20000).toBeLessThan(0.27);
  });

  it('saves and restores state', () => {
    const r = new Rng(5);
    r.next();
    const copy = Rng.fromState(r.getState());
    expect(copy.next()).toBe(r.next());
  });

  it('fork does not advance the parent', () => {
    const a = new Rng(3), b = new Rng(3);
    a.fork('child').next();
    expect(a.next()).toBe(b.next());
  });

  it('seedFrom distinguishes type and order', () => {
    expect(seedFrom(1, 2)).not.toBe(seedFrom(2, 1));
    expect(seedFrom('1')).not.toBe(seedFrom(1));
  });
});

describe('math', () => {
  it('isqrt is exact', () => {
    for (const n of [0, 1, 2, 3, 4, 15, 16, 17, 99_999_999, 2 ** 52]) {
      const r = isqrt(n);
      expect(r * r).toBeLessThanOrEqual(n);
      expect((r + 1) * (r + 1)).toBeGreaterThan(n);
    }
  });
  it('applyBp rounds down', () => {
    expect(applyBp(200, 1500)).toBe(30);
    expect(applyBp(7, 5000)).toBe(3);
  });
});

describe('EventBus', () => {
  it('emits in order and supports unsubscribe', () => {
    const bus = new EventBus<{ x: number }>();
    const got: string[] = [];
    const off = bus.on('x', (v) => got.push(`a${v}`));
    bus.on('x', (v) => got.push(`b${v}`));
    bus.once('x', (v) => got.push(`o${v}`));
    bus.emit('x', 1);
    off();
    bus.emit('x', 2);
    expect(got).toEqual(['a1', 'b1', 'o1', 'b2']);
  });
});

describe('FixedLoop', () => {
  it('runs fixed ticks and keeps the remainder', () => {
    const ticks: number[] = [];
    const loop = new FixedLoop((t) => ticks.push(t), { tickRate: 20 });
    expect(loop.advance(120)).toBe(2);
    expect(loop.advance(30)).toBe(1);
    expect(ticks).toEqual([0, 1, 2]);
  });
  it('caps catch-up after a stall', () => {
    const loop = new FixedLoop(() => {}, { tickRate: 20, maxCatchUp: 5 });
    expect(loop.advance(10_000)).toBe(5);
    expect(loop.advance(0)).toBe(0);
  });
});

describe('hash', () => {
  it('canonicalJson ignores key order', () => {
    expect(canonicalJson({ b: 1, a: [1, { d: 2, c: 3 }] })).toBe(canonicalJson({ a: [1, { c: 3, d: 2 }], b: 1 }));
    expect(hashState({ x: 1, y: 2 })).toBe(hashState({ y: 2, x: 1 }));
  });
  it('rejects non-finite numbers', () => {
    expect(() => canonicalJson({ v: NaN })).toThrow();
  });
});

describe('review: edges that used to misbehave', () => {
  it('Rng.int refuses what it cannot do instead of looping or returning a fraction', () => {
    const r = new Rng(1);
    expect(() => r.int(0, 2 ** 40)).toThrow(RangeError);
    expect(() => r.int(0, Number.NaN)).toThrow(RangeError);
    const v = r.int(1.5, 3.9);
    expect([1, 2, 3]).toContain(v);
    expect(r.int(0, 2 ** 32 - 1)).toBeGreaterThanOrEqual(0);
  });
  it('canonicalJson treats holes and undefined in arrays like JSON', () => {
    // eslint-disable-next-line no-sparse-arrays -- the hole is what is being tested
    expect(canonicalJson([, 1, undefined])).toBe('[null,1,null]');
    expect(JSON.parse(canonicalJson({ a: [undefined] }))).toEqual({ a: [null] });
  });
  it('FixedLoop ignores NaN time and refuses a zero tick rate', () => {
    let n = 0;
    const l = new FixedLoop(() => n++, { tickRate: 10 });
    l.advance(Number.NaN);
    l.advance(250);
    expect(n).toBe(2);
    expect(() => new FixedLoop(() => {}, { tickRate: 0 })).toThrow(RangeError);
  });
});

describe('integer math edges', () => {
  it('applyBp is exact past 2^53, also for negative values; isqrt and ipow refuse what they cannot answer', async () => {
    const { applyBp, isqrt, ipow } = await import('../src/math');
    const exact = (v: number, bp: number) => Number((BigInt(v) * BigInt(bp) - (((BigInt(v) * BigInt(bp)) % 10000n) + 10000n) % 10000n) / 10000n);
    for (const [v, bp] of [[972_059_534_890, 5_975], [999_999_999_999, 9_999], [-15_000, 5_000], [-999_999_999_999, 9_999], [123, 4567]] as const) expect(applyBp(v, bp)).toBe(exact(v, bp));
    expect(() => isqrt(Number.NaN)).toThrow(RangeError);
    expect(isqrt(2.5)).toBe(1);
    expect(() => ipow(2, -1)).toThrow(RangeError);
    // Past 2^53 a power is rounded: it used to come back wrong without a word, and big exponents
    // took one step each (ipow(1, 1e12) froze).
    expect(ipow(3, 33)).toBe(5559060566555523);
    expect(() => ipow(3, 34)).toThrow(RangeError);
    expect(() => ipow(2, 60)).toThrow(RangeError);
    expect(ipow(1, 1e12)).toBe(1);
    expect(ipow(-1, 1e12 + 1)).toBe(-1);
    expect(ipow(0, 0)).toBe(1);
    expect(ipow(-2, 3)).toBe(-8);
    expect(ipow(3, 4)).toBe(81);
  });
});
