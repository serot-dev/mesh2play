// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { CrowdShards } from '../src/crowd';

const hosts = Array.from({ length: 80 }, (_, i) => `h${i}`);
const ids = Array.from({ length: 2000 }, (_, i) => i);

describe('CrowdShards', () => {
  it('grows and shrinks with the crowd, without flapping at the edge', () => {
    const c = new CrowdShards({ perShard: 60 });
    expect(c.update(10, hosts).added).toEqual(['h0']);
    c.update(2000, hosts);
    expect(c.shards).toHaveLength(34); // ceil(2000 / 60)
    c.update(1990, hosts);
    expect(c.shards).toHaveLength(34); // a few leave: no change
    c.update(1400, hosts);
    expect(c.shards.length).toBeLessThan(34);
    expect(c.shards.length).toBeGreaterThanOrEqual(Math.ceil(1400 / 60));
    const n = c.shards.length;
    c.update(n * 60 - 5, hosts);
    c.update(n * 60 + 5, hosts);
    c.update(n * 60 - 5, hosts);
    expect(c.shards.length).toBeLessThanOrEqual(n + 1); // up once at most, not up and down
    c.update(0, hosts);
    expect(c.shards).toEqual(['h0']); // the anchor stays to the end
  });

  it('a host joining or leaving moves only its own share of players', () => {
    const c = new CrowdShards({ perShard: 60 });
    c.update(1800, hosts); // 30 shards
    const before = c.toJSON();
    c.update(1861, hosts); // 32: two more
    const moved = c.moves(before, ids);
    expect(moved.length).toBeLessThan(ids.length * 0.12); // ~2/32 of them, not everyone
    expect(moved.every(([, , to]) => to === 'h30' || to === 'h31')).toBe(true);
    // A host drops (its machine left): a new one takes its slot, so only its players move, all
    // to the newcomer, and the anchor does not change.
    const mid = c.toJSON();
    const gone = c.shards[5]!;
    c.update(1861, hosts.filter((h) => h !== gone));
    expect(c.anchor()).toBe('h0');
    const m2 = c.moves(mid, ids);
    expect(m2.every(([, from, to]) => from === gone && to === 'h32')).toBe(true);
    expect(m2.length).toBe(ids.filter((i) => CrowdShards.ownerIn(mid.shards, i) === gone).length);
  });

  it('spreads players evenly and says when there are not enough hosts', () => {
    const c = new CrowdShards({ perShard: 60 });
    c.update(2000, hosts);
    const load = new Map<string, number>();
    for (const i of ids) load.set(c.ownerOf(i), (load.get(c.ownerOf(i)) ?? 0) + 1);
    expect(Math.max(...load.values())).toBeLessThan(60 * 1.6);
    expect(c.update(5000, hosts.slice(0, 40)).overloaded).toBe(true);
    expect(c.shards).toHaveLength(40);
  });

  it('every node agrees from the published layout; a bad layout is refused', () => {
    const a = new CrowdShards();
    a.update(700, hosts);
    const b = new CrowdShards();
    b.load(JSON.parse(JSON.stringify(a.toJSON())));
    expect(ids.every((i) => a.ownerOf(i) === b.ownerOf(i))).toBe(true);
    expect(b.peersOf(b.anchor())).toHaveLength(b.shards.length - 1);
    expect(() => b.load({ shards: ['x', 'x'] })).toThrow();
    expect(() => b.load({ shards: [1 as unknown as string] })).toThrow();
  });

  it('a host leaving with nobody to replace it: the last slot fills the hole', () => {
    const c = new CrowdShards({ perShard: 60 });
    const few = hosts.slice(0, 10);
    c.update(600, few);
    const before = c.toJSON();
    c.update(600, few.filter((h) => h !== 'h3'));
    expect(c.shards).toHaveLength(9);
    expect(c.shards[3]).toBe('h9');
    expect(ids.every((i) => c.shards.includes(c.ownerOf(i)))).toBe(true);
    // Only the leaver's players and the last slot's players move.
    expect(c.moves(before, ids).every(([, from]) => from === 'h3' || from === 'h9')).toBe(true);
  });

  it('odd crowd sizes are answered at once', () => {
    const c = new CrowdShards({ perShard: 0, maxShards: 0 });
    const t0 = performance.now();
    c.update(1e9, ['a', 'b']);
    c.update(NaN, ['a', 'b']);
    c.update(-5, ['a']);
    expect(performance.now() - t0).toBeLessThan(50);
    expect(c.shards).toEqual(['a']);
  });
});

