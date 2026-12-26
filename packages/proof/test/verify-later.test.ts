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
      ['01'.padEnd(64, '0'), value, `${'01'.padEnd(64, '0')}${'0'.repeat(64)}`], // a key of small order, with a "signature" of anything
    ];
    const later = await Promise.all(cases.map((c) => m.verifyValueLater(...c)));
    expect(later).toEqual(cases.map((c) => m.verifyValue(...c)));
    expect(later).toEqual([true, true, false, false, false, false, false, false, false, false, false]);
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
