// Mesh2Play — developed by Serot.Dev — MIT License
import { afterEach, describe, expect, it, vi } from 'vitest';

/** The module as a browser loads it: with the page's own cryptography and no Node behind it. */
async function inBrowser() {
  vi.resetModules();
  vi.spyOn(process, 'getBuiltinModule').mockReturnValue(undefined as never);
  return import('../src/crypto');
}

describe('verifyValueLater: signatures checked away from the page\'s thread', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('says the same as verifyValue, with the browser\'s cryptography', async () => {
    const m = await inBrowser();
    const subtle = vi.spyOn(globalThis.crypto.subtle, 'verify');
    const a = m.generateKeyPair(), b = m.generateKeyPair(), value = { t: 'x', n: 1.5, d: { z: 1, a: [null, 'ñ'] } };
    const s = m.signValue(a.secretKey, value);
    const cases: [string, unknown, string][] = [
      [a.publicKey, value, s],
      [a.publicKey, { d: { a: [null, 'ñ'], z: 1 }, n: 1.5, t: 'x' }, s], // the same value, its keys in another order
      [a.publicKey, { ...value, n: 2 }, s],
      [b.publicKey, value, s],
      [a.publicKey, value, `${s.slice(0, -2)}${s.endsWith('00') ? '01' : '00'}`],
      [a.publicKey, value, ''],
      [a.publicKey, value, 'not hex'],
      [a.publicKey, { n: NaN }, s],
      ['', value, s],
      ['zz', value, s],
      // Made by a cheat for machines to disagree on: its first half is a point off by one of small order.
      ['755b2673d63444882cd7adff58667f8a8884017e9227944a75527a25f01a0446', { a: 1 }, 'cdbc161be64c4302f56443ff29ccf36a2075be1a1fa67ff126b56315f5681c380265bf9602d4d29a0d1a2b782e4d4fba3d37814ab0123d466f9555147de85d0f'],
      ['01'.padEnd(64, '0'), value, `${'01'.padEnd(64, '0')}${'0'.repeat(64)}`], // a key of small order, with a "signature" of anything
    ];
    const later = await Promise.all(cases.map((c) => m.verifyValueLater(...c)));
    expect(later).toEqual(cases.map((c) => m.verifyValue(...c)));
    expect(later).toEqual([true, true, false, false, false, false, false, false, false, false, false, false]);
    vi.restoreAllMocks();
    vi.resetModules();
    const node = await import('../src/crypto'); // and the same in Node
    expect(cases.map((c) => node.verifyValue(...c))).toEqual(later);
    expect(subtle).toHaveBeenCalled();
  });

  it('without it (an old browser, a page that is not secure) it is checked as ever', async () => {
    const m = await inBrowser();
    vi.stubGlobal('crypto', { getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto) });
    const k = m.generateKeyPair(), s = m.signValue(k.secretKey, { a: 1 });
    expect(await m.verifyValueLater(k.publicKey, { a: 1 }, s)).toBe(true);
    expect(await m.verifyValueLater(k.publicKey, { a: 2 }, s)).toBe(false);
    vi.unstubAllGlobals();
    // One that has no Ed25519.
    const m2 = await inBrowser();
    vi.spyOn(globalThis.crypto.subtle, 'importKey').mockRejectedValue(new DOMException('no', 'NotSupportedError'));
    expect(await m2.verifyValueLater(k.publicKey, { a: 1 }, s)).toBe(true);
    expect(await m2.verifyValueLater(k.publicKey, { a: 2 }, s)).toBe(false);
  });
});
