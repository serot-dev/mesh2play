// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * A world boss fought by a crowd in one open world (see examples/worldboss): every player owns its
 * hero, a committee of the players guarding the lair keeps the boss, and its leader crashes halfway.
 * The example runs the same with more players (`npx tsx examples/worldboss/run.ts 300`).
 */
import { describe, expect, it } from 'vitest';
import { runWorldBoss } from '../../../examples/worldboss/worldboss';

describe('world boss kept by a crowd', () => {
  it('every hit counts once, every chest goes to one player, and the crowd follows the next leader within seconds', async () => {
    const r = await runWorldBoss({ players: 80, seed: 7 });
    expect(r.result).toBe('victory');
    expect(r.committee.size).toBeGreaterThanOrEqual(3);
    expect(r.committee.crashAt).not.toBeNull();
    expect(r.committee.followedMs).not.toBeNull();
    expect(r.committee.followedMs!).toBeLessThanOrEqual(5000);
    // Nobody saw the boss stop: every screen runs it on to the tick due by the clock (and its
    // substitute predicts) while the next leader takes over.
    expect(r.committee.stallMs!).toBeLessThanOrEqual(300);
    expect(r.committee.back).toBe(0); // nobody saw an older state of it, whoever came into its committee or left it
    expect(r.committee.fewestAfter).toBe(r.committee.size); // it took another member
    // One count on every screen: every hit sent, but perhaps the last one the crashed leader sent.
    expect(r.hits.shown).toHaveLength(1);
    const lost = r.hits.sent - r.hits.shown[0]!;
    expect(lost).toBeGreaterThanOrEqual(0);
    expect(lost).toBeLessThanOrEqual(1);
    expect(r.chests.picked).toBe(r.chests.dropped);
    expect(r.chests.disputed).toBe(0);
    expect(r.attacks).toBeGreaterThan(0);
    expect(r.dodged).toBeGreaterThan(0);
    expect(r.fresh).toBeGreaterThan(0.97);
    // Those near each player are drawn one by one, where they are.
    expect(r.near.seen / r.near.checks).toBeGreaterThan(0.97);
    expect(r.near.error).toBeLessThan(0.5);
    // The leader's home connection carries the trees' roots: tens of messages a second, not one per player.
    expect(r.rootPerSecond).toBeLessThan(150);
  }, 240_000);
});
