// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * A world boss fought by a crowd spread over elastic sectors (see examples/worldboss):
 * every hero has exactly one owner, the boss owner sees tens of messages per tick,
 * every player sees what is around it, and every chest and award reaches the hub once.
 * The example runs the same with 2000 players (`npx tsx examples/worldboss/run.ts 2000`).
 */
import { describe, expect, it } from 'vitest';
import { runWorldBoss } from '../../../examples/worldboss/worldboss';

describe('world boss with a crowd', () => {
  it('splits the crowd, keeps one owner per hero, survives host crashes, and finishes with consistent loot', async () => {
    const r = await runWorldBoss({ players: 150, seed: 'ci', crashHosts: true });
    expect(r.result).toBe('victory');
    expect(r.ownershipErrors).toBe(0);
    // Two hosts crash at half health (the busiest operator node and player host): standbys take over.
    expect(r.crash!.takeovers).toHaveLength(r.crash!.hosts.length);
    expect(r.crash!.orphanMs).toBeLessThanOrEqual(600); // heroes without an owner for at most ~0.5 s
    expect(r.crash!.affectedFreezeMs).toBeLessThan(1500); // the players of a crashed host feel a short freeze
    expect(r.handoffs).toBeGreaterThan(100); // heroes cross borders all the time
    expect(r.bossDamage + r.lateDamage).toBe(r.heroDamage); // every hit counted once
    expect(r.bossInPerTick).toBeLessThan(10); // sector hosts aggregate: not one message per player
    expect(r.chests.claimed).toBe(r.chests.dropped);
    expect(r.hubMismatches).toBe(0);
    for (const l of r.latency) if (l.players) expect(l.p50, l.profile).toBeLessThan(250);
    expect(r.latency.find((l) => l.profile === 'fibre')!.p50).toBeLessThan(90);
    expect(r.positionError.nearMean).toBeLessThan(1);
    expect(r.downKbps.max).toBeLessThan(256);
    expect(r.farthestSeen).toBeLessThanOrEqual(r.aoi + 4); // nobody receives heroes far away (anti-maphack)
    // Players close to each other see each other, also across a border and while sectors are re-cut.
    expect(r.near.missed / r.near.checks).toBeLessThan(0.02);
    expect(r.near.crossMissed / r.near.crossChecks).toBeLessThan(0.02);
  }, 240_000);
});
