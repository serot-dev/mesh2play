// Mesh2Play — developed by Serot.Dev — MIT License
import { Rng, hashState } from '@mesh2play/core';
import { SimNet } from '@mesh2play/mesh';
import { publicKeyOf, signValue, verifyValue } from '@mesh2play/trust';
import { COMMITTEE_TAG, Committee, checkMandate, type CommitteeSpec, type Mandate, type Outcome } from '@mesh2play/verified';
import { describe, expect, it } from 'vitest';

type Boss = { hp: number; hits: number; dmg: number };
const spec: CommitteeSpec<Boss, { damage: number }> = {
  spawn: () => ({ hp: 100_000, hits: 0, dmg: 0 }),
  // Hits as actions, and what each player added (its total grew): each counted once.
  step: (b, acts, _near, ctx) => {
    let added = 0;
    for (const n of ctx.added.values()) added += n;
    return { hp: b.hp - acts.reduce((n, a) => n + a.data.damage, 0) - added, hits: b.hits + acts.length, dmg: b.dmg + added };
  },
};

/** Device keys from a seed (a player's id stays short; its key signs). */
function keysOf(seed: number, ids: readonly string[]) {
  const rng = new Rng(seed);
  return new Map(ids.map((id) => {
    const secretKey = [...Array(32)].map(() => rng.int(0, 255).toString(16).padStart(2, '0')).join('');
    return [id, { secretKey, publicKey: publicKeyOf(secretKey) }] as const;
  }));
}

/**
 * Keepers that may hold the boss and fighters that only hit it, all linked, on a simulated
 * network. `add`: the fighters' hits go as their totals (`add`) instead of actions; `signed`:
 * votes, committees and totals signed and checked.
 */
function fight(seed: number, keepers = 5, fighters = 6, size = 3, o: { add?: boolean; signed?: boolean; detectMs?: number; latency?: { base: number; jitter: number }; predict?: 'always' | 'late'; far?: Record<string, number> } = {}) {
  const sim = new SimNet({ seed, detectMs: o.detectMs ?? 3000, ...(o.latency ? { latency: o.latency } : {}) });
  const ids = [...Array(keepers + fighters).keys()].map((i) => (i < keepers ? `k${i}` : `f${i}`));
  const keys = keysOf(seed, ids);
  const verify = (p: string, v: unknown, sig: string) => !!keys.get(p) && verifyValue(keys.get(p)!.publicKey, v, sig);
  const links = new Map(ids.map((id) => [id, sim.add(id)]));
  for (const a of ids) for (const b of ids) if (a < b) links.get(a)!.hold(b);
  const all = new Map<string, Committee<Boss, { damage: number }>>();
  for (const id of ids) {
    const l = links.get(id)!;
    const c = new Committee<Boss, { damage: number }>({
      me: id, id: 'boss-1', spec, links: l, size, tickMs: 100, leaseMs: 1000, now: () => sim.t,
      ...(o.predict ? { predict: o.predict } : {}),
      ...(o.far ? { latency: (m: string) => o.far![m] } : {}),
      ...(o.signed ? { sign: (v: unknown) => signValue(keys.get(id)!.secretKey, v), verify } : {}),
      // Those linked now that may keep it (the keepers), itself too: one whose network went is still
      // linked until its links are found closed.
      candidates: () => [id, ...l.peers].filter((p) => p.startsWith('k')).map((p) => ({ id: p })),
    });
    l.onMessage((from, m) => c.receive(from, m));
    all.set(id, c);
  }
  let sent = 0;
  const added = new Map<string, number>();
  const run = (ms: number, hitEvery = 0) =>
    sim.run(ms, (t) => {
      if (t % 50 === 0) for (const [id, c] of all) if (sim.isUp(id)) c.tick();
      if (hitEvery && t % hitEvery === 0)
        for (const [id, c] of all)
          if (id.startsWith('f') && sim.isUp(id)) {
            if (o.add) {
              c.add(3);
              added.set(id, (added.get(id) ?? 0) + 3);
            } else c.act({ name: 'hit', data: { damage: 5 } });
            sent++;
          }
    });
  const up = () => [...all].filter(([id]) => sim.isUp(id) && id.startsWith('k')).map(([, c]) => c);
  const leaders = () => up().filter((c) => c.isLeader);
  return { sim, all, run, up, leaders, sent: () => sent, added, links, keys, verify };
}

const meOf = (c: Committee<never, never> | Committee<Boss, { damage: number }> | object) => (c as unknown as { o: { me: string } }).o.me;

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

  it('its leader crashes or vanishes: every member shows the thing going on (predicted) within a few ticks, its substitute takes over within a second and carries on from what it predicted, every hit once', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const f = fight(seed, 5, 6, 3, { detectMs: 30_000 });
      // (Hits once the links are open: one sent before reaches nobody.)
      f.run(400);
      f.run(2600, 200);
      const old = f.leaders()[0]!;
      const oldId = meOf(old);
      const sub = old.substitute!;
      expect(sub, `seed ${seed}`).toBe(old.members[1]);
      // What each member of the committee shows, and when it changed.
      const seen = new Map<string, { at: number; n: number }[]>();
      for (const m of old.members) if (m !== oldId) {
        const list: { at: number; n: number }[] = [];
        seen.set(m, list);
        f.all.get(m)!.onView((_, n) => list.push({ at: f.sim.t, n }));
      }
      if (seed % 2) f.sim.crash(oldId);
      else f.sim.vanish(oldId);
      const at = f.sim.t;
      let backAt = -1;
      for (let i = 0; i < 40 && backAt < 0; i++) {
        f.run(50, 200);
        const ls = f.leaders();
        if (ls.length === 1 && meOf(ls[0]!) !== oldId) backAt = f.sim.t;
      }
      expect(backAt - at, `seed ${seed}`).toBeLessThanOrEqual(1000);
      expect(meOf(f.leaders()[0]!), `seed ${seed}`).toBe(sub);
      f.run(2000, 200);
      for (const [m, list] of seen) {
        // Never more than 400 ms without something new to show, and the new leader never went back.
        let gap = 0;
        for (let i = 1; i < list.length; i++) gap = Math.max(gap, list[i]!.at - list[i - 1]!.at);
        gap = Math.max(gap, list[0]!.at - at);
        expect(gap, `seed ${seed} ${m}`).toBeLessThanOrEqual(400);
        if (m === sub) for (let i = 1; i < list.length; i++) expect(list[i]!.n, `seed ${seed}`).toBeGreaterThanOrEqual(list[i - 1]!.n);
      }
      f.run(6000, 200);
      f.run(2000);
      const leader = f.leaders()[0]!;
      expect(f.leaders().length, `seed ${seed}`).toBe(1);
      expect(leader.state.hits, `seed ${seed}`).toBe(f.sent());
      expect(leader.state.hp, `seed ${seed}`).toBe(100_000 - 5 * f.sent());
      for (const m of leader.members) expect(f.all.get(m)!.late, `seed ${seed}`).toBe(false);
    }
  });

  it('every member shows the tick due by the clock, never waiting for the leader\'s, and nothing it showed goes back (hits as actions and as totals)', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) for (const add of [false, true]) {
      const f = fight(seed, 5, 6, 3, { add, latency: { base: 40, jitter: 30 } });
      f.run(400);
      f.run(2000, 100);
      const leader = f.leaders()[0]!;
      const members = leader.members.filter((m) => m !== meOf(leader)).map((m) => f.all.get(m)!);
      // The boss's health as each member shows it: it only goes down.
      let back = 0, behind = 0, samples = 0;
      const last = new Map<object, number>();
      for (const c of members) c.onView((st) => {
        if (st.hp > (last.get(c) ?? Infinity)) back++;
        last.set(c, st.hp);
      });
      // Hits at any moment (not on the ticks): some reach a member before they reach the leader.
      for (let i = 0; i < 80; i++) {
        f.run(50, 30);
        for (const c of members) {
          samples++;
          if (c.viewAt < Math.floor((f.sim.t - c.origin) / 100)) behind++;
        }
      }
      expect(f.leaders(), `seed ${seed}`).toEqual([leader]);
      expect(behind, `seed ${seed} add ${add}: behind the clock`).toBe(0);
      expect(back, `seed ${seed} add ${add}: went back`).toBe(0);
      expect(samples).toBeGreaterThan(0);
    }
    // `predict: 'late'`: the leader's last tick while it is on time, never a prediction.
    const f = fight(1, 5, 6, 3, { latency: { base: 40, jitter: 30 }, predict: 'late' });
    f.run(400);
    f.run(2000, 100);
    const leader = f.leaders()[0]!;
    let predicted = 0;
    for (const m of leader.members) if (m !== meOf(leader)) f.all.get(m)!.onView((_, __, p) => void (p && predicted++));
    f.run(4000, 100);
    expect(predicted).toBe(0);
  });

  it('with latencies, the lead goes to the member nearest the others, handed over once (nobody waits, every hit once); near ones never change it', () => {
    for (const seed of [1, 2, 3, 4]) {
      const far = { k0: 220, k1: 200, k2: 40, k3: 70, k4: 210 };
      const f = fight(seed, 5, 6, 3, { far });
      f.run(400);
      f.run(3000, 200);
      const first = f.leaders()[0]!;
      const leaders: string[] = [meOf(first)];
      let gap = 0;
      const last = new Map<string, number>();
      for (const [id, c] of f.all) if (id.startsWith('k')) c.onView(() => {
        if (c.members.includes(id) && !c.isLeader) gap = Math.max(gap, f.sim.t - (last.get(id) ?? f.sim.t));
        last.set(id, f.sim.t);
      });
      for (let i = 0; i < 200; i++) {
        f.run(100, 200);
        const l = f.leaders();
        if (l.length === 1 && meOf(l[0]!) !== leaders[leaders.length - 1]) leaders.push(meOf(l[0]!));
      }
      f.run(2000);
      const leader = f.leaders()[0]!;
      const members = leader.members;
      // The nearest of its members leads, the next nearest is its substitute; the lead changed once at most.
      const byNear = [...members].sort((a, b) => far[a as keyof typeof far] - far[b as keyof typeof far]);
      expect(meOf(leader), `seed ${seed}`).toBe(byNear[0]);
      expect(leaders.length, `seed ${seed} ${leaders.join(' ')}`).toBeLessThanOrEqual(2);
      expect(gap, `seed ${seed}`).toBeLessThanOrEqual(200);
      expect(leader.state.hits, `seed ${seed}`).toBe(f.sent());
    }
    // Latencies within 20 ms of each other: the leader stays.
    const f = fight(1, 5, 6, 3, { far: { k0: 100, k1: 110, k2: 95, k3: 105, k4: 98 } });
    f.run(400);
    f.run(3000, 200);
    const first = meOf(f.leaders()[0]!);
    f.run(20_000, 200);
    expect(f.leaders().map(meOf)).toEqual([first]);
  });

  it('a thing nobody touches is quiet: its leader sends a tick only now and then, nobody stands, the first hit after it runs at once, and a leader that goes meanwhile is replaced', () => {
    for (const seed of [1, 2, 3]) {
      const f = fight(seed, 5, 6, 3);
      f.run(400);
      f.run(3000, 200);
      const leader = f.leaders()[0]!;
      const term = leader.currentTerm;
      // Messages a second while it is hit (every 200 ms by each fighter), and while nobody touches it.
      let from = f.sim.sent;
      f.run(3000, 200);
      const busy = (f.sim.sent - from) / 3;
      f.run(1000);
      from = f.sim.sent;
      f.run(5000);
      const quiet = (f.sim.sent - from) / 5;
      if (process.env.QUIET_SHOW) console.log(`seed ${seed}: ${busy.toFixed(0)} messages a second while hit, ${quiet.toFixed(0)} while nobody touches it`);
      expect(quiet, `seed ${seed}`).toBeLessThanOrEqual(12);
      expect(f.leaders(), `seed ${seed}`).toEqual([leader]);
      expect(leader.currentTerm, `seed ${seed}`).toBe(term);
      for (const m of leader.members) expect(f.all.get(m)!.late, `seed ${seed} ${m}`).toBe(false);
      // The first hit after it: on every member within two ticks.
      const hits = leader.state.hits;
      f.all.get('f5')!.act({ name: 'hit', data: { damage: 5 } });
      f.run(250);
      for (const m of leader.members) expect(f.all.get(m)!.state.hits, `seed ${seed} ${m}`).toBe(hits + 1);
      // Its leader goes while it is quiet: another leads within two leases, and every hit counts once.
      f.run(2000);
      const id = meOf(leader);
      f.sim.crash(id);
      const at = f.sim.t;
      let next = -1;
      for (let i = 0; i < 60 && next < 0; i++) {
        f.run(50);
        if (f.leaders().length === 1 && meOf(f.leaders()[0]!) !== id) next = f.sim.t;
      }
      expect(next - at, `seed ${seed}`).toBeLessThanOrEqual(2000);
      f.run(2000, 200);
      f.run(2000);
      expect(f.leaders()[0]!.state.hits, `seed ${seed}`).toBe(f.sent() + 1);
    }
  });

  it('a late tick of the leader replaces what was predicted: the leader stays, nothing is run twice', () => {
    for (const seed of [1, 2, 3, 4]) {
      const f = fight(seed, 5, 6, 3);
      f.run(400);
      f.run(2600, 200);
      const leader = f.leaders()[0]!;
      const id = meOf(leader);
      const term = leader.currentTerm;
      // 300 ms late, for a moment: past three ticks, short of six.
      let predicted = 0;
      for (const m of leader.members) if (m !== id) f.all.get(m)!.onView((_, __, p) => void (p && predicted++));
      f.sim.slow(id, 300);
      f.run(1000, 200);
      f.sim.slow(id, 0);
      f.run(4000, 200);
      f.run(2000);
      expect(predicted, `seed ${seed}`).toBeGreaterThan(0);
      expect(f.leaders().map(meOf), `seed ${seed}`).toEqual([id]);
      expect(leader.currentTerm, `seed ${seed}`).toBe(term);
      for (const m of leader.members) {
        const c = f.all.get(m)!;
        expect(c.late, `seed ${seed}`).toBe(false);
        expect(hashState(c.state), `seed ${seed}`).toBe(hashState(leader.state));
      }
      expect(leader.state.hits, `seed ${seed}`).toBe(f.sent());
    }
  });

  it('its substitute crashes: within a second the next member is the substitute, and the leader goes on', () => {
    for (const seed of [1, 2, 3]) {
      const f = fight(seed, 5, 4, 3);
      f.run(3000, 500);
      const leader = f.leaders()[0]!;
      const sub = leader.substitute!;
      f.sim.crash(sub);
      const at = f.sim.t;
      let next = -1;
      for (let i = 0; i < 30 && next < 0; i++) {
        f.run(50, 500);
        if (leader.substitute && leader.substitute !== sub) next = f.sim.t;
      }
      expect(next - at, `seed ${seed}`).toBeLessThanOrEqual(1000);
      expect(f.leaders(), `seed ${seed}`).toEqual([leader]);
      // Every member knows the new substitute (it is in the committee the leader signed).
      const members = [...leader.members];
      f.run(500, 500);
      for (const m of leader.members) if (f.sim.isUp(m) && members.includes(m)) expect(f.all.get(m)!.substitute, `seed ${seed} ${m}`).toBe(leader.substitute);
    }
  });

  it('a member that only lost its link to the leader cannot unseat it: the others still hear the leader, and the leader votes for nobody', () => {
    const f = fight(4, 5, 4, 3);
    f.run(3000, 500);
    const leader = f.leaders()[0]!;
    const id = meOf(leader);
    const term = leader.currentTerm;
    const cut = leader.members[2]!;
    f.sim.split([cut], [id]);
    f.run(4000, 500);
    expect(f.leaders().map(meOf)).toEqual([id]);
    expect(leader.currentTerm).toBe(term);
  });

  it('a committee of five confirms a tick only once most of it has it: a leader with one member left confirms nothing, and the rest elect one that has every confirmed tick', () => {
    for (const seed of [1, 2, 3]) {
      const f = fight(seed, 6, 4, 5);
      f.run(3000, 500);
      const leader = f.leaders()[0]!;
      expect(leader.members.length).toBe(5);
      const [l, a, ...rest] = leader.members as string[];
      const ids = [...f.all.keys()];
      const side = [l!, a!, ...ids.filter((x) => x.startsWith('f'))];
      f.sim.split(side, ids.filter((x) => !side.includes(x)));
      const before = leader.confirmed;
      f.run(1500, 500);
      // The leader and one member: two of five, not most.
      expect(leader.confirmed, `seed ${seed}`).toBeLessThanOrEqual(before + 1);
      f.run(3000, 500);
      const others = rest.map((m) => f.all.get(m)!);
      expect(others.filter((c) => c.isLeader).length, `seed ${seed}`).toBe(1);
      f.sim.heal();
      for (const x of ids) for (const y of ids) if (x < y) f.links.get(x)!.hold(y);
      f.run(6000);
      f.run(3000);
      expect(f.leaders().length, `seed ${seed}`).toBe(1);
      expect(f.leaders()[0]!.state.hits, `seed ${seed}`).toBe(f.sent());
    }
  }, 60_000);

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

  it('two committees started apart that share a member (each sees only some of the keepers) become one, in the same term too, and no hit is lost', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const sim = new SimNet({ seed, detectMs: 3000 });
      const ids = ['k0', 'k1', 'k2', 'k3', 'k4', 'f5', 'f6'];
      const links = new Map(ids.map((id) => [id, sim.add(id)]));
      for (const a of ids) for (const b of ids) if (a < b) links.get(a)!.hold(b);
      // k0 and k1 know of k2 and each other; k3 and k4 too; k2 of all five.
      const sees: Record<string, string[]> = { k0: ['k0', 'k1', 'k2'], k1: ['k0', 'k1', 'k2'], k2: ['k0', 'k1', 'k2', 'k3', 'k4'], k3: ['k2', 'k3', 'k4'], k4: ['k2', 'k3', 'k4'], f5: ['k0', 'k1', 'k2'], f6: ['k2', 'k3', 'k4'] };
      const all = new Map(ids.map((id) => {
        const l = links.get(id)!;
        const c = new Committee<Boss, { damage: number }>({
          me: id, id: 'boss-1', spec, links: l, size: 3, tickMs: 100, leaseMs: 1000, now: () => sim.t,
          candidates: () => sees[id]!.map((p) => ({ id: p })),
        });
        l.onMessage((from, m) => c.receive(from, m));
        return [id, c] as const;
      }));
      let added = 0;
      sim.run(12_000, (t) => {
        if (t % 50 === 0) for (const c of all.values()) c.tick();
        if (t % 500 === 0 && t >= 2000 && t <= 9000) for (const f of ['f5', 'f6']) {
          all.get(f)!.add(3);
          added += 3;
        }
      });
      const leaders = [...all.values()].filter((c) => c.isLeader);
      expect(leaders, `seed ${seed}`).toHaveLength(1);
      // Every keeper knows who leads (the players that only hit it need not: their hits find it).
      for (const [id, c] of all) if (id.startsWith('k')) expect(c.leader, `seed ${seed} ${id}`).toBe(meOf(leaders[0]!));
      for (const m of leaders[0]!.members) expect(all.get(m)!.state.dmg, `seed ${seed}`).toBe(added);
    }
  });

  it('a newcomer that started its own committee before it saw the one there is (the same term, a lower id) gives way to it: the older state goes on, no hit lost', () => {
    for (const seed of [1, 2, 3]) {
      const sim = new SimNet({ seed, detectMs: 3000 });
      const ids = ['k0', 'k1', 'f2', 'a0'];
      const links = new Map(ids.map((id) => [id, sim.add(id)]));
      for (const a of ids) for (const b of ids) if (a < b && a !== 'a0' && b !== 'a0') links.get(a)!.hold(b);
      const all = new Map<string, Committee<Boss, { damage: number }>>();
      // a0 comes 10 s later, and at first sees nobody but itself.
      let seesOthers = false;
      const join = (id: string) => {
        const l = links.get(id)!;
        const c = new Committee<Boss, { damage: number }>({
          me: id, id: 'boss-1', spec, links: l, size: 3, tickMs: 100, leaseMs: 1000, now: () => sim.t,
          candidates: () => (id === 'a0' && !seesOthers ? ['a0'] : [id, ...l.peers].filter((p) => p !== 'f2')).map((p) => ({ id: p })),
        });
        l.onMessage((from, m) => c.receive(from, m));
        all.set(id, c);
      };
      for (const id of ['k0', 'k1', 'f2']) join(id);
      let sent = 0;
      const run = (ms: number, hits: boolean) => sim.run(ms, (t) => {
        if (t % 50 === 0) for (const c of all.values()) c.tick();
        if (hits && t % 500 === 0) {
          all.get('f2')!.act({ name: 'hit', data: { damage: 5 } });
          sent++;
        }
      });
      run(500, false);
      run(10_000, true);
      const term = [...all.values()].find((c) => c.isLeader)!.currentTerm;
      join('a0');
      run(2500, true);
      expect(all.get('a0')!.isLeader, `seed ${seed}`).toBe(true);
      expect(all.get('a0')!.currentTerm, `seed ${seed}`).toBe(term);
      seesOthers = true;
      for (const id of ['k0', 'k1', 'f2']) links.get('a0')!.hold(id);
      run(4000, true);
      run(2000, false);
      const leaders = [...all.values()].filter((c) => c.isLeader);
      expect(leaders.length, `seed ${seed}`).toBe(1);
      expect(meOf(leaders[0]!), `seed ${seed}`).not.toBe('a0');
      expect(leaders[0]!.state.hits, `seed ${seed}`).toBe(sent);
    }
  });

  it('a player that may keep it and claims to lead a higher term without a mandate takes nobody: the leader stays, nobody follows it, every hit once', () => {
    for (const how of ['x', 'b', 's'] as const) {
      const f = fight(3, 5, 4, 3, { signed: true });
      f.run(400);
      f.run(3600, 500);
      const leader = f.leaders()[0]!;
      const id = meOf(leader);
      const term = leader.currentTerm;
      // A keeper outside the committee (it may keep the boss) says it leads term 99, to everyone.
      const evil = ['k0', 'k1', 'k2', 'k3', 'k4'].find((k) => !leader.members.includes(k))!;
      const m = [evil, ...leader.members.filter((x) => x !== id)];
      for (let i = 0; i < 10; i++) {
        for (const to of f.all.keys()) if (to !== evil) {
          const body = how === 'x' ? { k: 'x', term: 99, l: evil, m } : how === 'b' ? { k: 'b', term: 99, n: leader.at + 1, m, a: [], p: [], h: 0 } : { k: 's', term: 99, n: leader.at, s: leader.state, m, c: 0, z: 0, h: 0, md: [{ i: 'boss-1', term: 99, l: evil, m, v: [[evil, 'x']] }] };
          f.links.get(evil)!.send(to, { ...body, t: COMMITTEE_TAG, i: 'boss-1' }, { reliable: true });
        }
        f.run(200, 500);
      }
      f.run(3000, 500);
      f.run(2000);
      expect(f.leaders().map(meOf), how).toEqual([id]);
      expect(leader.currentTerm, how).toBe(term);
      for (const k of leader.members) expect(f.all.get(k)!.leader, how).toBe(id);
      expect(leader.state.hits, how).toBe(f.sent());
    }
  });

  it('a term out of reach (2^53, or past 2^40) is refused: one sent would leave no next term, and stop every election', () => {
    const f = fight(8, 3, 2, 3);
    f.run(3000, 500);
    const leader = f.leaders()[0]!;
    const member = [...f.all.values()].find((c) => c !== leader && c.members.includes(meOf(c)))!;
    const before = member.currentTerm;
    for (const term of [2 ** 53, 2 ** 53 - 1, 2 ** 41]) member.receive('k2', { t: 'm2p.cm', i: 'boss-1', k: 'x', term, l: 'k2', m: ['k2'] });
    expect(member.currentTerm).toBe(before);
    expect(member.leader).toBe(meOf(leader));
  });

  it('a member the leader takes out (a better one came) is told, and never stands: in a committee of two it would lead alone', () => {
    const sim = new SimNet({ seed: 3, detectMs: 3000 });
    const ids = ['k0', 'k1', 'k2'];
    const links = new Map(ids.map((id) => [id, sim.add(id)]));
    for (const a of ids) for (const b of ids) if (a < b) links.get(a)!.hold(b);
    // k2 comes later, and is the best ranked after k0.
    const visible = new Set(['k0', 'k1']);
    const rank: Record<string, number> = { k0: 0, k2: 1, k1: 2 };
    const all = new Map<string, Committee<Boss, { damage: number }>>();
    // A player that arrives first waits to be shown who keeps it (`settleMs`), as one does in a game.
    const join = (id: string) => {
      const l = links.get(id)!;
      const c = new Committee<Boss, { damage: number }>({
        me: id, id: 'boss-1', spec, links: l, size: 2, tickMs: 100, leaseMs: 500, settleMs: 1500, now: () => sim.t,
        candidates: () => [...visible].map((p) => ({ id: p, rank: rank[p]! })),
      });
      l.onMessage((from, m) => c.receive(from, m));
      all.set(id, c);
    };
    join('k0');
    join('k1');
    const run = (ms: number, check?: () => void) => sim.run(ms, (t) => {
      if (t % 50 === 0) for (const c of all.values()) c.tick();
      if (check && t % 100 === 0) check();
    });
    run(3000);
    expect(all.get('k0')!.isLeader).toBe(true);
    expect(all.get('k0')!.members).toEqual(['k0', 'k1']);
    visible.add('k2');
    join('k2');
    let others = 0;
    run(8000, () => {
      if (all.get('k1')!.isLeader || all.get('k2')!.isLeader) others++;
    });
    expect(all.get('k0')!.members).toEqual(['k0', 'k2']);
    expect(others).toBe(0);
    expect(all.get('k0')!.isLeader).toBe(true);
    expect(all.get('k1')!.members).not.toContain('k1');
  });

  it('a member gone without a word (its links not found closed for 30 s) is taken out within seconds and replaced, so one more going stops nothing', () => {
    const f = fight(6, 5, 6, 3, { detectMs: 30_000 });
    f.run(3000, 500);
    const leader = f.leaders()[0]!;
    const gone = leader.members[1]!;
    f.sim.vanish(gone);
    f.run(5000, 500);
    expect(leader.isLeader).toBe(true);
    expect(leader.members).not.toContain(gone);
    expect(leader.members).toHaveLength(3);
    // Another member goes too: the two left still make most of the committee, and go on.
    const next = leader.members.find((m) => m !== meOf(leader))!;
    f.sim.vanish(next);
    f.run(5000, 500);
    expect(leader.members).not.toContain(next);
    expect(leader.confirmed).toBeGreaterThan(leader.at - 5);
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
  it('a slow leader (its messages 700 ms late) loses the lead like one that went: the others stay on time, every hit counts once', () => {
    for (const seed of [1, 2, 3, 4]) {
      const f = fight(seed);
      f.run(3000, 500);
      const slowId = f.leaders()[0]!.members[0]!;
      f.sim.slow(slowId, 700);
      const at = f.sim.t;
      let moved = -1;
      for (let i = 0; i < 50 && moved < 0; i++) {
        f.run(100, 500);
        const l = f.leaders().find((c) => c.members[0] !== slowId && c.currentTerm > 0 && (c as unknown as { o: { me: string } }).o.me !== slowId);
        if (l) moved = f.sim.t;
      }
      expect(moved, `seed ${seed}`).toBeGreaterThan(0);
      expect(moved - at, `seed ${seed}`).toBeLessThanOrEqual(3500);
      f.run(6000, 500);
      // Those not slow are on time: a tick or two behind the clock at most.
      const leader = f.leaders().find((c) => (c as unknown as { o: { me: string } }).o.me !== slowId)!;
      for (const id of leader.members) {
        if (id === slowId) continue;
        const c = f.all.get(id)!;
        expect(Math.floor(f.sim.t / 100) - c.at, `seed ${seed} ${id}`).toBeLessThanOrEqual(3);
      }
      f.run(2000);
      expect(leader.state.hits, `seed ${seed}`).toBe(f.sent());
    }
  }, 60_000);

  it('a slow member slows nobody: the leader stays, the others stay on time, every hit counts once', () => {
    const f = fight(2);
    f.run(3000, 500);
    const leader = f.leaders()[0]!;
    const slowId = leader.members[1]!;
    f.sim.slow(slowId, 700);
    f.run(6000, 500);
    expect(leader.isLeader).toBe(true);
    for (const id of leader.members) if (id !== slowId) expect(Math.floor(f.sim.t / 100) - f.all.get(id)!.at).toBeLessThanOrEqual(3);
    expect(leader.confirmed).toBeGreaterThan(leader.at - 5);
    f.run(2000);
    expect(leader.state.hits).toBe(f.sent());
  });

  it('what each player adds is counted exactly, signed, whoever leads: after a crash, a vanished network or a slow leader', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const f = fight(seed, 5, 6, 3, { add: true, signed: true });
      f.run(3000, 300);
      const oldId = f.leaders()[0]!.members[0]!;
      if (seed % 3 === 0) f.sim.crash(oldId);
      else if (seed % 3 === 1) f.sim.vanish(oldId);
      else f.sim.slow(oldId, 800);
      f.run(8000, 300);
      f.run(5000);
      const leader = f.leaders().find((c) => meOf(c) !== oldId)!;
      expect(leader, `seed ${seed}`).toBeDefined();
      let all = 0;
      for (const [id, v] of f.added) {
        expect(leader.countedOf(id), `seed ${seed} ${id}`).toBe(v);
        all += v;
      }
      expect(leader.state.dmg, `seed ${seed}`).toBe(all);
      // Every member has the same: the totals are in the state's hash.
      for (const id of leader.members) if (id !== oldId) expect(hashState(f.all.get(id)!.state), `seed ${seed}`).toBe(hashState(leader.state));
    }
  }, 60_000);

  it('a split with totals: each side counts what reaches it, and after it every player\'s total counts once', () => {
    for (const seed of [1, 2, 3, 4]) {
      const f = fight(seed, 5, 6, 3, { add: true, signed: true });
      f.run(3000, 300);
      const [l, a, b] = f.leaders()[0]!.members as string[];
      const ids = [...f.all.keys()];
      const side = new Set([l!, ...ids.filter((x) => x.startsWith('f')).slice(0, 3), ...ids.filter((x) => x.startsWith('k') && x !== a && x !== b && x !== l)]);
      f.sim.split([...side], ids.filter((x) => !side.has(x)));
      f.run(6000, 300);
      f.sim.heal();
      for (const x of ids) for (const y of ids) if (x < y) f.links.get(x)!.hold(y);
      f.run(6000, 300);
      f.run(6000);
      expect(f.leaders().length, `seed ${seed}`).toBe(1);
      const leader = f.leaders()[0]!;
      let all = 0;
      for (const [id, v] of f.added) {
        expect(leader.countedOf(id), `seed ${seed} ${id}`).toBe(v);
        all += v;
      }
      expect(leader.state.dmg, `seed ${seed}`).toBe(all);
    }
  }, 60_000);

  it('each leader shows a mandate signed by most of the committee before it; a forged, older or rival one is refused', () => {
    const f = fight(5, 5, 4, 3, { signed: true });
    const seen: Mandate[] = [];
    for (const c of f.all.values()) c.onMandate((m) => seen.push(m));
    f.run(3000, 500);
    const first = f.leaders()[0]!;
    // Two leaders go one after the other.
    f.sim.crash(first.members[0]!);
    f.run(5000, 500);
    f.sim.crash(f.leaders()[0]!.members[0]!);
    f.run(5000, 500);
    const now = f.leaders()[0]!;
    const terms = [...new Map(seen.map((m) => [m.term, m])).values()].sort((x, y) => x.term - y.term);
    expect(terms.length).toBeGreaterThanOrEqual(3);
    // Each one follows from the one before (and the newest, with its committee now, from the last).
    for (let i = 1; i < terms.length; i++) expect(checkMandate(terms[i - 1], terms[i]!, f.verify), `term ${terms[i]!.term}`).toBe(true);
    const head = now.mandate!;
    expect(head.term).toBe(now.currentTerm);
    expect(checkMandate(undefined, head, f.verify)).toBe(true);
    expect(checkMandate(terms[terms.length - 2], head, f.verify)).toBe(true);
    // Forged: two fighters say one of them leads the next term.
    const [x, y] = ['f5', 'f6'];
    const sign = (id: string, v: unknown) => signValue(f.keys.get(id)!.secretKey, v);
    const term = head.term + 1;
    const forged: Mandate = { i: 'boss-1', term, l: x, m: [x, y, 'k0'], v: [[x, sign(x, { t: 'm2p.cm.y', i: 'boss-1', term, l: x })], [y, sign(y, { t: 'm2p.cm.y', i: 'boss-1', term, l: x })]] };
    expect(checkMandate(head, forged, f.verify)).toBe(false);
    // Real members' votes changed in the way: refused too.
    const m = head.r?.m ?? head.m;
    const tampered: Mandate = { i: 'boss-1', term, l: m[1]!, m: [...m], v: m.map((id) => [id, sign(id, { t: 'm2p.cm.y', i: 'boss-1', term: term + 1, l: m[1]! })] as const) };
    expect(checkMandate(head, tampered, f.verify)).toBe(false);
    const honest: Mandate = { ...tampered, v: m.map((id) => [id, sign(id, { t: 'm2p.cm.y', i: 'boss-1', term, l: m[1]! })] as const) };
    expect(checkMandate(head, honest, f.verify)).toBe(true);
    // An older term, or the same term with another leader.
    expect(checkMandate(head, terms[0]!, f.verify)).toBe(false);
    expect(checkMandate(head, { ...head, l: m[1]! }, f.verify)).toBe(false);
  });

  it("thousands of players' totals: a member that joins gets them all, checked by the state's hash, and agrees", () => {
    const f = fight(6, 5, 2, 3);
    f.run(3000);
    const leader = f.leaders()[0]!;
    // As the root of a tree would: 3000 players' totals, checked there, given to the leader.
    for (let i = 0; i < 3000; i++) leader.offer(`player-${String(i).padStart(4, '0')}-${'x'.repeat(48)}`, 7 + (i % 5));
    f.run(2000);
    expect(leader.countedOf(`player-0001-${'x'.repeat(48)}`)).toBe(8);
    const gone = leader.members[2]!;
    f.sim.crash(gone);
    f.run(4000);
    const fresh = f.all.get(leader.members[2]!)!;
    expect(fresh.countedOf(`player-2999-${'x'.repeat(48)}`)).toBe(11);
    expect(hashState(fresh.state)).toBe(hashState(leader.state));
    expect(fresh.confirmed).toBeGreaterThan(leader.at - 5);
    expect(leader.state.dmg).toBe([...Array(3000).keys()].reduce((n, i) => n + 7 + (i % 5), 0));
  });

  it('with ranks, the best ranked are the committee and the best of them leads; auditors follow every tick and catch a leader that lies', () => {
    const sim = new SimNet({ seed: 9, detectMs: 3000 });
    const ids = ['far', 'fast', 'mid', 'slow', 'judge'];
    const links = new Map(ids.map((id) => [id, sim.add(id)]));
    for (const a of ids) for (const b of ids) if (a < b) links.get(a)!.hold(b);
    const rank: Record<string, number> = { fast: 10, mid: 20, slow: 40, far: 90 };
    const cs = new Map<string, Committee<Boss, { damage: number }>>();
    for (const id of ids) {
      const l = links.get(id)!;
      const c = new Committee<Boss, { damage: number }>({
        me: id, id: 'boss-1', spec, links: l, size: 2, tickMs: 100, leaseMs: 1000, now: () => sim.t,
        candidates: () => Object.entries(rank).map(([p, r]) => ({ id: p, rank: r })),
        auditors: () => ['judge'],
        ...(id === 'judge' ? { audit: true } : {}),
      });
      l.onMessage((from, m) => c.receive(from, m));
      cs.set(id, c);
    }
    const run = (ms: number) => sim.run(ms, (t) => {
      if (t % 50 === 0) for (const [id, c] of cs) if (sim.isUp(id)) c.tick();
      if (t % 200 === 0) cs.get('slow')!.act({ name: 'hit', data: { damage: 1 } });
    });
    run(4000);
    expect(cs.get('fast')!.isLeader).toBe(true);
    expect(cs.get('fast')!.members).toEqual(['fast', 'mid']);
    const judge = cs.get('judge')!;
    expect(judge.isLeader).toBe(false);
    expect(judge.members).not.toContain('judge');
    expect(judge.at).toBeGreaterThan(cs.get('fast')!.at - 3);
    expect(hashState(judge.state)).toBe(hashState(cs.get('fast')!.at === judge.at ? cs.get('fast')!.state : judge.state));
    expect(judge.mismatches).toBe(0);
    // The leader goes: the next best leads, and the auditor follows it.
    sim.crash('fast');
    run(4000);
    expect(cs.get('mid')!.isLeader).toBe(true);
    expect(judge.at).toBeGreaterThan(cs.get('mid')!.at - 3);
    expect(judge.state.hits).toBeGreaterThan(30);
    // A leader that lies about its ticks (its hash is not what the tick gives): the auditor sees it.
    sim.tamper('mid', (_to, m) => {
      const x = m as { k?: string; h?: number };
      if (x.k === 'b' && typeof x.h === 'number') x.h = (x.h + 1) >>> 0;
      return m;
    });
    run(1000);
    expect(judge.mismatches).toBeGreaterThan(0);
  });

  it('a player that floods the committee with actions takes nobody else\'s place: every honest action runs within two ticks', () => {
    const f = fight(4, 3, 3, 3);
    f.run(3000);
    const flood = f.all.get('f3')!;
    const honest = [f.all.get('f4')!, f.all.get('f5')!];
    const leader = f.leaders()[0]!;
    const sent: { id: string; at: number }[] = [];
    const ranAt = new Map<string, number>();
    leader.onState((st) => void st);
    for (let i = 0; i < 40; i++) {
      for (let k = 0; k < 400; k++) flood.act({ name: 'hit', data: { damage: 0 } });
      for (const h of honest) sent.push({ id: h.act({ name: 'hit', data: { damage: 1 } }), at: f.sim.t });
      f.run(100);
      for (const tk of (leader as unknown as { ran: Map<number, { acts: { id: string }[] }> }).ran.values()) for (const a of tk.acts) if (!ranAt.has(a.id)) ranAt.set(a.id, f.sim.t);
    }
    f.run(1000);
    for (const tk of (leader as unknown as { ran: Map<number, { acts: { id: string }[] }> }).ran.values()) for (const a of tk.acts) if (!ranAt.has(a.id)) ranAt.set(a.id, f.sim.t);
    for (const x of sent) {
      expect(ranAt.has(x.id), x.id).toBe(true);
      expect(ranAt.get(x.id)! - x.at, x.id).toBeLessThanOrEqual(300);
    }
  });

  it('a committee changed in the middle of a term (a member went, another came in): the next leader\'s mandate still follows, for one that knew either', () => {
    for (const seed of [1, 2, 3]) {
      const f = fight(seed, 6, 2, 3, { signed: true });
      const seen: Mandate[] = [];
      for (const c of f.all.values()) c.onMandate((m) => seen.push(m));
      f.run(3000, 500);
      const leader = f.leaders()[0]!;
      const before = leader.mandate!;
      // A member goes: the leader takes another in, and signs its committee again.
      const gone = leader.members[2]!;
      f.sim.crash(gone);
      f.run(5000, 500);
      expect(leader.members, `seed ${seed}`).not.toContain(gone);
      const changed = leader.mandate!;
      expect(changed.r!.m, `seed ${seed}`).not.toContain(gone);
      // Every member knows the committee as it is now (one of them may lead next).
      for (const id of leader.members) expect(f.all.get(id)!.mandate?.r?.m, `seed ${seed} ${id}`).toEqual(changed.r!.m);
      // The leader goes: the next one's mandate follows from either.
      f.sim.crash(leader.members[0]!);
      f.run(5000, 500);
      const next = f.leaders().find((c) => meOf(c) !== meOf(leader))!.mandate!;
      expect(next.term, `seed ${seed}`).toBeGreaterThan(before.term);
      expect(checkMandate(changed, next, f.verify), `seed ${seed}`).toBe(true);
      expect(checkMandate(before, next, f.verify), `seed ${seed}`).toBe(true);
    }
  }, 60_000);

  it('control follows contact (the ball, `lead`): the lead goes to the player that touches it, in a tick or two, and stays with it even when others are nearer; never two leaders, no action lost', () => {
    type Ball = { holder: string; kicks: number };
    const kick: CommitteeSpec<Ball, { to: string }> = {
      spawn: () => ({ holder: 'k0', kicks: 0 }),
      step: (b, acts) => acts.reduce((x, a) => ({ holder: a.data.to, kicks: x.kicks + 1 }), b),
    };
    const sim = new SimNet({ seed: 12, detectMs: 3000 });
    const ids = ['k0', 'k1', 'k2', 'k3', 'k4', 'k5'];
    const links = new Map(ids.map((id) => [id, sim.add(id)]));
    for (const a of ids) for (const b of ids) if (a < b) links.get(a)!.hold(b);
    const cs = new Map<string, Committee<Ball, { to: string }>>();
    for (const id of ids) {
      const l = links.get(id)!;
      // The lead follows whoever holds it; the others are nearer (latency) but never take it from the holder.
      const c = new Committee<Ball, { to: string }>({ me: id, id: 'ball', spec: kick, links: l, size: 3, tickMs: 50, leaseMs: 1000, now: () => sim.t, candidates: () => ids.map((p) => ({ id: p })), lead: (b) => b.holder, latency: (m) => (m === 'k0' ? 200 : 20) });
      l.onMessage((from, m) => c.receive(from, m));
      cs.set(id, c);
    }
    let two = 0, sent = 0, ahead = 0;
    const run = (ms: number) =>
      sim.run(ms, (t) => {
        if (t % 25 !== 0) return;
        for (const c of cs.values()) c.tick();
        // Nobody's ticks (nor what it predicts) run ahead of the clock: one that leads from them never waits for it.
        for (const c of cs.values()) ahead = Math.max(ahead, c.at - Math.floor(t / 50), c.viewAt - Math.floor(t / 50));
        const leaders = [...cs.values()].filter((c) => c.isLeader);
        if (leaders.length > 1 && new Set(leaders.map((c) => c.currentTerm)).size === 1) two++;
      });
    run(3000);
    // Every 1.5 s another player kicks it to the next one; the lead follows the ball.
    const lag: number[] = [];
    for (let i = 1; i <= 8; i++) {
      const to = ids[i % ids.length]!;
      const holder = [...cs.values()].find((c) => c.isLeader)!.state.holder;
      cs.get(holder)!.act({ name: 'kick', data: { to } });
      sent++;
      const at = sim.t;
      let led = -1;
      for (let k = 0; k < 60 && led < 0; k++) {
        run(25);
        if (cs.get(to)!.isLeader && cs.get(to)!.state.holder === to) led = sim.t - at;
      }
      expect(led, `kick ${i} to ${to}`).toBeGreaterThanOrEqual(0);
      lag.push(led);
      run(1500);
    }
    expect(two).toBe(0);
    expect(ahead).toBeLessThanOrEqual(1);
    expect(Math.max(...lag)).toBeLessThanOrEqual(600);
    // Back to k0, the farthest: it keeps the lead while it holds the ball (12 s, past the 10 s a leader leads before a nearer one may take over).
    const holder = [...cs.values()].find((c) => c.isLeader)!.state.holder;
    cs.get(holder)!.act({ name: 'kick', data: { to: 'k0' } });
    sent++;
    run(12_000);
    expect([...cs.values()].filter((c) => c.isLeader).map(meOf)).toEqual(['k0']);
    const leader = [...cs.values()].find((c) => c.isLeader)!;
    expect(leader.state.kicks).toBe(sent);
  });

  it('attempts: two players pick one chest at once, one is confirmed and the other refused; one lost is undone and never runs after; one whose leader crashes is told as it went', async () => {
    type Chest = { owner: string; picks: number };
    const chest: CommitteeSpec<Chest, null> = {
      spawn: () => ({ owner: '', picks: 0 }),
      step: (c, acts, _near, ctx) => acts.reduce((x, a) => (x.owner ? (ctx.refuse(a), x) : { owner: a.by, picks: x.picks + 1 }), c),
    };
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const sim = new SimNet({ seed, detectMs: 3000 });
      const ids = ['k0', 'k1', 'k2', 'k3', 'p0', 'p1'];
      const links = new Map(ids.map((id) => [id, sim.add(id)]));
      for (const a of ids) for (const b of ids) if (a < b) links.get(a)!.hold(b);
      const make = (thing: string) => {
        const cs = new Map<string, Committee<Chest, null>>();
        for (const id of ids) {
          const l = links.get(id)!;
          cs.set(id, new Committee<Chest, null>({ me: id, id: thing, spec: chest, links: l, size: 3, tickMs: 100, leaseMs: 1000, now: () => sim.t, candidates: () => [id, ...l.peers].filter((p) => p.startsWith('k')).map((p) => ({ id: p })) }));
        }
        return cs;
      };
      const things = [make('chest-1'), make('chest-2'), make('chest-3')];
      for (const id of ids) links.get(id)!.onMessage((from, m) => void things[['chest-1', 'chest-2', 'chest-3'].indexOf((m as { i?: string }).i ?? '')]?.get(id)!.receive(from, m));
      const leaderOf = (cs: Map<string, Committee<Chest, null>>) => [...cs].filter(([id, c]) => sim.isUp(id) && c.isLeader).map(([, c]) => c).sort((a, b) => b.currentTerm - a.currentTerm)[0];
      // As World does: those outside the committee hear how their attempts went with the leader's state.
      const run = (ms: number) => sim.run(ms, (t) => {
        if (t % 50) return;
        for (const cs of things) {
          for (const [id, c] of cs) if (sim.isUp(id)) c.tick();
          const l = leaderOf(cs);
          if (l) for (const p of ['p0', 'p1']) if (sim.isUp(p)) {
            const tr = l.triedBy(p);
            cs.get(p)!.heard(tr.tried, tr.since, l.confirmed, l.origin);
          }
        }
      });
      run(3000);
      const got = new Map<string, Outcome>();
      const tell = (k: string, a: { outcome: Promise<Outcome> }) => void a.outcome.then((o) => got.set(k, o));
      // A member and a player outside the committee at once: one gets it.
      const member = [...things[0]!].find(([id, c]) => id.startsWith('k') && c.members.includes(id) && !c.isLeader)![1];
      tell('member', member.attempt({ name: 'pick', data: null }));
      tell('outside', things[0]!.get('p0')!.attempt({ name: 'pick', data: null }));
      run(1500);
      await Promise.resolve();
      const owner = leaderOf(things[0]!)!.state.owner;
      expect([got.get('member'), got.get('outside')].sort(), `seed ${seed}`).toEqual(['confirmed', 'conflict']);
      expect(owner, `seed ${seed}`).toBe(got.get('member') === 'confirmed' ? meOf(member) : 'p0');
      // One lost on the way: undone once 3 s have passed, and never run after, even if it comes then.
      const lost: { to: string; m: unknown }[] = [];
      sim.tamper('p1', (to, m) => ((m as { k?: string; i?: string }).k === 'a' && (m as { i?: string }).i === 'chest-2' ? (lost.push({ to, m }), undefined) : m));
      tell('lost', things[1]!.get('p1')!.attempt({ name: 'pick', data: null }));
      run(2500);
      await Promise.resolve();
      expect(got.has('lost'), `seed ${seed}`).toBe(false);
      run(2000);
      await Promise.resolve();
      expect(got.get('lost'), `seed ${seed}`).toBe('undone');
      sim.tamper('p1', undefined);
      for (const x of lost) links.get('p1')!.send(x.to, x.m, { reliable: true });
      run(1500);
      for (const [id, c] of things[1]!) if (id.startsWith('k') && c.members.includes(id)) expect(c.state, `seed ${seed}`).toEqual({ owner: '', picks: 0 });
      // Its leader crashes right after it is sent: told as it went (kept once, or never run).
      tell('crash', things[2]!.get('p1')!.attempt({ name: 'pick', data: null }));
      run(seed * 20);
      sim.crash(leaderOf(things[2]!)!.members[0]!);
      run(6000);
      await Promise.resolve();
      const after = leaderOf(things[2]!)!.state;
      expect(got.get('crash'), `seed ${seed}`).toBe(after.picks ? 'confirmed' : 'undone');
      expect(after.picks, `seed ${seed}`).toBeLessThanOrEqual(1);
      if (after.picks) expect(after.owner).toBe('p1');
    }
  });

  it('members on other networks than the leader\'s (`sameNetwork`): its whole network going (two players at once), another leads within a second and a half', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const sim = new SimNet({ seed, detectMs: 3000 });
      // Three homes: two players in two of them, one in the third; the two best ranked at one home.
      const ids = ['k0', 'k1', 'k2', 'k3', 'k4'];
      const home = (id: string) => (id === 'k0' || id === 'k1' ? 'a' : id === 'k2' || id === 'k3' ? 'b' : 'c');
      const links = new Map(ids.map((id) => [id, sim.add(id)]));
      for (const a of ids) for (const b of ids) if (a < b) links.get(a)!.hold(b);
      const cs = new Map<string, Committee<Boss, { damage: number }>>();
      for (const id of ids) {
        const l = links.get(id)!;
        const c = new Committee<Boss, { damage: number }>({ me: id, id: 'boss', spec, links: l, size: 3, tickMs: 100, leaseMs: 1000, now: () => sim.t, sameNetwork: (m) => home(m) === home(id), candidates: () => [id, ...l.peers].map((p) => ({ id: p, rank: Number(p.slice(1)) })) });
        l.onMessage((from, m) => c.receive(from, m));
        cs.set(id, c);
      }
      const run = (ms: number) => sim.run(ms, (t) => {
        if (t % 50 === 0) for (const [id, c] of cs) if (sim.isUp(id)) c.tick();
      });
      run(4000);
      const leader = [...cs.values()].find((c) => c.isLeader)!;
      // No other member at the leader's home.
      expect(leader.members.slice(1).map(home), `seed ${seed}`).not.toContain(home(meOf(leader)));
      // The leader's home goes, both players at once.
      const gone = ids.filter((id) => home(id) === home(meOf(leader)));
      for (const id of gone) sim.crash(id);
      const at = sim.t;
      let back = -1;
      for (let i = 0; i < 40 && back < 0; i++) {
        run(50);
        const l = [...cs].find(([id, c]) => sim.isUp(id) && c.isLeader);
        if (l && l[1].at > leader.at) back = sim.t - at;
      }
      expect(back, `seed ${seed}`).toBeGreaterThanOrEqual(0);
      expect(back, `seed ${seed}`).toBeLessThanOrEqual(1500);
    }
  });

  it('a leader that lies about a tick (another hash than every member gets) is replaced within a second, left out and reported; a member that alone gets another catches up instead', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const f = fight(seed, 5, 6, 3, { signed: true });
      const lies: string[] = [];
      for (const c of f.all.values()) (c as unknown as { o: { onLie?: (l: string) => void } }).o.onLie = (l) => lies.push(l);
      // (Hits from when the links are up: one sent while linked to nobody goes nowhere.)
      f.run(3000);
      f.run(2000, 100);
      const liar = f.leaders()[0]!;
      const who = meOf(liar);
      const saw = liar.members.filter((m) => m !== who);
      // From now on it says its ticks came out otherwise than they do.
      f.sim.tamper(who, (_to, m) => ((m as { k?: string }).k === 'b' ? { ...(m as object), h: ((m as { h: number }).h + 1) >>> 0 } : m));
      const at = f.sim.t;
      let replaced = -1;
      for (let i = 0; i < 40 && replaced < 0; i++) {
        f.run(50, 100);
        const l = f.leaders().filter((c) => c !== liar);
        if (l.length && l[0]!.currentTerm > liar.currentTerm) replaced = f.sim.t - at;
      }
      expect(replaced, `seed ${seed}`).toBeGreaterThanOrEqual(0);
      expect(replaced, `seed ${seed}`).toBeLessThanOrEqual(1000);
      f.run(3000, 100);
      const lead = f.leaders().find((c) => c !== liar)!;
      expect(lead.members, `seed ${seed}`).not.toContain(who);
      expect(new Set(lies), `seed ${seed}`).toEqual(new Set([who]));
      for (const m of saw) expect(f.all.get(m)!.liars, `seed ${seed}`).toContain(who);
      // Every hit sent counted once, and every member agrees.
      f.sim.tamper(who, undefined);
      f.run(3000);
      const hp = lead.state.hp;
      expect(lead.state.hits, `seed ${seed}`).toBe(f.sent());
      expect(hp, `seed ${seed}`).toBe(100_000 - 5 * f.sent());
      for (const c of f.up()) if (c.members.includes(meOf(c))) expect(c.state.hp, `seed ${seed}`).toBe(hp);
    }
    // One member alone gets another hash (its messages from the leader altered): it is the odd one, asks for the state, and nobody is replaced.
    const f = fight(9, 5, 6, 3, { signed: true });
    f.run(3000);
    f.run(1000, 100);
    const leader = f.leaders()[0]!;
    const odd = leader.members.find((m) => m !== meOf(leader))!;
    let once = true;
    f.sim.tamper(meOf(leader), (to, m) => (to === odd && once && (m as { k?: string }).k === 'b' && (m as { a: unknown[] }).a.length ? ((once = false), { ...(m as object), h: ((m as { h: number }).h + 1) >>> 0 }) : m));
    const term = leader.currentTerm;
    f.run(3000, 100);
    f.run(1000);
    expect(leader.isLeader).toBe(true);
    expect(leader.currentTerm).toBe(term);
    expect(f.all.get(odd)!.mismatches).toBe(1);
    expect(f.all.get(odd)!.state.hp).toBe(leader.state.hp);
  });

  it('a leader that counts a total nobody signed (damage a player never did) is caught by its members asking for signatures, and replaced', () => {
    for (const seed of [1, 2, 3, 4]) {
      const f = fight(seed, 5, 6, 3, { signed: true, add: true });
      const lies: string[] = [];
      for (const c of f.all.values()) (c as unknown as { o: { onLie?: (l: string) => void } }).o.onLie = (l) => lies.push(l);
      f.run(3000);
      f.run(3000, 100);
      const liar = f.leaders()[0]!;
      const who = meOf(liar);
      // A fighter's total made up (as one that came up a tree, with no signature): the hash agrees, it is counted.
      liar.offer('f6', 1_000_000);
      const at = f.sim.t;
      let replaced = -1;
      for (let i = 0; i < 160 && replaced < 0; i++) {
        f.run(50, 100);
        const l = f.leaders().filter((c) => c !== liar);
        if (l.length && l[0]!.currentTerm > liar.currentTerm) replaced = f.sim.t - at;
      }
      expect(replaced, `seed ${seed}`).toBeGreaterThanOrEqual(0);
      expect(replaced, `seed ${seed}`).toBeLessThanOrEqual(6000);
      expect(new Set(lies), `seed ${seed}`).toEqual(new Set([who]));
    }
    // An honest leader whose totals come with signatures is never taken for a liar.
    const f = fight(7, 5, 6, 3, { signed: true, add: true });
    const lies: string[] = [];
    for (const c of f.all.values()) (c as unknown as { o: { onLie?: (l: string) => void } }).o.onLie = (l) => lies.push(l);
    f.run(3000);
    f.run(20_000, 100);
    expect(lies).toEqual([]);
  });

  /**
   * Keepers that may hold the boss (`k*`) and a fighter (`p0`), all linked, for waking: each reads
   * what it slept with (`kept`, kept a minute before tick 0) after `late` ms, and heals it 1 a
   * 100 ms asleep (a liar's wake gives it 1 hp; one that cannot read gets an error).
   */
  const sleepers = (o: { late: number; liar?: string; failing?: string }) => {
    const sim = new SimNet({ seed: 4, detectMs: 3000 });
    const ids = ['k0', 'k1', 'k2', 'p0'];
    const links = new Map(ids.map((id) => [id, sim.add(id)]));
    for (const a of ids) for (const b of ids) if (a < b) links.get(a)!.hold(b);
    const kept: Boss = { hp: 400, hits: 7, dmg: 0 };
    const pending: { at: number; run: () => void }[] = [];
    const read = new Set<string>();
    const lies: string[] = [];
    const cs = new Map<string, Committee<Boss, { damage: number }>>();
    for (const id of ids) {
      const l = links.get(id)!;
      const c = new Committee<Boss, { damage: number }>({
        me: id, id: 'boss', spec, links: l, size: 3, tickMs: 100, leaseMs: 1000, now: () => sim.t,
        candidates: () => [id, ...l.peers].filter((p) => p.startsWith('k')).map((p) => ({ id: p })),
        slept: () => {
          read.add(id);
          return new Promise((res, rej) => pending.push({ at: sim.t + o.late, run: () => (id === o.failing ? rej(new Error('hub')) : res({ v: 3, at: -60_000, s: kept })) }));
        },
        wake: (k, ms) => (id === o.liar ? { ...(k as Boss), hp: 1 } : { ...(k as Boss), hp: (k as Boss).hp + Math.floor(ms / 100) }),
        onLie: (l) => lies.push(l),
      });
      l.onMessage((from, m) => c.receive(from, m));
      cs.set(id, c);
    }
    const run = async (ms: number) => {
      for (let t = 0; t < ms; t += 50) {
        sim.run(50, (x) => {
          if (x % 50 === 0) for (const c of cs.values()) c.tick();
        });
        for (const p of pending.filter((x) => x.at <= sim.t)) {
          pending.splice(pending.indexOf(p), 1);
          p.run();
        }
        for (let i = 0; i < 4; i++) await Promise.resolve();
      }
    };
    const leader = () => [...cs.values()].find((c) => c.isLeader)!;
    const members = () => [...cs].filter(([id, c]) => c.members.includes(id)).map(([, c]) => c);
    return { cs, run, read, lies, leader, members };
  };

  it('wake: each member works out what the thing slept with, woken for the time it slept, and the leader\'s tick is checked with it; hits made while it waited count on top, none lost', async () => {
    for (const late of [1000, 2500]) {
      const w = sleepers({ late });
      // Linked, the committee formed, its leader waiting for what it slept with: a hit then.
      await w.run(700);
      expect(w.leader(), `late ${late}`).toBeDefined();
      w.cs.get('p0')!.act({ name: 'hit', data: { damage: 10 } });
      await w.run(4000);
      const l = w.leader();
      // Each keeper read it once (the fighter, outside the committee, never).
      expect([...w.read].sort(), `late ${late}`).toEqual(['k0', 'k1', 'k2']);
      if (late < 1500) {
        // A minute asleep and the second it took to wake: healed 600 and some, the hit on top.
        expect(l.state.hits, `late ${late}`).toBe(8);
        expect(l.state.hp - 400 + 10, `late ${late}`).toBeGreaterThanOrEqual(600);
        expect(l.state.hp - 400 + 10, `late ${late}`).toBeLessThanOrEqual(630);
      } else expect(l.state, `late ${late}`).toEqual({ hp: 99_990, hits: 1, dmg: 0 });
      for (const c of w.members()) expect(c.state, `late ${late}`).toEqual(l.state);
      expect(w.lies, `late ${late}`).toEqual([]);
    }
  });

  it('wake: a leader that wakes it otherwise is caught by its members and replaced, and the thing is as it should have woken; a member that cannot read it takes the leader\'s, and accuses nobody', async () => {
    let caught = 0;
    for (const liar of ['k0', 'k1', 'k2']) {
      const w = sleepers({ late: 300, liar });
      await w.run(4000);
      caught += w.lies.length ? 1 : 0;
      if (w.lies.length) expect([...new Set(w.lies)], liar).toEqual([liar]);
      const honest = w.members().filter((c) => c !== w.cs.get(liar));
      expect(honest.length, liar).toBeGreaterThanOrEqual(2);
      for (const c of honest) {
        expect(c.state.hp, liar).toBeGreaterThanOrEqual(1000);
        expect(c.state, liar).toEqual(honest[0]!.state);
      }
    }
    // The liar led at the wake in one of the three runs (the same one leads each time): caught there.
    expect(caught).toBe(1);
    for (const failing of ['k0', 'k1', 'k2']) {
      const w = sleepers({ late: 300, failing });
      await w.run(4000);
      expect(w.lies, failing).toEqual([]);
      const l = w.leader();
      // (The one that could not read, leading, wakes it as spawned: nobody can say otherwise.)
      for (const c of w.members()) expect(c.state, failing).toEqual(l.state);
    }
  });

  it('a first committee that waits for more members (`waitMs`) than come: they stand in turn once the wait is over, and one leads at once (they never all stand together, telling each other so for ever)', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const sim = new SimNet({ seed, detectMs: 3000, latency: { base: 5, jitter: 2 } });
      const ids = ['k0', 'k1', 'k2'];
      const links = new Map(ids.map((id) => [id, sim.add(id)]));
      for (const a of ids) for (const b of ids) if (a < b) links.get(a)!.hold(b);
      const cs = ids.map((id) => {
        const l = links.get(id)!;
        const c = new Committee<Boss, { damage: number }>({
          me: id, id: 'boss', spec, links: l, size: 5, tickMs: 100, leaseMs: 1000, waitMs: 3000, now: () => sim.t,
          candidates: () => [id, ...l.peers].map((p) => ({ id: p })),
        });
        l.onMessage((from, m) => c.receive(from, m));
        return c;
      });
      sim.run(5000, (x) => {
        if (x % 50 === 0) for (const c of cs) c.tick();
      });
      const leaders = cs.filter((c) => c.isLeader);
      expect(leaders.length, `seed ${seed}`).toBe(1);
      for (const c of cs) expect(c.leader, `seed ${seed}`).toBe(leaders[0]!.leader);
      // Elected in the first term or so, not after hundreds.
      expect(leaders[0]!.currentTerm, `seed ${seed}`).toBeLessThanOrEqual(3);
    }
  });

  it('fair order (`fair`): a far player that picks a chest before a member gets it, as it never does without', () => {
    type Chest = { owner: string };
    const chest: CommitteeSpec<Chest, null> = { spawn: () => ({ owner: '' }), step: (c, acts) => (c.owner || !acts.length ? c : { owner: acts[0]!.by }) };
    const won = { fair: 0, plain: 0 };
    for (const fair of [0, 250])
      for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
        const sim = new SimNet({ seed, detectMs: 3000 });
        const ids = ['k0', 'k1', 'k2', 'p0'];
        const links = new Map(ids.map((id) => [id, sim.add(id)]));
        for (const a of ids) for (const b of ids) if (a < b) links.get(a)!.hold(b);
        const cs = new Map<string, Committee<Chest, null>>();
        for (const id of ids) {
          const l = links.get(id)!;
          const c = new Committee<Chest, null>({ me: id, id: 'chest', spec: chest, links: l, size: 3, tickMs: 100, leaseMs: 1000, now: () => sim.t, fair, candidates: () => [id, ...l.peers].filter((p) => p.startsWith('k')).map((p) => ({ id: p })) });
          l.onMessage((from, m) => c.receive(from, m));
          cs.set(id, c);
        }
        const run = (ms: number) => sim.run(ms, (t) => {
          if (t % 50 === 0) for (const c of cs.values()) c.tick();
        });
        run(3000 + seed * 10);
        // The far one (150 ms more each way) picks first; a member 60 ms later.
        sim.slow('p0', 150);
        cs.get('p0')!.act({ name: 'pick', data: null });
        run(60);
        const member = [...cs].find(([id, c]) => id !== 'p0' && !c.isLeader && c.members.includes(id))![1];
        member.act({ name: 'pick', data: null });
        run(1500);
        const leader = [...cs.values()].find((c) => c.isLeader)!;
        if (leader.state.owner === 'p0') won[fair ? 'fair' : 'plain']++;
      }
    // With it the far one always gets it; without it, the member near the leader got it in some.
    expect(won.fair).toBe(8);
    expect(won.plain).toBeLessThan(8);
  });

  it('fair order with round trips (`rttOf`): a near player that says it acted earlier than it did is taken back half its round trip at most, so a far one that acted first still gets the chest', () => {
    type Chest = { owner: string };
    const chest: CommitteeSpec<Chest, null> = { spawn: () => ({ owner: '' }), step: (c, acts) => (c.owner || !acts.length ? c : { owner: acts[0]!.by }) };
    const won = { rtt: 0, plain: 0 };
    for (const rtt of [false, true])
      for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
        const sim = new SimNet({ seed, detectMs: 3000 });
        const ids = ['k0', 'k1', 'k2', 'p0', 'p1'];
        const links = new Map(ids.map((id) => [id, sim.add(id)]));
        for (const a of ids) for (const b of ids) if (a < b) links.get(a)!.hold(b);
        const cs = new Map<string, Committee<Chest, null>>();
        for (const id of ids) {
          const l = links.get(id)!;
          const c = new Committee<Chest, null>({
            me: id, id: 'chest', spec: chest, links: l, size: 3, tickMs: 100, leaseMs: 1000, now: () => sim.t, fair: 250,
            candidates: () => [id, ...l.peers].filter((p) => p.startsWith('k')).map((p) => ({ id: p })),
            // The round trips each one measured: 80 ms to the near ones, 380 to the far one.
            ...(rtt ? { rttOf: (p: string) => (p === 'p0' ? 380 : 80) } : {}),
          });
          l.onMessage((from, m) => c.receive(from, m));
          cs.set(id, c);
        }
        const run = (ms: number) => sim.run(ms, (t) => {
          if (t % 50 === 0) for (const c of cs.values()) c.tick();
        });
        run(3000 + seed * 10);
        // The near one lies: each action it sends says it was made 260 ms before it was.
        sim.tamper('p1', (_to, m) => {
          const x = m as { k?: string; a?: { at?: number } };
          if (x.k === 'a' && x.a?.at !== undefined) x.a.at -= 260;
          return m;
        });
        // The far one (150 ms more each way) picks first; the near liar 60 ms later.
        sim.slow('p0', 150);
        cs.get('p0')!.act({ name: 'pick', data: null });
        run(60);
        cs.get('p1')!.act({ name: 'pick', data: null });
        run(1500);
        const leader = [...cs.values()].find((c) => c.isLeader)!;
        if (leader.state.owner === 'p0') won[rtt ? 'rtt' : 'plain']++;
      }
    // With the round trips the far one always gets it; without, the liar took it.
    expect(won.rtt).toBe(8);
    expect(won.plain).toBeLessThan(8);
  });

  it('an action sent again, late or out of order runs once: which ran is in the state, whoever leads and whoever joins', () => {
    const f = fight(8, 4, 2, 3);
    f.run(3000);
    const actor = f.all.get('f4')!;
    // Its actions, as sent: kept to be sent again.
    const sent: { to: string; m: unknown }[] = [];
    f.sim.tamper('f4', (to, m) => {
      if ((m as { k?: string }).k === 'a') sent.push({ to, m: structuredClone(m) });
      return m;
    });
    for (let i = 0; i < 40; i++) {
      actor.act({ name: 'hit', data: { damage: 1 } });
      f.run(50);
    }
    f.run(1000);
    const leader = f.leaders()[0]!;
    expect(leader.state.hits).toBe(40);
    // Every one of them again, the newest first, to every member.
    f.sim.tamper('f4', undefined);
    for (const x of [...sent].reverse()) f.links.get('f4')!.send(x.to, x.m, { reliable: true });
    f.run(1000);
    expect(leader.state.hits).toBe(40);
    // The leader goes; the next one, and a member that joins, still run none of them again.
    f.sim.crash(leader.members[0]!);
    f.run(4000);
    for (const x of sent) f.links.get('f4')!.send(x.to, x.m, { reliable: true });
    f.run(1000);
    const next = f.leaders()[0]!;
    expect(next.state.hits).toBe(40);
    for (const id of next.members) expect(f.all.get(id)!.state.hits, id).toBe(40);
    // Out of order within the window: ten held back and sent newest first all run, once.
    const held: { to: string; m: unknown }[] = [];
    f.sim.tamper('f4', (to, m) => ((m as { k?: string }).k === 'a' ? (held.push({ to, m: structuredClone(m) }), undefined) : m));
    for (let i = 0; i < 10; i++) actor.act({ name: 'hit', data: { damage: 1 } });
    f.sim.tamper('f4', undefined);
    for (const x of held.reverse()) f.links.get('f4')!.send(x.to, x.m, { reliable: true });
    f.run(1000);
    expect(f.leaders()[0]!.state.hits).toBe(50);
  });
});
