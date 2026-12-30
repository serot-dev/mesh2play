// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { HybridClock, Rng, fromBase64, fromHex, rendezvous, toBase64, toBase64Url, toHex, twoChoices } from '../src';
import { rendezvousScore } from '../src/choose';

describe('encoding', () => {
  it('hex and base64 round-trip, the URL form has no padding, and large inputs do not overflow', () => {
    const bytes = Uint8Array.from({ length: 300_000 }, (_, i) => (i * 31) & 255);
    expect(fromHex(toHex(bytes))).toEqual(bytes);
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
    expect(fromBase64(toBase64Url(bytes))).toEqual(bytes);
    expect(toBase64Url(Uint8Array.of(251, 255))).toBe('-_8');
    expect(toBase64(Uint8Array.of(251, 255))).toBe('+/8=');
    expect(new TextDecoder().decode(fromBase64(toBase64Url('día ✓')))).toBe('día ✓'); // strings go as UTF-8
    expect(toHex(new Uint8Array([0, 15, 255]).buffer)).toBe('000fff');
  });

  it('refuses text that is not hexadecimal or base64', () => {
    expect(() => fromHex('abc')).toThrow();
    expect(() => fromHex('zz')).toThrow();
    expect(() => fromBase64('a b')).toThrow();
  });
});

describe('choosing', () => {
  const ids = ['a', 'b', 'c', 'd', 'e'];
  it('rendezvous: everyone gets the same answer, and removing a candidate only moves its own keys', () => {
    const keys = Array.from({ length: 2000 }, (_, i) => `room-${i}`);
    const before = keys.map((k) => rendezvous(k, ids, 1, (x) => x)[0]);
    expect(keys.map((k) => rendezvous(k, [...ids].reverse(), 1, (x) => x)[0])).toEqual(before); // order of the list does not matter
    const after = keys.map((k) => rendezvous(k, ids.filter((x) => x !== 'c'), 1, (x) => x)[0]);
    keys.forEach((_, i) => {
      if (before[i] !== 'c') expect(after[i]).toBe(before[i]);
    });
    const counts = new Map<string, number>();
    for (const b of before) counts.set(b!, (counts.get(b!) ?? 0) + 1);
    for (const id of ids) expect(counts.get(id)).toBeGreaterThan(300); // spread about evenly (400 each)
  });

  it('rendezvous: k best, and a candidate with three times the weight gets about three times the keys', () => {
    expect(rendezvous('x', ids, 3, (x) => x)).toHaveLength(3);
    const w = (x: string) => (x === 'a' ? 3 : 1);
    const counts = new Map<string, number>();
    for (let i = 0; i < 7000; i++) {
      const [c] = rendezvous(`k${i}`, ids, 1, (x) => x, w);
      counts.set(c!, (counts.get(c!) ?? 0) + 1);
    }
    const ratio = counts.get('a')! / ((7000 - counts.get('a')!) / 4);
    expect(ratio).toBeGreaterThan(2.6);
    expect(ratio).toBeLessThan(3.4);
    expect(rendezvousScore('room', 'edge')).toBe(rendezvousScore('room', 'edge'));
  });

  it('two choices: the less loaded of two, and nothing from an empty list', () => {
    const load = new Map([['a', 5], ['b', 1]]);
    const rng = new Rng(7);
    for (let i = 0; i < 50; i++) {
      const c = twoChoices(['a', 'b'], (x) => load.get(x)!, rng);
      expect(['a', 'b']).toContain(c);
    }
    let low = 0;
    for (let i = 0; i < 1000; i++) if (twoChoices(['a', 'b'], (x) => load.get(x)!, rng) === 'b') low++;
    expect(low).toBeGreaterThan(700); // 'b' unless both draws are 'a' (about 75 %)
    expect(twoChoices([], () => 0, rng)).toBeUndefined();
  });
});

describe('HybridClock', () => {
  it('never goes back, orders by cause across devices, and breaks ties by device', () => {
    let t = 1000;
    const a = new HybridClock('a', () => t);
    const b = new HybridClock('b', () => t - 500); // b's wall clock is half a second late
    const r1 = a.now();
    const r2 = a.now(); // same millisecond
    expect(HybridClock.compare(r1, r2)).toBeLessThan(0);
    const got = b.receive(r2); // b hears a: its next reading comes after a's, though its clock is late
    expect(HybridClock.compare(r2, got)).toBeLessThan(0);
    expect(HybridClock.compare(got, b.now())).toBeLessThan(0);
    t = 900; // a's clock jumps back
    expect(HybridClock.compare(r2, a.now())).toBeLessThan(0);
    expect(HybridClock.compare({ wall: 1, count: 0, node: 'a' }, { wall: 1, count: 0, node: 'b' })).toBeLessThan(0);
  });
});
