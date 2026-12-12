// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * The crowd example (examples/crowd): 3,150 players around one boss, hosts growing and
 * shrinking with the crowd, four hosts leaving mid-fight.
 */
import { describe, expect, it } from 'vitest';
import { crowd } from '../../../examples/crowd/crowd';

describe('a crowd in one spot', () => {
  it('every hit across hosts lands exactly once, and no host uploads more than a home connection', () => {
    const r = crowd();
    expect(r.sent).toBeGreaterThan(20_000);
    expect(r.applied).toBe(r.sent);
    expect(r.twice).toBe(0);
    expect(r.gaveUp).toBe(0);
    const peak = r.samples.reduce((a, s) => (s.players > a.players ? s : a));
    expect(peak.players).toBeGreaterThan(3000);
    expect(peak.maxUp).toBeLessThan(500_000);
    expect(peak.singleUp).toBeGreaterThan(10 * peak.maxUp); // one host for all would need 10× more
    expect(r.samples.at(-1)!.shards).toBeLessThan(10); // and the hosts go away with the crowd
  });
});
