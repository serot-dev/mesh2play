// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * A raid boss fought to the end in a realistic environment (see examples/raid):
 * six connections from fibre to another continent, loss, jitter, duplicates,
 * a player outage, the committee's leader crashing and the other member taking
 * over, the crashed player rejoining, three judges auditing every tick, and loot
 * granted through the hub (the PHP hub too when M2P_PHP_HUB is set).
 */
import { describe, expect, it } from 'vitest';
import { PROFILES, TICK_MS, runRaid, type RaidReport } from '../../../examples/raid/raid';

const consistent = (r: RaidReport) => {
  expect(r.divergences).toBe(0); // the leader, the other member and three judges agree on every tick
  expect(r.ghosts).toBe(0); // nobody keeps seeing entities that are gone
  expect(r.duplicates).toBe(0); // every award reached the hub exactly once
};

describe('raid, fought to the end', { timeout: 30_000 }, () => {
  it('without incidents: victory, every player at the latency of their own connection', async () => {
    const r = await runRaid({ seed: 'raid-1', hostCrash: false });
    expect(r.result).toBe('victory');
    consistent(r);
    expect(r.revives).toBeGreaterThan(0); // the boss kills someone; a healer brings them back
    expect(r.host).toBe('fibre'); // it leads: the lowest latency to the others, as measured by them
    for (const l of r.latency) {
      const p = PROFILES.find((x) => x.name === l.name)!;
      // press → seen = round trip + waiting for the next tick + jitter: nothing else is added (the other member confirms apart).
      expect(l.p50, l.name).toBeLessThanOrEqual(l.rttToHost + TICK_MS + 2 * p.jitterMs + 10);
      expect(l.kbps, l.name).toBeLessThan(32); // DeltaCodec: a few kbit/s per player
    }
    // Every award is on the hub: personal gold for all, one shared item for one player.
    const gold = Object.values(r.hub).map((h) => h.gold);
    expect(gold.every((g) => g >= 200 && g <= 400)).toBe(true);
    expect(r.loot.awards.filter((a) => a.from === 'shared')).toHaveLength(1);
  });

  it('a slow or lossy player never slows down the others', async () => {
    const fast = PROFILES.filter((p) => ['fibre', 'cable', 'wifi', 'dsl'].includes(p.name));
    const alone = await runRaid({ seed: 'raid-2', hostCrash: false, profiles: fast, difficulty: 0.6 });
    const mixed = await runRaid({ seed: 'raid-2', hostCrash: false });
    for (const name of ['cable', 'dsl']) {
      const a = alone.latency.find((l) => l.name === name)!, m = mixed.latency.find((l) => l.name === name)!;
      expect(Math.abs(a.p50 - m.p50), name).toBeLessThanOrEqual(10);
    }
  });

  it('the leader crashes mid-fight: the other member takes over, the player rejoins, the fight ends consistently', async () => {
    for (const seed of ['raid-1', 'raid-3']) {
      const r = await runRaid({ seed, hostCrash: true });
      expect(r.failoverAt).not.toBeNull();
      expect(r.result).toBe('victory');
      consistent(r);
      // The crash feels like a lag spike under a second, and no confirmed action is lost.
      for (const [name, ms] of Object.entries(r.freezeMs)) expect(ms, name).toBeLessThan(1000);
      expect(r.lostPresses).toBe(0);
      const crashed = r.latency.find((l) => l.name === r.host)!;
      expect(crashed.presses).toBeGreaterThan(100); // it played again after rejoining
    }
  });

  it('a cheating client cannot act faster than the rules allow or break anyone else', async () => {
    const honest = await runRaid({ seed: 'raid-1', hostCrash: false });
    const cheat = await runRaid({ seed: 'raid-1', hostCrash: false, cheat: true });
    consistent(cheat);
    expect(cheat.result).toBe('victory');
    // One action per global cooldown, whatever it sends: at most one second's worth per second.
    const perSecond = (r: RaidReport) => r.done.wifi!.dmg / r.seconds;
    expect(perSecond(cheat)).toBeLessThanOrEqual(perSecond(honest) * 1.25);
    expect(cheat.done.wifi!.heal).toBe(0); // heals aimed at the boss or at nobody do nothing
    for (const name of ['cable', 'dsl']) {
      const a = honest.latency.find((l) => l.name === name)!, c = cheat.latency.find((l) => l.name === name)!;
      expect(Math.abs(a.p50 - c.p50), name).toBeLessThanOrEqual(10);
    }
  });

  it.skipIf(!process.env.M2P_PHP_HUB)('the same raid with the PHP hub', async () => {
    const r = await runRaid({ seed: 'raid-1', hostCrash: true, phpHub: process.env.M2P_PHP_HUB });
    expect(r.result).toBe('victory');
    consistent(r);
  }, 60_000);
});
