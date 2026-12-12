// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * The PHP hub must write canonical JSON exactly like @mesh2play/core, or
 * signatures made by clients would not verify there. Compares both on
 * thousands of random numbers (all magnitudes), strings and nested values.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Rng, canonicalJson } from '@mesh2play/core';

const php = spawnSync('php', ['-v']).status === 0;

describe.skipIf(!php)('PHP canonical JSON = TypeScript canonical JSON', () => {
  it('matches on random numbers, strings and objects', () => {
    const rng = new Rng(7);
    const f64 = new Float64Array(1);
    const u32 = new Uint32Array(f64.buffer);
    const values: unknown[] = [0, -0, 1, -1, 0.1, 1e21, 1e-7, 1e-6, 1e20, 5e-324, 1.7976931348623157e308, 2 ** 53, -(2 ** 53), 0.30000000000000004, 123456.789];
    for (let i = 0; i < 20_000; i++) {
      u32[0] = rng.next();
      u32[1] = rng.next();
      if (Number.isFinite(f64[0]!)) values.push(f64[0]);
      values.push(rng.int(-1e9, 1e9) / 10 ** rng.int(0, 12));
      values.push(rng.int(1, 9) * 10 ** rng.int(-30, 30));
    }
    const chars = ['a', 'Z', '"', '\\', '/', '\n', '\t', '\b', '\f', '\r', '\u0000', '\u001f', '\u007f', ' ', 'é', '😀', '‮', 'ｚ'];
    for (let i = 0; i < 2000; i++) values.push(Array.from({ length: rng.int(0, 12) }, () => chars[rng.int(0, chars.length - 1)]).join(''));
    for (let i = 0; i < 500; i++) values.push({ [chars[rng.int(1, chars.length - 1)]!.replace('\u0000', 'n')]: [rng.int(-5, 5) / 4, { b: 'x', a: null, '😀': true, 'ｚ': 1, z: 2 }] });
    const ts = values.map((v) => canonicalJson(v));
    const out = spawnSync('php', [fileURLToPath(new URL('../../../hub-php/tests/canonical.php', import.meta.url))], { input: JSON.stringify(values), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    expect(out.stderr).toBe('');
    const phpLines = out.stdout.split('\n').slice(0, -1);
    const diffs = ts.map((t, i) => (t === phpLines[i] ? null : `${t}  vs  ${phpLines[i]}`)).filter(Boolean);
    expect(diffs.slice(0, 10)).toEqual([]);
    expect(phpLines.length).toBe(ts.length);
  });
});
