// Mesh2Play — developed by Serot.Dev — MIT License
/** Rate limiting groups IPv6 by /64, identically in the Node and PHP hubs. */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { rateKey } from '../src/create-hub';

const cases: [string, string][] = [
  ['1.2.3.4', '1.2.3.4'], ['::1', '0000000000000000::/64'], ['2001:db8::1', '20010db800000000::/64'],
  ['2001:db8:0:0:1::5', '20010db800000000::/64'], ['2001:0db8:0000:0001:ffff::', '20010db800000001::/64'],
  ['[2001:db8::1]:443', '20010db800000000::/64'], ['::ffff:1.2.3.4', '1.2.3.4'], ['::ffff:c000:201', '192.0.2.1'],
  ['fe80::1%eth0', 'fe80000000000000::/64'], ['2001:DB8::A', '20010db800000000::/64'], ['1:2:3:4:5:6:1.2.3.4', '0001000200030004::/64'],
  ['garbage', 'garbage'], ['1::2::3', '1::2::3'], ['2001:db8:1:2:3:4:5:6:7', '2001:db8:1:2:3:4:5:6:7'], ['::ffff:999.1.1.1', '::ffff:999.1.1.1'], ['local', 'local'],
];

describe('rateKey', () => {
  it('groups IPv6 by /64 and maps IPv4-in-IPv6 to IPv4', () => {
    for (const [ip, key] of cases) expect(rateKey(ip), ip).toBe(key);
  });
  it.skipIf(spawnSync('php', ['-v']).status !== 0)('the PHP hub gives the same keys', () => {
    const out = spawnSync('php', [fileURLToPath(new URL('../../../hub-php/tests/rate-key.php', import.meta.url)), ...cases.map((c) => c[0])], { encoding: 'utf8' });
    expect(out.stdout.trim().split('\n')).toEqual(cases.map((c) => c[1]));
  });
});
