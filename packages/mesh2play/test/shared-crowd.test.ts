// Mesh2Play — developed by Serot.Dev — MIT License
import { Rng } from '@mesh2play/core';
import { SimNet } from '@mesh2play/mesh';
import { publicKeyOf, signValue, verifyValue } from '@mesh2play/trust';
import type { CommitteeSpec } from '@mesh2play/verified';
import { describe, expect, it } from 'vitest';
import { SharedCrowd } from '../src/shared-crowd';

type Boss = { hp: number; dmg: number };
const spec: CommitteeSpec<Boss, never> = {
  spawn: () => ({ hp: 1_000_000, dmg: 0 }),
  step: (b, _acts, _near, ctx) => {
    let d = 0;
    for (const n of ctx.added.values()) d += n;
    return { hp: b.hp - d, dmg: b.dmg + d };
  },
};

/**
 * Five keepers near a world boss (all linked) and a crowd that follows it through its trees, each
 * linked with a few others and one keeper, on a simulated network; everything signed and checked.
 */
function world(seed: number, crowd = 120) {
  const sim = new SimNet({ seed, detectMs: 3000 });
  const rng = new Rng(seed * 7 + 1);
  const keepers = [...Array(5).keys()].map((i) => `k${i}`);
  const fans = [...Array(crowd).keys()].map((i) => `c${i}`);
  const ids = [...keepers, ...fans];
  const keys = new Map(ids.map((id) => {
    const secretKey = [...Array(32)].map(() => rng.int(0, 255).toString(16).padStart(2, '0')).join('');
    return [id, { secretKey, publicKey: publicKeyOf(secretKey) }] as const;
  }));
  const verify = (p: string, v: unknown, s: string) => !!keys.get(p) && verifyValue(keys.get(p)!.publicKey, v, s);
  const links = new Map(ids.map((id) => [id, sim.add(id)]));
  for (const a of keepers) for (const b of keepers) if (a < b) links.get(a)!.hold(b);
  for (const f of fans) {
    links.get(f)!.hold(keepers[rng.int(0, keepers.length - 1)]!);
    for (let i = 0; i < 5; i++) {
      const o = fans[rng.int(0, fans.length - 1)]!;
      if (o !== f) links.get(f)!.hold(o);
    }
  }
  const all = new Map<string, SharedCrowd<Boss, never>>();
  for (const id of ids) {
    const l = links.get(id)!;
    const x = new SharedCrowd<Boss, never>({
      me: id, id: 'boss', spec, size: 3, tickMs: 100, leaseMs: 1000, now: () => sim.t,
      links: l,
      // The keepers are the ones near it: each may keep it, and knows the others that may.
      candidates: () => [...(id.startsWith('k') ? [id] : []), ...l.peers.filter((p) => p.startsWith('k'))].map((p) => ({ id: p })),
      sign: (v) => signValue(keys.get(id)!.secretKey, v),
      verify,
    });
    l.onMessage((from, m) => x.receive(from, m));
    l.onStatus((peer, s) => s === 'closed' && x.trees.gone(peer));
    all.set(id, x);
  }
  const sent = new Map<string, number>();
  const run = (ms: number, hitEvery = 0) =>
    sim.run(ms, (t) => {
      if (t % 50 === 0) for (const [id, x] of all) if (sim.isUp(id)) x.tick();
      if (t % 100 === 0) for (const [id, x] of all) if (sim.isUp(id)) x.trees.tick();
      if (hitEvery && t % hitEvery === 0)
        for (const f of fans)
          if (sim.isUp(f)) {
            all.get(f)!.add(3);
            sent.set(f, (sent.get(f) ?? 0) + 3);
          }
    });
  const leaders = () => keepers.filter((k) => sim.isUp(k) && all.get(k)!.committee.isLeader);
  return { sim, all, run, keepers, fans, sent, leaders, links, verify };
}

/** Each fault once in a run of the tests; every seed with `CROWD_ALL=1`. */
const ALL = !!process.env.CROWD_ALL;
const FAULTS = ([[1, 'crash'], [2, 'vanish'], [3, 'slow'], [4, 'crash'], [5, 'vanish'], [6, 'slow']] as const).slice(0, ALL ? 6 : 3);

describe('A world boss followed by a crowd: committee and trees together', () => {
  for (const [seed, fault] of FAULTS) {
    it(`its leader ${fault === 'slow' ? 'slows down (800 ms late)' : fault === 'crash' ? 'crashes' : 'vanishes'} in the fight (seed ${seed}): the crowd follows the new one within seconds, nobody follows a false root, every hit counts once`, () => {
      const w = world(seed);
      w.run(6000, 500);
      expect(w.leaders().length).toBe(1);
      const old = w.leaders()[0]!;
      const oldTerm = w.all.get(old)!.committee.currentTerm;
      // Before the fault, every player follows the leader and sees its state.
      for (const f of w.fans) expect(w.all.get(f)!.trees.root, f).toBe(old);
      if (fault === 'crash') w.sim.crash(old);
      else if (fault === 'vanish') w.sim.vanish(old);
      else w.sim.slow(old, 800);
      const at = w.sim.t;
      let followed = -1;
      for (let i = 0; i < 100 && followed < 0; i++) {
        w.run(100, 500);
        const now = w.leaders().filter((k) => k !== old);
        if (now.length === 1 && w.fans.every((f) => w.all.get(f)!.trees.root === now[0] && (w.all.get(f)!.seen?.term ?? 0) > oldTerm)) followed = w.sim.t;
      }
      expect(followed, 'the crowd follows the new leader').toBeGreaterThan(0);
      expect(followed - at).toBeLessThanOrEqual(6000);
      if (process.env.CROWD_SHOW) console.log(`${fault} (seed ${seed}): the whole crowd follows the new leader ${followed - at} ms after the fault`);
      w.run(6000, 500);
      // Hits stop; everything sent arrives.
      w.run(8000);
      const leader = w.leaders().find((k) => k !== old)!;
      const keep = w.all.get(leader)!.committee;
      let total = 0;
      for (const f of w.fans) {
        expect(keep.countedOf(f), f).toBe(w.sent.get(f));
        total += w.sent.get(f)!;
      }
      expect(keep.state.dmg).toBe(total);
      for (const f of w.fans) expect((w.all.get(f)!.seen!.s as Boss).dmg, f).toBe(total);
      // Nobody waits: every player heard the boss in the last half second.
      for (const f of w.fans) expect(w.sim.t - w.all.get(f)!.heard, f).toBeLessThan(500);
    }, 120_000);
  }

  it('a network split (the leader and part of the crowd on one side, most of the committee on the other): one side goes on, nobody follows two roots, and after it every hit counts once', () => {
    for (const seed of ALL ? [7, 8, 9] : [7]) {
      const w = world(seed, 80);
      w.run(6000, 500);
      const old = w.leaders()[0]!;
      const members = w.all.get(old)!.committee.members;
      const side = new Set([old, ...w.keepers.filter((k) => !members.includes(k)), ...w.fans.slice(0, 40)]);
      w.sim.split([...side], [...w.all.keys()].filter((x) => !side.has(x)));
      w.run(8000, 500);
      // On the side with most of the committee, a new leader, followed by its crowd.
      const other = w.leaders().filter((k) => !side.has(k));
      expect(other.length, `seed ${seed}`).toBe(1);
      w.sim.heal();
      for (const [a, l] of w.links) for (const p of w.links.keys()) if (a < p && (a.startsWith('k') && p.startsWith('k'))) l.hold(p);
      w.run(8000, 500);
      w.run(10_000);
      const leaders = w.leaders();
      expect(leaders.length, `seed ${seed}`).toBe(1);
      const keep = w.all.get(leaders[0]!)!.committee;
      for (const f of w.fans) expect(w.all.get(f)!.trees.root, `seed ${seed} ${f}`).toBe(leaders[0]);
      let total = 0;
      for (const f of w.fans) {
        expect(keep.countedOf(f), `seed ${seed} ${f}`).toBe(w.sent.get(f));
        total += w.sent.get(f)!;
      }
      for (const f of w.fans) expect((w.all.get(f)!.seen!.s as Boss).dmg, `seed ${seed} ${f}`).toBe(total);
    }
  }, 180_000);
});
