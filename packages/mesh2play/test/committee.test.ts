// Mesh2Play — developed by Serot.Dev — MIT License
import { Rng, hashState } from '@mesh2play/core';
import { SimNet } from '@mesh2play/weave';
import { publicKeyOf, signValue, verifyValue } from '@mesh2play/proof';
import { COMMITTEE_TAG, Committee, checkMandate, type CommitteeSpec, type Mandate, type Outcome } from '@mesh2play/verified';
import { describe, expect, it } from 'vitest';
import { MandateRoots } from '../src/mandates';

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
 * votes, committees and totals signed and checked. `phones`: keepers that weigh less (known two
 * seconds after the start, as their links tell).
 */
function fight(seed: number, keepers = 5, fighters = 6, size = 3, o: { add?: boolean; signed?: boolean; detectMs?: number; latency?: { base: number; jitter: number }; predict?: 'always' | 'late'; far?: Record<string, number>; phones?: ReadonlySet<string>; acts?: (p: string) => boolean } = {}) {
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
      ...(o.acts && id.startsWith('k') ? { acts: o.acts } : {}),
      ...(o.far ? { latency: (m: string) => o.far![m] } : {}),
      ...(o.signed ? { sign: (v: unknown) => signValue(keys.get(id)!.secretKey, v), verify } : {}),
      // Those linked now that may keep it (the keepers), itself too: one whose network went is still
      // linked until its links are found closed.
      candidates: () => [id, ...l.peers].filter((p) => p.startsWith('k')).map((p) => ({ id: p, ...(o.phones?.has(p) && (p === id || sim.t > 2000) ? { weight: 0.3 } : {}) })),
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

  it('what a player that may not act does or adds (a spectator with a client of its own) counts for nothing', () => {
    const f = fight(3, 5, 2, 3, { signed: true, acts: (p) => p !== 'f5' });
    f.run(3000);
    for (const id of ['f5', 'f6']) {
      f.all.get(id)!.act({ name: 'hit', data: { damage: 5 } });
      f.all.get(id)!.add(3);
    }
    f.run(3000);
    expect(f.leaders()[0]!.state).toEqual({ hp: 100_000 - 8, hits: 1, dmg: 3 });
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

  it('a phone that leads hands the lead to its substitute if that one is a computer, once and with nobody waiting; not to one much farther, nor a computer to a phone', () => {
    const phones = new Set(['k0', 'k1', 'k2', 'k3']);
    let moved = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) for (const far of [undefined, { k0: 40, k1: 40, k2: 40, k3: 40, k4: 300 }]) {
      const f = fight(seed, 5, 6, 5, { phones, ...(far ? { far } : {}) });
      f.run(3000, 200);
      const leaders = [meOf(f.leaders()[0]!)];
      let gap = 0;
      const last = new Map<string, number>();
      for (const [id, c] of f.all) if (id.startsWith('k')) c.onView(() => {
        gap = Math.max(gap, f.sim.t - (last.get(id) ?? f.sim.t));
        last.set(id, f.sim.t);
      });
      for (let i = 0; i < 200; i++) {
        f.run(100, 200);
        const l = f.leaders();
        if (l.length === 1 && meOf(l[0]!) !== leaders[leaders.length - 1]) leaders.push(meOf(l[0]!));
      }
      f.run(2000);
      const what = `seed ${seed}${far ? ', the computer far away' : ''}: ${leaders.join(' ')}`;
      if (!far) expect(leaders, what).toEqual(leaders[0] === 'k4' ? ['k4'] : [leaders[0], 'k4']);
      else if (leaders[0] !== 'k4') expect(leaders.length, what).toBe(1);
      moved += leaders.length - 1;
      expect(gap, what).toBeLessThanOrEqual(200);
      expect(f.leaders()[0]!.state.hits, what).toBe(f.sent());
    }
    expect(moved).toBeGreaterThan(0);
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
  it('a leader cut off from every member shows the thing going on all the while (predicted), until it goes on apart or is back', () => {
    for (const seed of [1, 2, 3]) for (const ms of [6000, 14_000]) {
      const f = fight(seed);
      f.run(3000, 500);
      const [l] = f.leaders()[0]!.members as [string], cut = f.all.get(l)!;
      f.sim.split([l], [...f.all.keys()].filter((x) => x !== l));
      let last = { n: cut.viewAt, at: f.sim.t }, still = 0;
      f.sim.run(ms, (t) => {
        if (t % 50 === 0) for (const c of f.all.values()) c.tick();
        if (cut.viewAt !== last.n) last = { n: cut.viewAt, at: f.sim.t };
        still = Math.max(still, f.sim.t - last.at);
      });
      expect(still, `seed ${seed}, ${ms} ms`).toBeLessThanOrEqual(200);
    }
  });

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
    // (Its tick 0 is when it was first led, two seconds in.)
    expect(leader.confirmed).toBeGreaterThan(25);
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
        expect(Math.floor((f.sim.t - c.origin) / 100) - c.at, `seed ${seed} ${id}`).toBeLessThanOrEqual(3);
      }
      f.run(2000);
      expect(leader.state.hits, `seed ${seed}`).toBe(f.sent());
    }
  }, 60_000);

  it('however slow its leader usually is, or just come into the committee, the substitute knows it late well before the others have run out of what they run by themselves (a second)', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const f = fight(seed, 5, 1, 3);
      f.run(3000, 100);
      const lead = f.leaders()[0]!, id = lead.members[0]!;
      const sub = () => [...f.all].find(([p, c]) => p !== id && f.sim.isUp(p) && c.substitute === p && c.members.includes(p))?.[1];
      // Its screen runs once every 0.6 s (a lease is 1 s here): for each substitute, how long it takes to call it late.
      let ranAt = 0, waited = 0;
      const tick = (ms: number) =>
        f.sim.run(ms, (t) => {
          if (t % 50) return;
          if (t % 100 === 0) f.all.get('f5')!.act({ name: 'hit', data: { damage: 5 } }); // (it never goes quiet)
          for (const [p, c] of f.all) if (f.sim.isUp(p) && (p !== id || t - ranAt >= 600)) {
            if (p === id) ranAt = t;
            c.tick();
          }
          const s = sub();
          if (s && s.leader === id && lead.isLeader && !s.late) waited = Math.max(waited, t - ranAt);
        });
      tick(1800);
      f.sim.vanish(lead.members[1]!);
      tick(1800);
      expect(waited, `seed ${seed}`).toBeLessThanOrEqual(450);
    }
  });

  it('a leader that goes right after it took a new substitute, before that one saw a tick: it is called late all the same, in a third of a lease', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const f = fight(seed, 5, 1, 3);
      f.run(3000, 100);
      const lead = f.leaders()[0]!, old = lead.members[1]!;
      f.sim.crash(old);
      for (let i = 0; i < 100 && (lead.members.includes(old) || lead.members.length < 3); i++) f.run(10, 100);
      const sub = f.all.get(lead.members[2]!)!;
      for (let i = 0; i < 20 && !sub.keeping; i++) f.run(10, 100); // its state gets there
      expect(sub.keeping, `seed ${seed}`).toBe(true);
      const at = f.sim.t;
      f.sim.vanish(lead.members[0]!);
      while (!sub.late && !sub.isLeader && f.sim.t - at < 2000) f.run(50, 100);
      expect(f.sim.t - at, `seed ${seed}`).toBeLessThanOrEqual(500);
    }
  });

  it('a slow member slows nobody: the leader stays, the others stay on time, every hit counts once', () => {
    const f = fight(2);
    f.run(3000, 500);
    const leader = f.leaders()[0]!;
    const slowId = leader.members[1]!;
    f.sim.slow(slowId, 700);
    f.run(6000, 500);
    expect(leader.isLeader).toBe(true);
    for (const id of leader.members) if (id !== slowId) expect(Math.floor((f.sim.t - leader.origin) / 100) - f.all.get(id)!.at).toBeLessThanOrEqual(3);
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

  it('a leader that gives way to another tells who watches it too: it is no committee member, and nobody else would', () => {
    const sim = new SimNet({ seed: 5, detectMs: 3000 });
    const ids = ['a', 'b', 'judge'], links = new Map(ids.map((id) => [id, sim.add(id)]));
    for (const a of ids) for (const b of ids) if (a < b) links.get(a)!.hold(b);
    let met = false;
    const all = new Map(ids.map((id) => {
      const l = links.get(id)!;
      const c = new Committee<Boss, { damage: number }>({
        me: id, id: 'boss-1', spec, links: l, size: 2, tickMs: 100, leaseMs: 1000, now: () => sim.t,
        candidates: () => (id === 'judge' || met ? ['a', 'b'] : [id]).map((x) => ({ id: x })),
        auditors: () => (id === 'b' ? ['judge'] : []), // only the one that will give way knows it is watched
        ...(id === 'judge' ? { audit: true } : {}),
      });
      l.onMessage((from, m) => c.receive(from, m));
      return [id, c] as const;
    }));
    const judge = all.get('judge')!, gave: number[] = [], knew: number[] = [];
    all.get('b')!.onGiveWay(() => gave.push(sim.t));
    const run = (ms: number) => sim.run(ms, (t) => {
      if (t % 50 === 0) for (const c of all.values()) c.tick();
      if (gave.length && judge.leader === 'a') knew.push(t);
    });
    run(4000);
    expect([all.get('a')!.isLeader, all.get('b')!.isLeader, judge.leader]).toEqual([true, true, 'b']);
    met = true;
    run(3000);
    expect(gave).toHaveLength(1);
    expect(knew[0]! - gave[0]!).toBeLessThan(300);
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
      for (const c of f.all.values()) (c as unknown as { o: { onFault?: (l: string) => void } }).o.onFault = (l) => lies.push(l);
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
      for (const m of saw) expect(f.all.get(m)!.faulty, `seed ${seed}`).toContain(who);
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
      for (const c of f.all.values()) (c as unknown as { o: { onFault?: (l: string) => void } }).o.onFault = (l) => lies.push(l);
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
    for (const c of f.all.values()) (c as unknown as { o: { onFault?: (l: string) => void } }).o.onFault = (l) => lies.push(l);
    f.run(3000);
    f.run(20_000, 100);
    expect(lies).toEqual([]);
  });

  /** What a cheat's own copy of the game can do: puts something in its pool as if it had been checked. */
  type Inside = { evidence: { sure(a: unknown, s?: string): void }; take(a: unknown): void; o: { onFault?: (l: string, term: number, n: number, what: string) => void } };
  const inside = (c: object) => c as unknown as Inside;
  /** Who was found lying, and in what, by any of them. */
  const watchLies = (f: ReturnType<typeof fight>) => {
    const lies: string[] = [];
    for (const c of f.all.values()) inside(c).o.onFault = (l, _t, _n, what) => lies.push(`${l} ${what}`);
    return lies;
  };

  it('a leader that acts in another player\'s name is replaced, and what it made up is undone: every real hit stays, once', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const f = fight(seed, 5, 6, 3, { signed: true });
      const lies = watchLies(f);
      f.run(3000);
      f.run(2000, 100);
      const liar = f.leaders()[0]!, who = meOf(liar);
      // A hit of f6's that f6 never made, signed with whatever it has.
      const a = { id: 'f6:5000:1', by: seed % 2 ? 'f6' : liar.members[1]!, name: 'hit', data: { damage: 50_000 }, tick: liar.at, at: f.sim.t };
      inside(liar).evidence.sure(a, seed % 3 ? signValue(f.keys.get(who)!.secretKey, a) : undefined);
      inside(liar).take(a);
      f.run(200, 100);
      expect(liar.state.hp, `seed ${seed}`).toBeLessThan(50_000);
      const at = f.sim.t, term = liar.currentTerm;
      let replaced = -1;
      for (let i = 0; i < 100 && replaced < 0; i++) {
        f.run(50, 100);
        const l = f.leaders().filter((c) => c !== liar);
        if (l.length && l[0]!.currentTerm > term) replaced = f.sim.t - at;
      }
      expect(replaced, `seed ${seed}`).toBeGreaterThanOrEqual(0);
      expect(replaced, `seed ${seed}`).toBeLessThanOrEqual(3000);
      expect(new Set(lies), `seed ${seed}`).toEqual(new Set([`${who} action`]));
      f.run(2000, 100);
      f.run(2000);
      const lead = f.leaders().find((c) => c !== liar)!;
      expect(lead.state, `seed ${seed}`).toEqual({ hp: 100_000 - 5 * f.sent(), hits: f.sent(), dmg: 0 });
      for (const c of f.up()) if (c.keeping) expect(c.state, `seed ${seed}`).toEqual(lead.state);
    }
  });

  it('a total a leader made up is undone too', () => {
    for (const seed of [1, 2, 3, 4]) {
      const f = fight(seed, 5, 6, 3, { signed: true, add: true });
      const lies = watchLies(f);
      f.run(3000);
      f.run(2000, 100);
      const liar = f.leaders()[0]!;
      liar.offer('f6', 1_000_000);
      f.run(7000, 100);
      f.run(3000);
      expect(new Set(lies), `seed ${seed}`).toEqual(new Set([`${meOf(liar)} total`]));
      const all = [...f.added.values()].reduce((n, v) => n + v, 0);
      expect(f.leaders().find((c) => c !== liar)!.state, `seed ${seed}`).toEqual({ hp: 100_000 - all, hits: 0, dmg: all });
    }
  });

  it('a leader that leaves a player out (its hits, or its totals) is replaced, and all it did counts', () => {
    for (const add of [false, true])
      for (const seed of [1, 2, 3]) {
        const what = `${add ? 'totals' : 'hits'}, seed ${seed}`;
        const f = fight(seed, 5, 6, 3, { signed: true, add });
        const lies = watchLies(f);
        f.run(3000);
        f.run(1000, 100);
        const liar = f.leaders()[0]!;
        // Nothing of f7's gets to its ticks, whoever passes it on.
        const c = liar as unknown as { take(a: { by: string }, ...x: unknown[]): void; offer(p: string, ...x: unknown[]): void };
        const take = c.take.bind(c), offer = c.offer.bind(c);
        c.take = (a, ...x) => void (a.by !== 'f7' && take(a, ...x));
        c.offer = (p, ...x) => void (p !== 'f7' && offer(p, ...x));
        f.run(9000, 200);
        f.run(2000);
        expect(new Set(lies), what).toEqual(new Set([`${meOf(liar)} left out`]));
        const lead = f.leaders().find((x) => x !== liar)!;
        const all = [...f.added.values()].reduce((n, v) => n + v, 0);
        expect(lead.state, what).toEqual(add ? { hp: 100_000 - all, hits: 0, dmg: all } : { hp: 100_000 - 5 * f.sent(), hits: f.sent(), dmg: 0 });
      }
  });

  it('nobody honest is found at fault: messages late, a leader with a bad line, leaders that crash or go, members that come and go, for a minute each', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8])
      for (const add of [false, true]) {
        const what = `seed ${seed}, ${add ? 'totals' : 'hits'}`;
        const f = fight(seed, 5, 6, 3, { signed: true, add, latency: { base: 40 + 30 * (seed % 4), jitter: 20 * (seed % 5) } });
        const lies = watchLies(f);
        f.run(4000);
        for (let k = 0; k < 6; k++) {
          f.run(8000, 100);
          const l = f.leaders()[0];
          if (!l) continue;
          const id = meOf(l);
          if (k === 1) f.sim.slow(id, 400);
          if (k === 2) f.sim.slow(id, 0);
          if (k === 2) f.sim.crash(id);
          if (k === 3) f.sim.vanish(id);
        }
        f.run(4000);
        expect(lies, what).toEqual([]);
        expect(f.leaders().length, what).toBe(1);
      }
  }, 180_000);

  it('an action passed on in another\'s name, or with one word changed, or kept from long ago, runs nowhere', () => {
    const f = fight(3, 5, 6, 3, { signed: true });
    const lies = watchLies(f);
    const sent: { k?: string; a?: { id: string; by: string; at: number; data: { damage: number } }; s?: string }[] = [];
    f.sim.tamper('f9', (_to, m) => (sent.push(structuredClone(m) as never), m));
    f.run(3000);
    f.all.get('f9')!.act({ name: 'hit', data: { damage: 5 } });
    f.run(1000);
    const lead = f.leaders()[0]!;
    expect(lead.state.hits).toBe(1);
    const real = sent.find((m) => m.k === 'a')!;
    expect(typeof real.s).toBe('string');
    const to = (m: unknown) => {
      for (const c of f.up()) f.links.get('f8')!.send(meOf(c), m, { reliable: true });
    };
    const tag = { t: COMMITTEE_TAG, i: 'boss-1', k: 'a' };
    const next = { ...real.a!, id: real.a!.id.replace(/\d+$/, (n) => String(Number(n) + 1)) };
    to({ ...tag, a: next }); // nobody's signature
    to({ ...tag, a: next, s: real.s }); // another action's
    to({ ...tag, a: { ...real.a!, data: { damage: 9000 } }, s: real.s }); // changed
    to({ ...tag, as: [[next, real.s], [next]] });
    // Its own, signed, but made an hour before the thing was there (kept from another time).
    const old = { ...next, id: next.id.replace(/:\d+:/, ':1:'), by: 'f7', at: f.sim.t - 3_600_000 };
    to({ ...tag, a: old, s: signValue(f.keys.get('f7')!.secretKey, { t: 'm2p.cm.a/boss-1', by: 'f7', i: old.id, d: { a: old } }) });
    f.run(2000);
    expect(lead.state).toEqual({ hp: 99_995, hits: 1, dmg: 0 });
    // The same of now does: what is signed is what counts, whoever brings it.
    const now = { ...old, id: 'f7:2:1', at: f.sim.t };
    f.links.get('f8')!.send(meOf(lead), { ...tag, a: now, s: signValue(f.keys.get('f7')!.secretKey, { t: 'm2p.cm.a/boss-1', by: 'f7', i: now.id, d: { a: now } }) }, { reliable: true });
    f.run(3000);
    expect(f.leaders()[0]!.state).toEqual({ hp: 99_990, hits: 2, dmg: 0 });
    expect(lies).toEqual([]);
  });

  it('an action that came up a tree to a member (root of the other tree) gets to the leader and runs once, and every member can show it', () => {
    for (const seed of [1, 2, 3]) {
      const f = fight(seed, 5, 1, 3, { signed: true });
      const lies = watchLies(f);
      f.run(3000);
      const lead = f.leaders()[0]!, sub = f.all.get(lead.members[1]!)!;
      const a = { id: 'far:7:1', by: 'k4', name: 'hit', data: { damage: 5 }, tick: 3, at: f.sim.t };
      sub.relay(a, 'k4', signValue(f.keys.get('k4')!.secretKey, { t: 'm2p.cm.a/boss-1', by: 'k4', i: a.id, d: { a } }));
      f.run(1000);
      expect(lead.state.hits, `seed ${seed}`).toBe(1);
      f.run(4000);
      expect(lead.isLeader, `seed ${seed}`).toBe(true);
      expect(lies, `seed ${seed}`).toEqual([]);
      for (const m of lead.members) expect(f.all.get(m)!.state, `seed ${seed}`).toEqual({ hp: 99_995, hits: 1, dmg: 0 });
    }
  });

  it('what a tick gives is not signed by its members until what gave it is shown to be real: a leader that gives away what another has, in its name, gets nothing signed', () => {
    type Bag = { of: Record<string, string> };
    const bag: CommitteeSpec<Bag, { item: string; to: string }> = {
      spawn: () => ({ of: { sword: 'f1' } }),
      step: (b, acts) => ({ of: acts.reduce((o, a) => (o[a.data.item] === a.by ? { ...o, [a.data.item]: a.data.to } : o), b.of) }),
    };
    for (const forged of [false, true])
      for (const seed of [1, 2, 3]) {
        const sim = new SimNet({ seed });
        const ids = ['k0', 'k1', 'k2', 'f1'], keys = keysOf(seed, ids);
        const links = new Map(ids.map((id) => [id, sim.add(id)]));
        for (const a of ids) for (const b of ids) if (a < b) links.get(a)!.hold(b);
        const signed: string[] = [];
        const cs = new Map(ids.map((id) => {
          const l = links.get(id)!;
          const c = new Committee<Bag, { item: string; to: string }>({
            me: id, id: 'bag', spec: bag, links: l, size: 3, tickMs: 100, leaseMs: 1000, now: () => sim.t,
            sign: (v) => signValue(keys.get(id)!.secretKey, v), verify: (p, v, x) => verifyValue(keys.get(p)?.publicKey ?? '', v, x),
            candidates: () => [id, ...l.peers].filter((p) => p.startsWith('k')).map((p) => ({ id: p })),
            gives: (a, b, n) => (a.of.sword !== b.of.sword ? [{ id: `sword-${n}`, player: b.of.sword!, add: { gold: 1 } }] : []),
          });
          l.onMessage((from, m) => void c.receive(from, m));
          c.onGift((g) => signed.push(`${id} ${g.player}`));
          return [id, c];
        }));
        const run = (ms: number) => sim.run(ms, (t) => {
          if (t % 50 === 0) for (const c of cs.values()) c.tick();
        });
        run(3000);
        const lead = [...cs.values()].find((c) => c.isLeader)!, who = meOf(lead);
        if (forged) {
          const a = { id: 'f1:9:1', by: 'f1', name: 'give', data: { item: 'sword', to: who }, tick: lead.at, at: sim.t };
          inside(lead).evidence.sure(a, 'x');
          inside(lead).take(a);
        } else cs.get('f1')!.act({ name: 'give', data: { item: 'sword', to: who } });
        run(6000);
        const others = lead.members.length === 3 ? signed.filter((x) => !x.startsWith(who)) : signed.filter((x) => !x.startsWith(who));
        const after = [...cs.values()].find((c) => c.isLeader && (!forged || c !== lead))!;
        expect(after.state.of.sword, `forged ${forged}, seed ${seed}`).toBe(forged ? 'f1' : who);
        expect(others.sort(), `forged ${forged}, seed ${seed}`).toEqual(forged ? [] : ['k0', 'k1', 'k2'].filter((k) => k !== who).map((k) => `${k} ${who}`));
      }
  });

  /**
   * Keepers that may hold the boss (`k*`) and a fighter (`p0`), all linked, for waking: each reads
   * what it slept with (`kept`, kept a minute before tick 0) after `late` ms (each its own, by id),
   * and heals it 1 a 100 ms asleep. `liar`: its wake gives it 1 hp, or (`invents`) it says it read
   * a version nobody else did, or (`denies`) that nothing was kept. `failing`: how many times each
   * read fails first.
   */
  const sleepers = (o: { late?: number | ((id: string) => number); older?: string; liar?: string; invents?: boolean; denies?: boolean; failing?: (id: string) => number; kept?: { v: number; at: number; s: Boss; c?: unknown } | null }) => {
    const sim = new SimNet({ seed: 4, detectMs: 3000 });
    const ids = ['k0', 'k1', 'k2', 'p0'];
    const links = new Map(ids.map((id) => [id, sim.add(id)]));
    for (const a of ids) for (const b of ids) if (a < b) links.get(a)!.hold(b);
    const kept = o.kept === undefined ? { v: 3, at: -60_000, s: { hp: 400, hits: 7, dmg: 0 } } : o.kept;
    const pending: { at: number; run: () => void }[] = [];
    const reads = new Map<string, number>();
    const lies: string[] = [], whats = new Set<string>(), gifts: string[] = [];
    const cs = new Map<string, Committee<Boss, { damage: number }>>();
    for (const id of ids) {
      const l = links.get(id)!;
      const c = new Committee<Boss, { damage: number }>({
        me: id, id: 'boss', spec, links: l, size: 3, tickMs: 100, leaseMs: 1000, now: () => sim.t,
        candidates: () => [id, ...l.peers].filter((p) => p.startsWith('k')).map((p) => ({ id: p })),
        slept: () => {
          const n = (reads.get(id) ?? 0) + 1;
          reads.set(id, n);
          const late = typeof o.late === 'function' ? o.late(id) : (o.late ?? 300);
          return new Promise((res, rej) => pending.push({
            at: sim.t + late,
            run: () => {
              if (n <= (o.failing?.(id) ?? 0)) return rej(new Error('hub'));
              if (id === o.liar && o.invents) return res({ v: 9, at: -60_000, s: { hp: 1, hits: 0, dmg: 0 } });
              if (id === o.liar && o.denies) return res(undefined);
              if (id === o.older && kept) return res({ ...kept, v: kept.v - 1, s: { ...kept.s, hits: 0 } });
              res(kept ?? undefined);
            },
          }));
        },
        wake: (k, ms) => (id === o.liar && !o.invents ? { ...(k as Boss), hp: 1 } : { ...(k as Boss), hp: (k as Boss).hp + Math.floor(ms / 100) }),
        gives: (a, b) => (b.hits > a.hits ? [{ id: `hit-${b.hits}`, player: 'p0', add: { gold: 1 } }] : []),
        onFault: (x, _t, _n, what) => (lies.push(x), whats.add(what)),
      });
      l.onMessage((from, m) => c.receive(from, m));
      if (id === 'k0') c.onGift((g) => gifts.push(g.id));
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
    return { sim, links, cs, run, reads, lies, whats, gifts, leader, members };
  };
  /** The hits the boss took on top of what it slept with, whatever it healed (a minute and the time to wake). */
  const wokenWith = (b: Boss, hits: number) => {
    expect(b.hits).toBe(7 + hits);
    expect(b.hp - 400 + 10 * hits).toBeGreaterThanOrEqual(600);
    expect(b.hp - 400 + 10 * hits).toBeLessThanOrEqual(760);
  };

  it('wake: each member works out what the thing slept with, woken for the time it slept, and the leader\'s tick is checked with it; hits made while it waited count on top, none lost', async () => {
    const w = sleepers({ late: 1000 });
    // Linked, the committee formed, its leader waiting for what it slept with: a hit then.
    await w.run(700);
    expect(w.leader()).toBeDefined();
    w.cs.get('p0')!.act({ name: 'hit', data: { damage: 10 } });
    await w.run(4000);
    // Each keeper read it once (the fighter, outside the committee, never).
    expect([...w.reads].sort()).toEqual([['k0', 1], ['k1', 1], ['k2', 1]]);
    wokenWith(w.leader().state, 1);
    for (const c of w.members()) expect(c.state).toEqual(w.leader().state);
    expect(w.lies).toEqual([]);
    expect(w.gifts).toEqual(['hit-8']);
  });

  it('wake, the hub slow or down: the thing goes on as spawned meanwhile (`awake` false), giving nothing; once it is read, however late, it is what it slept with and every hit made since runs on it', async () => {
    // Slow for all; down for a while (each read fails five times: half a minute).
    for (const o of [{ late: 4000 }, { late: 100, failing: () => 5 }]) {
      const w = sleepers(o);
      await w.run(2600);
      const l = w.leader();
      expect(l.awake).toBe(false);
      for (let i = 0; i < 6; i++) {
        w.cs.get(i % 2 ? 'p0' : 'k1')!.act({ name: 'hit', data: { damage: 10 } });
        await w.run(100);
      }
      await w.run(300);
      // What they do shows at once, on the boss as spawned; a try for something of it is not answered yes on it.
      expect(l.state).toEqual({ hp: 100_000 - 60, hits: 6, dmg: 0 });
      const tried = w.cs.get('k1')!.attempt({ name: 'hit', data: { damage: 10 } });
      expect(w.gifts).toEqual([]);
      await w.run(o.failing ? 36_000 : 6000);
      expect(w.leader().awake).toBe(true);
      const hits = (await tried.outcome) === 'confirmed' ? 7 : 6;
      expect(w.leader().state.hits).toBe(7 + hits);
      expect(w.leader().state.hp).toBeLessThan(2000);
      for (const c of w.members()) expect(c.state).toEqual(w.leader().state);
      expect(w.lies).toEqual([]);
      // Given once, for the boss it was (one tick ran them all, or two): never for the one as spawned.
      for (const g of w.gifts) expect(Number(g.slice(4))).toBeGreaterThan(7);
      expect(w.gifts.length).toBeGreaterThan(0);
    }
  });

  it('wake, nothing kept: what it gave as spawned while the hub was slow is given once that is known', async () => {
    const w = sleepers({ late: 4000, kept: null });
    await w.run(2600);
    w.cs.get('p0')!.act({ name: 'hit', data: { damage: 10 } });
    await w.run(1000);
    expect(w.leader().state.hits).toBe(1);
    expect(w.gifts).toEqual([]);
    await w.run(3000);
    expect(w.leader().awake).toBe(true);
    expect(w.leader().state).toEqual({ hp: 99_990, hits: 1, dmg: 0 });
    expect(w.gifts).toEqual(['hit-1']);
  });

  it('wake: a leader that wakes it otherwise, invents what was kept or says nothing was, is caught by its members and replaced, and the thing is as it should have woken', async () => {
    for (const lie of [{}, { invents: true }, { denies: true }]) {
      let caught = 0;
      for (const liar of ['k0', 'k1', 'k2']) {
        const what = `${JSON.stringify(lie)} ${liar}`;
        const w = sleepers({ late: 300, liar, ...lie });
        await w.run(6000);
        caught += w.lies.length ? 1 : 0;
        if (w.lies.length) expect([...new Set(w.lies)], what).toEqual([liar]);
        const honest = w.members().filter((c) => c !== w.cs.get(liar));
        expect(honest.length, what).toBeGreaterThanOrEqual(2);
        for (const c of honest) {
          expect(c.state.hp, what).toBeGreaterThanOrEqual(1000);
          expect(c.state, what).toEqual(honest[0]!.state);
        }
      }
      // The liar led at the wake in one of the three runs (the same one leads each time): caught there.
      expect(caught, JSON.stringify(lie)).toBe(1);
    }
  });

  it('wake: a leader cut off from the hub hands nothing over but is replaced by a member that read it, and nobody is accused; a member that cannot read it takes the leader\'s', async () => {
    const never = 1e9;
    let replaced = 0;
    for (const cut of ['k0', 'k1', 'k2']) {
      const w = sleepers({ late: 300, failing: (id) => (id === cut ? never : 0) });
      await w.run(1200);
      const first = w.leader();
      await w.run(8000);
      expect(w.lies, cut).toEqual([]);
      if (w.leader() !== first) replaced++;
      expect(w.leader(), cut).not.toBe(w.cs.get(cut));
      wokenWith({ ...w.leader().state }, 0);
      for (const c of w.members()) expect(c.state, cut).toEqual(w.leader().state);
    }
    expect(replaced).toBe(1);
  });

  it('wake: a member that missed the tick it woke at, and stands when the leader goes, gets that tick from another and leads from the woken state at once', async () => {
    const w = sleepers({ late: 700 });
    await w.run(1000);
    const l = w.leader(), [lead, sub] = l.members as string[];
    // From the tick it wakes at, nothing of the leader's reaches its substitute.
    expect(l.awake).toBe(false);
    let woke = false;
    w.sim.tamper(lead!, (to, m) => ((woke ||= (m as { wk?: unknown }).wk !== undefined) && to === sub ? undefined : m));
    for (let i = 0; i < 40 && !w.leader()?.awake; i++) await w.run(50);
    expect(w.leader().awake).toBe(true);
    await w.run(150);
    expect(w.cs.get(sub!)!.awake).toBe(false);
    w.sim.crash(lead!);
    w.cs.delete(lead!);
    const at = w.sim.t;
    let led = -1;
    for (let i = 0; i < 80 && led < 0; i++) {
      await w.run(50);
      if (w.cs.get(sub!)!.isLeader) led = w.sim.t - at;
    }
    expect(led).toBeGreaterThan(0);
    expect(led).toBeLessThanOrEqual(1500);
    expect(w.leader()).toBe(w.cs.get(sub!));
    await w.run(500);
    wokenWith(w.leader().state, 0);
    for (const c of w.members()) expect(c.state).toEqual(w.leader().state);
    expect(w.lies).toEqual([]);
  });

  it('wake: a total or an action sent again to those that wake it counts nothing twice (`counts`, kept with its state)', async () => {
    const w = sleepers({ late: 300, kept: null });
    await w.run(2000);
    const p0 = w.cs.get('p0')!;
    p0.add(500);
    p0.act({ name: 'hit', data: { damage: 10 } });
    await w.run(2000);
    const at = w.sim.t;
    const l = w.leader();
    expect(l.state).toEqual({ hp: 99_490, hits: 1, dmg: 500 });
    const kept = { v: 1, at, s: structuredClone(l.state), c: JSON.parse(JSON.stringify(l.counts(10_000))) as unknown };
    // Every member at the same tick keeps the same.
    for (const c of w.members()) expect(c.counts(10_000)).toEqual(l.counts(10_000));
    expect(l.counts(5)).toBeUndefined();
    // Its keepers all go at once; the fighter stays, adds more, and others wake it: they count only that.
    const sim = w.sim, more = ['k3', 'k4', 'k5'];
    for (const id of ['k0', 'k1', 'k2']) {
      sim.crash(id);
      w.cs.delete(id);
    }
    for (const id of more) {
      const l2 = sim.add(id);
      for (const other of ['p0', ...more]) if (other < id && other !== id) l2.hold(other);
      l2.hold('p0');
      const c = new Committee<Boss, { damage: number }>({
        me: id, id: 'boss', spec, links: l2, size: 3, tickMs: 100, leaseMs: 1000, now: () => sim.t,
        candidates: () => [id, ...l2.peers].filter((p) => p.startsWith('k')).map((p) => ({ id: p })),
        slept: () => Promise.resolve(kept), wake: (k) => k as Boss,
      });
      l2.onMessage((from, m) => c.receive(from, m));
      w.cs.set(id, c);
    }
    p0.add(20);
    // (The new leader's states tell the fighter who keeps it now, as in `World`.)
    for (let t = 0; t < 9000; t += 500) {
      await w.run(500);
      const l2 = [...w.cs.values()].find((c) => c !== p0 && c.isLeader);
      if (l2) p0.observe(l2.currentTerm, l2.members);
    }
    expect(w.leader().state).toEqual({ hp: 99_470, hits: 1, dmg: 520 });
  });

  it('a thing known long before anyone may keep it (a boss far away), or whose keepers were all away for long: once kept, one leads and stays, its ticks from then, not all those nobody ran', () => {
    for (const seed of [1, 2, 3]) {
      const sim = new SimNet({ seed, detectMs: 3000 });
      const ids = ['k0', 'k1', 'k2'];
      const links = new Map(ids.map((id) => [id, sim.add(id)]));
      for (const a of ids) for (const b of ids) if (a < b) links.get(a)!.hold(b);
      let near = false, on = true, most = 0;
      const cs = ids.map((id) => {
        const l = links.get(id)!;
        const c = new Committee<Boss, { damage: number }>({ me: id, id: 'boss', spec, links: l, size: 3, tickMs: 100, leaseMs: 1500, now: () => sim.t, candidates: () => (near ? [id, ...l.peers].map((p) => ({ id: p })) : []) });
        l.onMessage((from, m) => on && c.receive(from, m));
        return c;
      });
      const run = (ms: number) => sim.run(ms, (t) => {
        if (t % 50 || !on) return;
        const was = cs.map((c) => c.at);
        for (const c of cs) c.tick();
        most = Math.max(most, ...cs.map((c, i) => c.at - was[i]!));
      });
      // Ten minutes knowing it, nobody near; then they come.
      run(600_000);
      near = true;
      run(5000);
      const leader = cs.find((c) => c.isLeader)!, term = leader.currentTerm;
      for (let i = 0; i < 5; i++) {
        run(2000);
        expect(cs.filter((c) => c.isLeader), `seed ${seed}`).toEqual([leader]);
        for (const c of cs) expect(Math.floor((sim.t - c.origin) / 100) - c.at, `seed ${seed}`).toBeLessThanOrEqual(8);
      }
      expect(leader.currentTerm, `seed ${seed}`).toBe(term);
      // All their screens off for ten minutes, and on again.
      on = false;
      run(600_000);
      on = true;
      run(6000);
      for (let i = 0; i < 5; i++) {
        run(2000);
        expect(cs.filter((c) => c.isLeader).length, `seed ${seed}`).toBe(1);
        const l = cs.find((c) => c.isLeader)!;
        cs.forEach((c, k) => l.members.includes(ids[k]!) && expect(Math.abs(l.at - c.at), `seed ${seed}`).toBeLessThanOrEqual(8));
      }
      expect(cs.find((c) => c.isLeader)!.members.length, `seed ${seed}`).toBe(3);
      cs[0]!.act({ name: 'hit', data: { damage: 1 } });
      run(1500);
      for (const c of cs) expect(c.state.hits, `seed ${seed}`).toBe(1);
      // Never all the ticks nobody ran, one after another.
      expect(most, `seed ${seed}`).toBeLessThanOrEqual(110);
    }
  }, 60_000);

  it('the first action on a thing that was quiet finds its leader: it is not taken for gone because it owed no tick', () => {
    let changed = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const sim = new SimNet({ seed, detectMs: 3000, latency: { base: 30, jitter: 10 } });
      const ids = ['k0', 'k1', 'k2', 'p0'];
      const links = new Map(ids.map((id) => [id, sim.add(id)]));
      for (const a of ids) for (const b of ids) if (a < b) links.get(a)!.hold(b);
      const cs = ids.map((id) => {
        const l = links.get(id)!;
        const c = new Committee<Boss, { damage: number }>({ me: id, id: 'boss', spec, links: l, size: 3, tickMs: 100, leaseMs: 1500, now: () => sim.t, candidates: () => [id, ...l.peers].filter((p) => p.startsWith('k')).map((p) => ({ id: p })) });
        l.onMessage((from, m) => c.receive(from, m));
        return c;
      });
      let last = 0;
      const run = (ms: number) => sim.run(ms, (t) => {
        if (t - last < 20) return;
        last = t;
        for (const c of cs) c.tick();
      });
      // The action comes anywhere between two of the ticks it sends now and then.
      run(8000 + seed * 37);
      const term = cs[0]!.currentTerm;
      cs[3]!.act({ name: 'hit', data: { damage: 1 } });
      run(2000);
      if (cs[0]!.currentTerm !== term) changed++;
      expect(cs[0]!.state.hits, `seed ${seed}`).toBe(1);
    }
    expect(changed).toBe(0);
  }, 60_000);

  /**
   * Players `k0`…`k5` (three keep the boss), all linked, each outside the committee shown its state
   * by its leader every 200 ms (as `World` does); `go` takes some out: they say so, or crash.
   */
  const keepers = (seed: number, n = 6) => {
    const sim = new SimNet({ seed, detectMs: 3000 });
    const ids = Array.from({ length: n }, (_, i) => `k${i}`);
    const links = new Map(ids.map((id) => [id, sim.add(id)]));
    for (const a of ids) for (const b of ids) if (a < b) links.get(a)!.hold(b);
    const keys = keysOf(seed, ids);
    const off = new Set<string>();
    type Shown = { s: Boss; n: number; z: number; at: number; awake: boolean };
    const shown = new Map<string, Shown>();
    const cs = new Map(ids.map((id) => {
      const l = links.get(id)!;
      const c = new Committee<Boss, { damage: number }>({
        me: id, id: 'boss', spec, links: l, size: 3, tickMs: 100, leaseMs: 1000, now: () => sim.t,
        sign: (v) => signValue(keys.get(id)!.secretKey, v), verify: (p, v, x) => verifyValue(keys.get(p)?.publicKey ?? '', v, x),
        candidates: () => [id, ...l.peers].filter((p) => !off.has(p)).map((p) => ({ id: p })),
        shown: () => shown.get(id),
      });
      l.onMessage((from, m) => {
        if (off.has(id)) return;
        const x = m as { t?: string; s: Boss; n: number; z: number; term: number; m: string[] };
        if (x.t !== 'shown') return void c.receive(from, m);
        shown.set(id, { s: x.s, n: x.n, z: x.z, at: sim.t, awake: true });
        c.observe(x.term, x.m);
      });
      return [id, c] as const;
    }));
    const up = () => [...cs].filter(([id]) => !off.has(id)).map(([, c]) => c);
    const run = (ms: number, each?: () => void) => sim.run(ms, (t) => {
      if (t % 50 === 0) for (const c of up()) c.tick();
      if (t % 200 === 0) for (const [id, c] of cs) if (!off.has(id) && c.isLeader) for (const p of links.get(id)!.peers) if (!c.members.includes(p)) links.get(id)!.send(p, { t: 'shown', s: c.state, n: c.at, z: c.origin, term: c.currentTerm, m: c.members });
      each?.();
    });
    const leaders = () => up().filter((c) => c.isLeader);
    const go = (gone: readonly string[], how: 'say' | 'crash') => {
      for (const id of gone) {
        if (how === 'say') cs.get(id)!.leave();
        else sim.crash(id);
        off.add(id);
      }
    };
    return { sim, ids, links, cs, off, run, up, leaders, go };
  };

  it('its keepers go, one, two or all of them at once: those left go on, at once if they said so, within twelve seconds if they crashed; what was done to the thing is kept, and it never stops for good', () => {
    const most: Record<string, number> = {};
    for (const how of ['say', 'crash'] as const)
      for (const many of [1, 2, 3])
        for (const seed of [1, 2, 3]) {
          const what = `${how} ${many} seed ${seed}`;
          const f = keepers(seed);
          f.run(5000);
          for (const c of f.up()) c.act({ name: 'hit', data: { damage: 1 } });
          f.up()[0]!.add(5);
          f.run(1500);
          expect(f.leaders()[0]!.state, what).toEqual({ hp: 99_989, hits: 6, dmg: 5 });
          const at = f.sim.t;
          f.go([...f.leaders()[0]!.members].slice(0, many), how);
          let back = -1;
          for (let i = 0; i < 400 && back < 0; i++) {
            f.run(50);
            if (f.leaders().length) back = f.sim.t - at;
          }
          expect(back, what).toBeGreaterThan(0);
          const k = many < 3 ? how : `${how} all`;
          most[k] = Math.max(most[k] ?? 0, back);
          // (With all three gone, each player's first total of the next five seconds is taken as counted already.)
          f.run(6000);
          // One leader, three keepers again, what was done to it as it was, and it goes on.
          expect(f.leaders().length, what).toBe(1);
          expect(f.leaders()[0]!.members.length, what).toBe(3);
          expect(f.leaders()[0]!.state, what).toEqual({ hp: 99_989, hits: 6, dmg: 5 });
          for (const c of f.up()) c.act({ name: 'hit', data: { damage: 1 } });
          f.up()[1]!.add(7);
          f.run(3000);
          const left = 6 - many;
          expect(f.leaders()[0]!.state, what).toEqual({ hp: 99_989 - left - 7, hits: 6 + left, dmg: 12 });
          for (const c of f.up()) if (f.leaders()[0]!.members.includes(meOf(c))) expect(c.state, what).toEqual(f.leaders()[0]!.state);
        }
    expect(most.say).toBeLessThanOrEqual(600);
    expect(most['say all']).toBeLessThanOrEqual(3500);
    expect(most.crash).toBeLessThanOrEqual(12_000);
    expect(most['crash all']).toBeLessThanOrEqual(12_000);
  }, 60_000);

  it('cut in two for long: both sides go on (nobody waits for good), and once back together the larger side\'s goes on, with every hit made on either, once', () => {
    for (const seed of [1, 2, 3, 4]) {
      const f = keepers(seed);
      f.run(5000);
      const [l, a, b] = f.leaders()[0]!.members as string[];
      const rest = f.ids.filter((x) => x !== l && x !== a && x !== b);
      // The leader (or, in turn, a member) alone on one side.
      const alone = seed % 2 ? l! : a!;
      f.sim.split([alone], f.ids.filter((x) => x !== alone));
      let hits = 0;
      for (let i = 0; i < 50; i++) {
        f.run(500);
        for (const id of [alone, rest[0]!]) {
          f.cs.get(id)!.act({ name: 'hit', data: { damage: 1 } });
          hits++;
        }
        f.cs.get(alone)!.add(1);
      }
      f.run(500);
      // Each side has its leader, and shows what was done on it.
      expect(f.leaders().length, `seed ${seed}`).toBe(2);
      expect(f.cs.get(alone)!.state.hits, `seed ${seed}`).toBeGreaterThan(20);
      const larger = f.leaders().find((c) => c !== f.cs.get(alone))!;
      const was = structuredClone(larger.state);
      expect(was.hits, `seed ${seed}`).toBeGreaterThan(20);
      f.sim.heal();
      for (const x of f.ids) for (const y of f.ids) if (x < y) f.links.get(x)!.hold(y);
      let least = Infinity;
      f.run(8000, () => (least = Math.min(least, larger.state.hits)));
      expect(f.leaders().length, `seed ${seed}`).toBe(1);
      expect(meOf(f.leaders()[0]!), `seed ${seed}`).not.toBe(alone);
      // What the larger side had never went back.
      expect(least, `seed ${seed}`).toBeGreaterThanOrEqual(was.hits);
      expect(f.leaders()[0]!.state, `seed ${seed}`).toEqual({ hp: 100_000 - hits - 50, hits, dmg: 50 });
    }
  }, 60_000);

  it('three committees that meet at once: one goes on, and what a member of any of them shows lets those that followed its leader follow that one', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const sim = new SimNet({ seed, detectMs: 3000 });
      const ids = ['k0', 'k1', 'k2', 'k3', 'k4', 'k5'];
      const links = new Map(ids.map((id) => [id, sim.add(id)]));
      for (const a of ids) for (const b of ids) if (a < b) links.get(a)!.hold(b);
      let known = false;
      const cs = new Map(ids.map((id, i) => {
        const l = links.get(id)!, pair = [ids[i], ids[(i + 3) % 6]];
        const c = new Committee<Boss, { damage: number }>({ me: id, id: 'boss', spec, links: l, size: 2, tickMs: 100, leaseMs: 1000, now: () => sim.t, candidates: () => (known ? ids : pair).map((p) => ({ id: p! })) });
        l.onMessage((from, m) => c.receive(from, m));
        return [id, c] as const;
      }));
      const run = (ms: number) => sim.run(ms, (t) => {
        if (t % 50 === 0) for (const c of cs.values()) c.tick();
      });
      run(4000);
      const had = new Map([...cs].map(([id, c]) => [id, c.mandate!]));
      expect(new Set([...had.values()].map((m) => m.l)).size, `seed ${seed}`).toBe(3);
      for (const c of cs.values()) c.act({ name: 'hit', data: { damage: 10 } });
      run(500);
      known = true;
      run(5000);
      const leaders = [...cs.values()].filter((c) => c.isLeader);
      expect(leaders, `seed ${seed}`).toHaveLength(1);
      const l = leaders[0]!.leader!;
      expect(leaders[0]!.state.hits, `seed ${seed}`).toBe(6);
      for (const [id, c] of cs) {
        expect(c.leader, `seed ${seed} ${id}`).toBe(l);
        const roots = new MandateRoots('boss');
        roots.take([had.get(id)!]);
        roots.take([c.mandate!]);
        expect(roots.current?.root, `seed ${seed} ${id}, that followed ${had.get(id)!.l}`).toBe(l);
      }
    }
  });

  it('two leaders that give way to each other at the same moment: one of the two goes on at once, and every hit counts once', () => {
    const sim = new SimNet({ seed: 1, detectMs: 3000 });
    const ids = ['k0', 'k1'];
    const links = new Map(ids.map((id) => [id, sim.add(id)]));
    links.get('k0')!.hold('k1');
    // Linked, neither knows yet that the other may keep it.
    let known = false;
    const cs = new Map(ids.map((id) => {
      const l = links.get(id)!;
      const c = new Committee<Boss, { damage: number }>({ me: id, id: 'boss', spec, links: l, size: 2, tickMs: 100, leaseMs: 1000, now: () => sim.t, candidates: () => (known ? ids : [id]).map((p) => ({ id: p })) });
      l.onMessage((from, m) => c.receive(from, m));
      return [id, c] as const;
    }));
    const run = (ms: number) => sim.run(ms, (t) => {
      if (t % 50 === 0) for (const c of cs.values()) c.tick();
    });
    run(4000);
    for (const id of ids) cs.get(id)!.act({ name: 'hit', data: { damage: 10 } });
    run(500);
    expect([...cs.values()].map((c) => c.isLeader)).toEqual([true, true]);
    known = true;
    // Each is shown the other's as the older thing.
    for (const [me, l] of [['k0', 'k1'], ['k1', 'k0']] as const) {
      const c = cs.get(me)!, r = { term: c.currentTerm, l, m: [l], n: 1, o: -1e6, s: '' };
      c.receive(l, { t: 'm2p.cm', i: 'boss', k: 'x', term: c.currentTerm, l, m: [l], n: 1, md: [{ i: 'boss', term: c.currentTerm, l, m: [l], v: [[l, '']], r }] });
    }
    expect([...cs.values()].map((c) => c.isLeader)).toEqual([false, false]);
    run(500);
    expect([...cs.values()].map((c) => c.leader)).toEqual(['k0', 'k0']);
    run(3000);
    for (const c of cs.values()) expect(c.state.hits).toBe(2);
  });

  it('two committees of one thing that meet: the older thing goes on, however many elections the newer one had', () => {
    for (const seed of [1, 2, 3]) {
      const f = keepers(seed);
      const old = ['k0', 'k1', 'k2'], young = ['k3', 'k4', 'k5'];
      f.sim.split(old, young);
      for (const id of young) f.off.add(id);
      f.run(20_000);
      for (const id of old) for (let i = 0; i < 5; i++) f.cs.get(id)!.act({ name: 'hit', data: { damage: 1 } });
      f.run(3000);
      const older = f.leaders()[0]!;
      expect(older.state.hits, `seed ${seed}`).toBe(15);
      for (const id of young) f.off.delete(id);
      f.run(4000);
      // The newer one changes leader a few times: its term is far higher.
      for (let i = 0; i < 4; i++) {
        const lead = f.leaders().find((c) => young.includes(meOf(c)))!;
        lead.handTo(lead.members[1]!);
        f.run(1500);
      }
      const newer = f.leaders().find((c) => young.includes(meOf(c)))!;
      expect(newer.currentTerm, `seed ${seed}`).toBeGreaterThan(older.currentTerm + 2);
      f.cs.get('k3')!.act({ name: 'hit', data: { damage: 1 } });
      f.run(1000);
      f.sim.heal();
      for (const x of f.ids) for (const y of f.ids) if (x < y) f.links.get(x)!.hold(y);
      f.run(10_000);
      expect(f.leaders().length, `seed ${seed}`).toBe(1);
      expect(f.leaders()[0]!.state.hits, `seed ${seed}`).toBe(16);
      expect(old, `seed ${seed}`).toContain(meOf(f.leaders()[0]!));
    }
  }, 60_000);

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

  it('wake: two committees apart, only one of which could read what the thing slept with, meet: the one that has it goes on (older or newer, whatever its id), and every hit made on either side is on it', async () => {
    for (const cut of [['k0'], ['k1', 'k2', 'p0']]) for (const later of [0, 4000]) {
      const what = `without the hub: ${cut.join()}, ${later} ms later`;
      const w = sleepers({ late: later ? (id) => (cut.includes(id) ? 0 : later) : 300, failing: (id) => (cut.includes(id) ? 1e9 : 0) });
      w.sim.split(['k0'], ['k1', 'k2', 'p0']);
      await w.run(9000);
      const has = [...w.cs].filter(([, c]) => c.isLeader).map(([id, c]) => [cut.includes(id), c.awake]);
      expect(has.sort(), what).toEqual([[false, true], [true, false]]);
      w.cs.get('k0')!.act({ name: 'hit', data: { damage: 10 } });
      w.cs.get('k1')!.act({ name: 'hit', data: { damage: 10 } });
      await w.run(1000);
      w.sim.heal();
      for (const x of w.cs.keys()) for (const y of w.cs.keys()) if (x < y) w.links.get(x)!.hold(y);
      let slept = 0;
      for (let t = 0; t < 8000; t += 100) {
        await w.run(100);
        // What had it goes on: nobody on that side sees it as spawned again.
        for (const [id, c] of w.cs) if (id !== 'p0' && !cut.includes(id) && (!c.awake || c.state.hits < 8)) slept++;
      }
      expect(slept, what).toBe(0);
      expect([...w.cs.values()].filter((c) => c.isLeader), what).toHaveLength(1);
      expect(w.leader().awake, what).toBe(true);
      expect(w.leader().state.hits, what).toBe(9);
      for (const c of w.members()) expect(c.state, what).toEqual(w.leader().state);
      expect(w.lies, what).toEqual([]);
    }
  });

  it('wake: an honest leader that read what was kept a moment before another committee kept it again: replaced for a moment as having an older copy (`stale`), never as a liar, and what was kept last is what goes on', async () => {
    let seen = 0;
    for (const older of ['k0', 'k1', 'k2']) {
      const w = sleepers({ late: 300, older });
      await w.run(6000);
      if (w.lies.length) {
        seen++;
        expect(w.lies.every((x) => x === older)).toBe(true);
        expect([...w.whats]).toEqual(['stale']);
      }
      for (const c of w.members()) expect(c.state.hits, older).toBe(7);
      await w.run(12_000);
      expect(w.members().every((c) => !c.faulty.length), older).toBe(true);
    }
    expect(seen).toBe(1);
  });

  it('a hub that always takes long to answer (longer than a read is waited for): the late answer counts, and the thing wakes', async () => {
    for (const late of [11_000, 25_000]) {
      const f = sleepers({ late });
      await f.run(late + 8000);
      const lead = [...f.cs.values()].find((c) => c.isLeader)!;
      expect([lead.awake, lead.state.hits], `${late} ms`).toEqual([true, 7]);
      expect(f.lies, `${late} ms`).toEqual([]);
    }
  });

  it('a player just chosen keeps the thing only once its state gets there; left alone before that, it goes on from what it was last shown', () => {
    const sim = new SimNet({ seed: 1 });
    const links = new Map(['a', 'b'].map((id) => [id, sim.add(id)]));
    const last = new Map<string, { s: Boss; n: number; z: number; at: number; awake: boolean }>();
    const of = (id: string, both: () => boolean) => {
      const l = links.get(id)!;
      const c = new Committee<Boss, { damage: number }>({
        me: id, id: 'boss', spec, links: l, size: 2, tickMs: 100, leaseMs: 1000, now: () => sim.t,
        candidates: () => (both() ? ['a', 'b'] : [id]).map((p) => ({ id: p })), shown: () => last.get(id),
      });
      l.onMessage((from, m) => void c.receive(from, m));
      return c;
    };
    const a = of('a', () => sim.t > 5000), b = of('b', () => sim.t > 5000);
    const run = (ms: number, who: Committee<Boss, { damage: number }>[]) => {
      for (const end = sim.t + ms; sim.t < end; ) {
        sim.run(25);
        for (const c of who) c.tick();
      }
    };
    run(3000, [a]);
    a.act({ name: 'hit', data: { damage: 30 } });
    run(1000, [a]);
    expect([a.keeping, a.state.hits, a.members]).toEqual([true, 1, ['a']]);
    // It hears that it is one of its committee, with nothing of its state yet (no link with its leader).
    b.observe(a.currentTerm, ['a', 'b']);
    expect([b.members.includes('b'), b.keeping]).toEqual([true, false]);
    // Its leader goes: on from what it was shown, not from the thing as spawned.
    last.set('b', { s: structuredClone(a.state), n: a.at, z: a.origin, at: sim.t, awake: true });
    run(15_000, [b]);
    expect([b.isLeader, b.keeping, b.state.hits, b.state.hp]).toEqual([true, true, 1, 99_970]);
    expect(b.at).toBeGreaterThan(a.at);
  });

  it('a player that joins the committee, their link slow to open, keeps the thing once its leader\'s state is here, and starts no other meanwhile', () => {
    const sim = new SimNet({ seed: 2 });
    const links = new Map(['a', 'b'].map((id) => [id, sim.add(id)]));
    const cs = ['a', 'b'].map((id) => {
      const l = links.get(id)!;
      const c = new Committee<Boss, { damage: number }>({
        me: id, id: 'boss', spec, links: l, size: 2, tickMs: 100, leaseMs: 1000, now: () => sim.t, candidates: () => [id, ...l.peers].map((p) => ({ id: p })),
      });
      l.onMessage((from, m) => void c.receive(from, m));
      return c;
    });
    const [a, b] = cs as [Committee<Boss, { damage: number }>, Committee<Boss, { damage: number }>];
    for (; sim.t < 3000; a.tick()) sim.run(25);
    a.act({ name: 'hit', data: { damage: 1 } });
    for (; sim.t < 4000; a.tick()) sim.run(25);
    expect(a.isLeader).toBe(true);
    // It hears of it through others, their link three seconds to open: it does not lead one of its own
    // meanwhile, nor say it keeps it.
    const from = sim.t;
    let linked = false, heardAt = -Infinity, kept = -1;
    while (sim.t < from + 8000) {
      if (!linked && sim.t >= from + 3000) {
        linked = true;
        links.get('a')!.hold('b');
      }
      sim.run(25);
      a.tick();
      if (!b.keeping && sim.t - heardAt >= 100) {
        heardAt = sim.t;
        b.observe(a.currentTerm, ['a', 'b']);
      }
      b.tick();
      expect(b.isLeader, `at ${sim.t - from}`).toBe(false);
      if (b.keeping) {
        if (kept < 0) kept = sim.t - from;
        expect(b.state.hits).toBe(1);
      }
    }
    expect(kept).toBeGreaterThan(3000);
    expect([b.keeping, b.state]).toEqual([true, a.state]);
  });

  /** Many that come at once and each sees only some of the others (a packed place): linked with `sees` of them, and with those of its committee. */
  function crowd(seed: number, n: number, sees: number) {
    const sim = new SimNet({ seed });
    const rng = new Rng(seed * 7 + 1);
    const ids = [...Array(n).keys()].map((i) => `p${String(i).padStart(2, '0')}`);
    const keys = keysOf(seed, ids);
    const verify = (p: string, v: unknown, sig: string) => !!keys.get(p) && verifyValue(keys.get(p)!.publicKey, v, sig);
    const links = new Map(ids.map((id) => [id, sim.add(id)]));
    const cs = new Map<string, Committee<Boss, { damage: number }>>();
    const near = new Map(ids.map((id) => [id, new Set<string>()]));
    for (const id of ids) while (near.get(id)!.size < sees) {
      const p = ids[rng.int(0, n - 1)]!;
      if (p === id) continue;
      near.get(id)!.add(p);
      near.get(p)!.add(id);
    }
    for (const [id, l] of links) {
      for (const p of near.get(id)!) l.hold(p);
      const c: Committee<Boss, { damage: number }> = new Committee<Boss, { damage: number }>({
        me: id, id: 'boss', spec, links: l, size: 3, tickMs: 100, leaseMs: 1500, waitMs: 4000, now: () => sim.t,
        sign: (v) => signValue(keys.get(id)!.secretKey, v), verify,
        candidates: () => [id, ...l.peers.filter((p) => near.get(id)!.has(p) || c.members.includes(p))].map((p) => ({ id: p })),
      });
      l.onMessage((from, m) => void c.receive(from, m));
      cs.set(id, c);
    }
    const run = (ms: number, each: () => void = () => {}) => {
      for (const until = sim.t + ms; sim.t < until; ) {
        sim.run(25);
        for (const [id, c] of cs) {
          c.tick();
          if (c.members.includes(id)) for (const m of c.members) if (m !== id) links.get(id)!.hold(m);
        }
        each();
      }
    };
    return { sim, cs, run, leading: () => [...cs.values()].filter((c) => c.isLeader) };
  }

  it('a crowd that comes at once, each seeing only some of the others: the best of them leads in a moment, those that ask are told who, and seldom two of them', () => {
    const all: string[] = [];
    let started = 0;
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const f = crowd(seed, 40, 6), led = new Set<string>();
      let first = -1, know = 0;
      f.run(2000, () => {
        for (const c of f.leading()) led.add(meOf(c));
        if (led.size && first < 0) first = f.sim.t;
        if (first > 0 && f.sim.t === first + 500) know = [...f.cs.values()].filter((c) => c.leader).length;
      });
      const what = `seed ${seed}: the first leads at ${first} ms, ${led.size} led, ${know} know who half a second later`;
      all.push(what);
      started += led.size;
      expect(first, what).toBeGreaterThan(0);
      expect(first, what).toBeLessThanOrEqual(1000);
      expect(know, what).toBeGreaterThanOrEqual(8);
    }
    // (Those that start apart all the same become one: other tests, and in `World` whoever knows of both tells them.)
    expect(started, all.join('\n')).toBeLessThanOrEqual(20);
  });

  /** One player's part alone: what it says goes to `said`, the others' messages are given to it by hand. */
  function lone(me: string, o: { sees: string[]; id?: string; waitMs?: number; proof?: () => readonly Mandate[] | undefined; keys?: ReturnType<typeof keysOf> }) {
    const id = o.id ?? 'boss';
    let t = 0;
    const said: { to: string; m: { k: string; m?: string[]; l?: string | null; md?: Mandate[]; [k: string]: unknown } }[] = [];
    const c = new Committee<Boss, { damage: number }>({
      me, id, spec, size: 3, tickMs: 100, leaseMs: 1000, now: () => t,
      ...(o.waitMs !== undefined ? { waitMs: o.waitMs } : {}),
      ...(o.proof ? { proof: o.proof } : {}),
      ...(o.keys ? { sign: (v: unknown) => signValue(o.keys!.get(me)!.secretKey, v), verify: (p: string, v: unknown, sig: string) => !!o.keys!.get(p) && verifyValue(o.keys!.get(p)!.publicKey, v, sig) } : {}),
      links: { send: (to, m) => (said.push({ to, m: JSON.parse(JSON.stringify(m)) }), true) },
      candidates: () => [me, ...o.sees].map((p) => ({ id: p })),
    });
    const hear = (from: string, m: Record<string, unknown>) => {
      said.length = 0;
      c.receive(from, { ...m, t: COMMITTEE_TAG, i: id });
      return said.filter((x) => x.to === from).map((x) => x.m);
    };
    const run = (ms: number) => {
      for (const until = t + ms; t < until; ) {
        t += 50;
        c.tick();
      }
    };
    return { c, said, hear, run };
  }

  it('before the first leader, a player gives its vote to the best of those it knows that run it, and tells one that is not whom it knows; one that does not lead at its turn holds nobody up', () => {
    // From the best to the worst for this thing.
    const ids = ['k0', 'k1', 'k2', 'k3', 'k4', 'k5'];
    const best = [...ids];
    {
      const { c } = lone('k0', { sees: ids.slice(1) });
      const order = (c as unknown as { choose(all: boolean): string[] }).choose(true);
      best.splice(0, best.length, ...order);
    }
    const [a, b, d, me] = best as [string, string, string, string];
    const v = lone(me, { sees: [a, b, d], waitMs: 4000 });
    v.run(100);
    // It knows of `a` and has not heard from it: it may be gone. `b` asks first: it is given the vote.
    expect(v.hear(b, { k: 'v', term: 1, n: 0 }).map((m) => m.k)).toEqual(['y']);
    // Another, which has heard from `a`, says no to `b`, and who is better.
    const w = lone(me, { sees: [b, d], waitMs: 4000 });
    w.run(100);
    w.hear(d, { k: 'i', m: [a, d] });
    expect(w.hear(a, { k: 'w' })).toEqual([{ k: 'i', m: [a, d, me].sort((x, y) => best.indexOf(x) - best.indexOf(y)).slice(0, 3), t: COMMITTEE_TAG, i: 'boss' }]);
    const no = w.hear(b, { k: 'v', term: 1, n: 0 });
    expect(no.map((m) => m.k)).toEqual(['i']);
    expect(no[0]!.m![0]).toBe(a);
    // `a` never leads: at the turn of `b`, it is given the vote.
    w.run(1500);
    expect(w.hear(b, { k: 'v', term: 1, n: 0 }).map((m) => m.k)).toEqual(['y']);
  });

  it('one told by the others that a better one is there stands no more in that term, and gives the better one its vote in it', () => {
    const ids = ['k0', 'k1', 'k2', 'k3', 'k4', 'k5'];
    const order = (lone('k0', { sees: ids.slice(1) }).c as unknown as { choose(all: boolean): string[] }).choose(true);
    const [a, me, x, y] = order as [string, string, string, string];
    const v = lone(me, { sees: [x, y] });
    v.run(50);
    expect(v.said.filter((s) => s.m.k === 'v').map((s) => s.to).sort()).toEqual([x, y].sort());
    v.hear(x, { k: 'i', term: 1, m: [a, x] });
    v.hear(y, { k: 'i', term: 1, m: [a, y] });
    // (Its vote for itself in that term is free again, not one that sends the other a term up.)
    expect(v.hear(a, { k: 'v', term: 1, n: 0 }).map((m) => [m.k, m.no])).toEqual([['y', undefined]]);
    // Refused by all, and told of nobody better: it asks again in a moment, not at every tick.
    const w = lone(me, { sees: [x, y] });
    w.run(50);
    w.hear(x, { k: 'i', term: 1, m: [] });
    w.hear(y, { k: 'i', term: 1, m: [] });
    w.said.length = 0;
    w.run(200);
    expect(w.said.filter((s) => s.m.k === 'v')).toEqual([]);
    w.run(200);
    expect(w.said.filter((s) => s.m.k === 'v').length).toBe(2);
  });

  it('a better one comes while a player waits for the votes it asked for: those it asked still choose it', () => {
    const ids = ['k0', 'k1', 'k2', 'k3', 'k4', 'k5'];
    const [a, b, me, x, y] = (lone('k0', { sees: ids.slice(1) }).c as unknown as { choose(all: boolean): string[] }).choose(true) as [string, string, string, string, string];
    const sees = [x, y], v = lone(me, { sees });
    v.run(50);
    sees.push(a, b);
    v.run(50);
    v.c.receive(y, { t: COMMITTEE_TAG, i: 'boss', k: 'y', term: 1 });
    expect(v.c.isLeader).toBe(true);
  });

  it('ticks shown by a member that do not prove right leave this one where it was', () => {
    const [me, x, y] = (lone('k0', { sees: ['k1', 'k2'] }).c as unknown as { choose(all: boolean): string[] }).choose(true) as [string, string, string];
    const v = lone(me, { sees: [x, y] });
    v.run(50);
    v.c.receive(y, { t: COMMITTEE_TAG, i: 'boss', k: 'y', term: 1, z: [{ n: 1e9, w: 1, a: [], p: [], h: 1 }] });
    expect(v.c.at).toBe(0);
  });

  it('one that stood to start a thing and is shown who keeps it already leads nothing, though the votes it asked for come after', () => {
    const [me, x, y, l] = (lone('k0', { sees: ['k1', 'k2', 'k3'] }).c as unknown as { choose(all: boolean): string[] }).choose(true) as [string, string, string, string];
    const v = lone(me, { sees: [x, y] });
    v.run(50);
    expect(v.said.filter((s) => s.m.k === 'v').length).toBe(2);
    v.c.observe(1, [l, x, y]);
    for (const p of [x, y]) v.c.receive(p, { t: COMMITTEE_TAG, i: 'boss', k: 'y', term: 1 });
    expect([v.c.isLeader, v.c.leader]).toEqual([false, l]);
  });

  it('who asked before anybody led is told as soon as this one knows who does, with the mandate that shows it', () => {
    const ids = ['k0', 'k1', 'k2', 'far'], keys = keysOf(5, ids);
    const [me, x, y] = (lone('k0', { sees: ['k1', 'k2'] }).c as unknown as { choose(all: boolean): string[] }).choose(true) as [string, string, string];
    const v = lone(me, { sees: [x, y], keys });
    v.run(50);
    const term = v.said.find((s) => s.m.k === 'v')!.m.term as number;
    expect(v.hear('far', { k: 'w' }).map((m) => m.k)).toEqual(['i']);
    v.c.receive(x, { t: COMMITTEE_TAG, i: 'boss', k: 'y', term, s: signValue(keys.get(x)!.secretKey, { t: 'm2p.cm.y', i: 'boss', term, l: me }) });
    expect(v.c.isLeader).toBe(true);
    v.said.length = 0;
    v.run(50);
    const told = v.said.filter((s) => s.to === 'far').map((s) => s.m);
    expect(told.map((m) => [m.k, m.l])).toEqual([['x', me]]);
    expect(checkMandate(undefined, told[0]!.md![0] as Mandate, (p, value, sig) => verifyValue(keys.get(p)!.publicKey, value, sig))).toBe(true);
    // Once.
    v.said.length = 0;
    v.run(100);
    expect(v.said.filter((s) => s.to === 'far')).toEqual([]);
  });

  it('a player chosen for a committee most of which it does not know (a crowd) keeps it at once if it is the one it follows already; else it takes nobody it cannot check for a leader', () => {
    const f = fight(3, 4, 0, 3, { signed: true });
    f.run(3000);
    const keys = new Map([...f.keys, ...keysOf(9, ['new'])]);
    const joins = (proof?: readonly Mandate[]) => {
      const leader = f.leaders()[0]!, id = meOf(leader);
      const state = JSON.parse(JSON.stringify((leader as unknown as { snapshot(term: number): Record<string, unknown> }).snapshot(leader.currentTerm))) as Record<string, unknown>;
      const v = lone('new', { id: 'boss-1', sees: [], keys, ...(proof ? { proof: () => proof } : {}) });
      v.hear(id, { ...state, i: 'boss-1', m: [id, leader.members[1], 'new'] });
      return [v.c.leader === id, v.c.keeping];
    };
    const first = f.leaders()[0]!, known = first.mandates;
    expect(joins()).toEqual([false, false]);
    expect(joins(known)).toEqual([true, true]);
    // The next leader too, whose mandate goes on from the one it follows.
    f.sim.crash(meOf(first));
    f.run(4000);
    expect(f.leaders()[0]!.currentTerm).toBeGreaterThan(first.currentTerm);
    expect(joins(known)).toEqual([true, true]);
    expect(joins()).toEqual([false, false]);
  });

  /** Keepers on a simulated network, some of them cheats (a step of their own); those that `goes` calls away leave, or are only thought to be there. */
  function mixed(seed: number, ids: string[], o: { cheats?: string[] } = {}) {
    const sim = new SimNet({ seed, detectMs: 60_000 });
    const links = new Map(ids.map((id) => [id, sim.add(id)]));
    for (const a of ids) for (const b of ids) if (a < b) links.get(a)!.hold(b);
    const faults: string[] = [], away = new Set<string>();
    const cs = new Map(ids.map((id) => {
      const l = links.get(id)!, bad = o.cheats?.includes(id);
      const c: Committee<Boss, { damage: number }> = new Committee<Boss, { damage: number }>({
        me: id, id: 'boss', links: l, size: 3, tickMs: 100, leaseMs: 1500, now: () => sim.t,
        spec: bad ? { ...spec, step: (b, acts, near, ctx) => ({ ...spec.step(b, acts, near, ctx), hp: b.hp - 1000 }) } : spec,
        candidates: () => [id, ...l.peers].map((p) => ({ id: p })),
        onFault: (of) => void faults.push(`${id} on ${of}`),
      });
      l.onMessage((from, m) => void (away.has(id) || c.receive(from, m)));
      return [id, c] as const;
    }));
    const run = (ms: number, each: () => void = () => {}) => sim.run(ms, (t) => {
      if (t % 50 === 0) for (const [id, c] of cs) if (!away.has(id)) c.tick();
      each();
    });
    const goes = (id: string) => {
      if (cs.get(id)!.members.includes(id)) cs.get(id)!.leave();
      away.add(id);
    };
    return { sim, cs, run, goes, faults, leading: () => [...cs].filter(([id, c]) => !away.has(id) && c.isLeader).map(([id]) => id) };
  }

  it('its members go at once and those it takes instead were going too: the leader goes on, confirms and counts, and does not wait for players that never had the thing', () => {
    for (const seed of [1, 2, 3, 4]) {
      const f = mixed(seed, ['k0', 'k1', 'k2', 'k3', 'k4']);
      f.run(3000);
      const lead = f.leading()[0]!, c = f.cs.get(lead)!;
      for (const id of f.cs.keys()) if (id !== lead) f.goes(id);
      let hits = 0, lost = 0;
      for (let i = 0; i < 40; i++) {
        c.act({ name: 'hit', data: { damage: 1 } });
        hits++;
        f.run(100, () => void (c.isLeader || lost++));
      }
      f.run(300);
      const what = `seed ${seed}: led by nobody for ${lost} ms`;
      expect(lost, what).toBe(0);
      expect(c.state.hits, what).toBe(hits);
      expect(c.at - c.confirmed, what).toBeLessThanOrEqual(2);
    }
  });

  it('a cheat left alone with the leader for a moment does not take the lead: it waits for the next member, who says that the leader is right', () => {
    let tried = 0;
    for (const cheat of ['k0', 'k1', 'k2', 'k3', 'k4']) {
      const f = mixed(7, ['k0', 'k1', 'k2', 'k3', 'k4'], { cheats: [cheat] });
      f.run(3000);
      const lead = f.leading()[0]!, list = f.cs.get(lead)!.members;
      if (lead === cheat || !list.includes(cheat)) continue;
      tried++;
      f.goes(list.find((m) => m !== lead && m !== cheat)!);
      for (let i = 0; i < 50; i++) {
        f.run(100);
        expect(f.leading(), `${cheat} cheats, at ${i * 100} ms`).toEqual([lead]);
      }
      expect(f.cs.get(lead)!.state.hp).toBe(100_000);
      expect(f.faults).toEqual([]);
    }
    expect(tried).toBeGreaterThan(0);
  });

  it('two keepers and nobody else: one that lies as leader is replaced by the other all the same, a few seconds later', () => {
    let tried = 0;
    for (const cheat of ['k0', 'k1']) {
      const f = mixed(3, ['k0', 'k1'], { cheats: [cheat] });
      f.run(3000);
      if (f.leading()[0] !== cheat) continue;
      tried++;
      f.run(8000);
      expect(f.faults[0], cheat).toBe(`${cheat === 'k0' ? 'k1' : 'k0'} on ${cheat}`);
    }
    expect(tried).toBeGreaterThan(0);
  });
});
