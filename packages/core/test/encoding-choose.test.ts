// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { fromBase64, fromHex, rendezvous, toBase64, toBase64Url, toHex } from '../src';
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
    expect(() => fromBase64('YQ==YQ==')).toThrow();
    // A text of 60,000 `=` with a letter behind held the hub for more than two seconds.
    const t = performance.now();
    expect(() => fromBase64(`${'='.repeat(1_000_000)}A`)).toThrow();
    expect(performance.now() - t).toBeLessThan(500);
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
    expect(rendezvousScore('room', '😀')).not.toBe(rendezvousScore('room', '😁')); // (only the first half of each emoji counted: a tie)
  });
});
