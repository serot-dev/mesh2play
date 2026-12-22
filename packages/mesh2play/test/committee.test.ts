// Mesh2Play — developed by Serot.Dev — MIT License
import { hashState } from '@mesh2play/core';
import { SimNet } from '@mesh2play/mesh';
import { Committee, type CommitteeSpec } from '@mesh2play/verified';
import { describe, expect, it } from 'vitest';

type Boss = { hp: number; hits: number };
const spec: CommitteeSpec<Boss, { damage: number }> = {
  spawn: () => ({ hp: 100_000, hits: 0 }),
  step: (b, acts) => ({ hp: b.hp - acts.reduce((n, a) => n + a.data.damage, 0), hits: b.hits + acts.length }),
};

/** Keepers that may hold the boss and fighters that only hit it, all linked, on a simulated network. */
function fight(seed: number, keepers = 5, fighters = 6, size = 3) {
  const sim = new SimNet({ seed, detectMs: 3000 });
  const ids = [...Array(keepers + fighters).keys()].map((i) => (i < keepers ? `k${i}` : `f${i}`));
  const links = new Map(ids.map((id) => [id, sim.add(id)]));
  for (const a of ids) for (const b of ids) if (a < b) links.get(a)!.hold(b);
  const all = new Map<string, Committee<Boss, { damage: number }>>();
  for (const id of ids) {
    const l = links.get(id)!;
    const c = new Committee<Boss, { damage: number }>({
      me: id, id: 'boss-1', spec, links: l, size, tickMs: 100, leaseMs: 1000, now: () => sim.t,
      // Those linked now that may keep it (the keepers), itself too: one whose network went is still
      // linked until its links are found closed.
      candidates: () => [id, ...l.peers].filter((p) => p.startsWith('k')).map((p) => ({ id: p })),
    });
    l.onMessage((from, m) => c.receive(from, m));
    all.set(id, c);
  }
  let sent = 0;
  const run = (ms: number, hitEvery = 0) =>
    sim.run(ms, (t) => {
      if (t % 50 === 0) for (const [id, c] of all) if (sim.isUp(id)) c.tick();
      if (hitEvery && t % hitEvery === 0)
        for (const [id, c] of all)
          if (id.startsWith('f') && sim.isUp(id)) {
            c.act({ name: 'hit', data: { damage: 5 } });
            sent++;
          }
    });
  const up = () => [...all].filter(([id]) => sim.isUp(id) && id.startsWith('k')).map(([, c]) => c);
  const leaders = () => up().filter((c) => c.isLeader);
  return { sim, all, run, up, leaders, sent: () => sent, links };
}

describe('Committee: a shared thing kept by a few', () => {
  it('one leads, the others run each tick too and agree; every hit counts once', () => {
    const f = fight(1);
    f.run(3000);
    expect(f.leaders().length).toBe(1);
    const leader = f.leaders()[0]!;
    expect(leader.members.length).toBe(3);
    f.run(10_000, 500);
    f.run(2000);
    const keepers = f.up().filter((c) => leader.members.includes((c as unknown as { o: { me: string } }).o.me));
    expect(keepers.length).toBe(3);
    // The same state everywhere in the committee, and every hit in it once.
    expect(new Set(keepers.map((c) => hashState(c.state))).size).toBe(1);
    expect(leader.state.hits).toBe(f.sent());
    expect(leader.state.hp).toBe(100_000 - 5 * f.sent());
    expect(leader.confirmed).toBeGreaterThan(leader.at - 5);
  });

  it('its leader crashes, or its network goes without a word, in the middle of the fight: another takes over within two leases, no hit lost or counted twice', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const f = fight(seed);
      f.run(3000, 500);
      const old = f.leaders()[0]!;
      const oldId = old.members[0]!;
      if (seed % 2) f.sim.crash(oldId);
      else f.sim.vanish(oldId);
      const crashedAt = f.sim.t;
      let backAt = -1;
      for (let i = 0; i < 60 && backAt < 0; i++) {
        f.run(100, 500);
        if (f.leaders().length === 1 && f.leaders()[0]!.at > old.at) backAt = f.sim.t;
      }
      expect(backAt, `seed ${seed}`).toBeGreaterThan(0);
      expect(backAt - crashedAt, `seed ${seed}`).toBeLessThanOrEqual(2500);
      f.run(8000, 500);
      f.run(2000);
      expect(f.leaders().length, `seed ${seed}`).toBe(1);
      const leader = f.leaders()[0]!;
      expect(leader.members, `seed ${seed}`).not.toContain(oldId);
      expect(leader.members.length, `seed ${seed}`).toBe(3);
      expect(leader.state.hits, `seed ${seed}`).toBe(f.sent());
      expect(leader.state.hp, `seed ${seed}`).toBe(100_000 - 5 * f.sent());
    }
  });

  it('a network split: never two leaders that both confirm, and after it every hit counts once', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const f = fight(seed);
      f.run(3000, 500);
      const leader = f.leaders()[0]!;
      const [l, a, b] = leader.members as string[];
      // The leader alone on one side with half the fighters; the rest of the committee on the other.
      const ids = [...f.all.keys()];
      const side = new Set([l!, ...ids.filter((x) => x.startsWith('f')).slice(0, 3), ...ids.filter((x) => x.startsWith('k') && x !== a && x !== b && x !== l)]);
      f.sim.split([...side], ids.filter((x) => !side.has(x)));
      const confirmed = new Map<number, Set<number>>();
      for (let i = 0; i < 80; i++) {
        f.run(100, 500);
        // A tick two members agreed on is the same tick everywhere.
        for (const c of f.up())
          if (c.confirmed === c.at) {
            const set = confirmed.get(c.at) ?? new Set();
            set.add(hashState(c.state));
            confirmed.set(c.at, set);
          }
        const terms = new Map<number, number>();
        for (const c of f.leaders()) terms.set(c.currentTerm, (terms.get(c.currentTerm) ?? 0) + 1);
        for (const n of terms.values()) expect(n, `seed ${seed}`).toBe(1);
      }
      for (const [n, set] of confirmed) expect(set.size, `seed ${seed} tick ${n}`).toBe(1);
      f.sim.heal();
      for (const x of ids) for (const y of ids) if (x < y) f.links.get(x)!.hold(y);
      f.run(6000);
      f.run(4000);
      expect(f.leaders().length, `seed ${seed}`).toBe(1);
      const now = f.leaders()[0]!;
      // Hits sent on the cut-off side reached nobody that leads: they wait, then count once.
      expect(now.state.hits, `seed ${seed}`).toBe(f.sent());
    }
  }, 60_000);
  it('a committee of two: the one left carries on at once after a lease', () => {
    const f = fight(3, 4, 4, 2);
    f.run(3000, 500);
    const old = f.leaders()[0]!;
    expect(old.members.length).toBe(2);
    f.sim.crash(old.members[0]!);
    const at = f.sim.t;
    let back = -1;
    for (let i = 0; i < 40 && back < 0; i++) {
      f.run(100, 500);
      if (f.leaders().length === 1) back = f.sim.t;
    }
    expect(back - at).toBeLessThanOrEqual(1600);
    f.run(6000, 500);
    f.run(2000);
    expect(f.leaders()[0]!.state.hits).toBe(f.sent());
  });

  it('a member that crashes is replaced by the next candidate, which gets the state and agrees', () => {
    const f = fight(4);
    f.run(3000, 500);
    const leader = f.leaders()[0]!;
    const gone = leader.members[2]!;
    f.sim.crash(gone);
    f.run(5000, 500);
    f.run(2000);
    expect(leader.isLeader).toBe(true);
    expect(leader.members).not.toContain(gone);
    expect(leader.members.length).toBe(3);
    const fresh = f.all.get(leader.members[2]!)!;
    expect(hashState(fresh.state)).toBe(hashState(leader.state));
    expect(leader.confirmed).toBeGreaterThan(leader.at - 5);
  });

  it("the thing's random numbers are the same on every member, so their ticks agree", () => {
    const sim = new SimNet({ seed: 9 });
    const ids = ['k0', 'k1', 'k2'];
    const links = new Map(ids.map((id) => [id, sim.add(id)]));
    for (const a of ids) for (const b of ids) if (a < b) links.get(a)!.hold(b);
    const roll: CommitteeSpec<{ sum: number }, never> = { spawn: () => ({ sum: 0 }), step: (s, _a, _n, ctx) => ({ sum: s.sum + Math.floor(ctx.random() * 6) + 1 }) };
    const cs = ids.map((id) => {
      const l = links.get(id)!;
      const c = new Committee({ me: id, id: 'dice', spec: roll, links: l, now: () => sim.t, candidates: () => ids.map((p) => ({ id: p })) });
      l.onMessage((from, m) => c.receive(from, m));
      return c;
    });
    sim.run(5000, (t) => t % 50 === 0 && cs.forEach((c) => c.tick()));
    const leader = cs.find((c) => c.isLeader)!;
    expect(leader.confirmed).toBeGreaterThan(30);
    for (const c of cs) expect(c.confirmed).toBeGreaterThan(leader.at - 5);
  });
});
