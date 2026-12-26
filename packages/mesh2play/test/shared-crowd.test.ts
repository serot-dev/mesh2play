// Mesh2Play — developed by Serot.Dev — MIT License
import { Rng } from '@mesh2play/core';
import { SimNet } from '@mesh2play/weave';
import { publicKeyOf, signValue, verifyValue } from '@mesh2play/proof';
import { COMMITTEE_TAG, type CommitteeSpec } from '@mesh2play/verified';
import { describe, expect, it } from 'vitest';
import { SharedCrowd } from '../src/shared-crowd';

type Boss = { hp: number; dmg: number; picks: Record<string, string>; age: number };
type Pick = { c: number };
const spec: CommitteeSpec<Boss, Pick> = {
  spawn: () => ({ hp: 1_000_000, dmg: 0, picks: {}, age: 0 }),
  step: (b, acts, _near, ctx) => {
    let d = 0;
    for (const n of ctx.added.values()) d += n;
    // A chest goes to the first that picks it (the others are refused).
    const picks = { ...b.picks };
    for (const a of acts) if (a.name === 'pick' && !picks[a.data.c]) picks[a.data.c] = a.by;
    else if (a.name === 'pick') ctx.refuse(a);
    // It moves every tick, as a boss does (one that changed nothing would be sent only now and then).
    return { hp: b.hp - d, dmg: b.dmg + d, picks, age: b.age + 1 };
  },
};

/**
 * Five keepers near a world boss (all linked) and a crowd that follows it through its trees, each
 * linked with a few others and one keeper, on a simulated network; everything signed and checked.
 */
function world(seed: number, crowd = 120, o: { keepers?: number; partial?: boolean; sees?: (a: string, b: string) => boolean; away?: ReadonlySet<string> } = {}) {
  const sim = new SimNet({ seed, detectMs: 3000 });
  const rng = new Rng(seed * 7 + 1);
  const keepers = [...Array(o.keepers ?? 5).keys()].map((i) => `k${i}`);
  // Partial views: each keeper comes to see each other one at a moment of its own, in the first 3 s
  // (as players arriving in an open world do).
  const seesAt = new Map<string, number>();
  for (const a of keepers) for (const b of keepers) seesAt.set(`${a}>${b}`, o.partial && a !== b ? rng.int(0, 3000) : 0);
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
  const all = new Map<string, SharedCrowd<Boss, Pick>>();
  for (const id of ids) {
    const l = links.get(id)!;
    const x = new SharedCrowd<Boss, Pick>({
      me: id, id: 'boss', spec, size: 3, tickMs: 100, leaseMs: 1000, now: () => sim.t,
      links: l,
      // The keepers are the ones near it: each may keep it, and knows the others that may.
      candidates: () => [...(id.startsWith('k') ? [id] : []), ...l.peers.filter((p) => p.startsWith('k') && (!id.startsWith('k') || sim.t >= seesAt.get(`${id}>${p}`)!) && (!o.sees || o.sees(id, p)))].filter((p) => !o.away?.has(p)).map((p) => ({ id: p })),
      // (One that died and came back elsewhere may keep it no more.)
      ...(o.away ? { may: (p: string) => p.startsWith('k') && !o.away!.has(p) } : {}),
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
      for (const f of w.fans) expect(w.all.get(f)!.roots.current?.root, f).toBe(old);
      if (fault === 'crash') w.sim.crash(old);
      else if (fault === 'vanish') w.sim.vanish(old);
      else w.sim.slow(old, 800);
      const at = w.sim.t;
      let followed = -1;
      for (let i = 0; i < 100 && followed < 0; i++) {
        w.run(100, 500);
        const now = w.leaders().filter((k) => k !== old);
        if (now.length === 1 && w.fans.every((f) => w.all.get(f)!.roots.current?.root === now[0] && (w.all.get(f)!.seen?.term ?? 0) > oldTerm)) followed = w.sim.t;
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

  for (const [seed, fault] of ([[21, 'crash'], [22, 'vanish'], [23, 'crash'], [24, 'vanish']] as const).slice(0, ALL ? 4 : 2)) {
    it(`its leader ${fault === 'crash' ? 'crashes' : 'vanishes'} (seed ${seed}): the crowd never stops seeing the boss (its substitute's tree goes on, predicted, then led), and every hit counts once`, () => {
      const w = world(seed);
      w.run(6000, 500);
      const old = w.leaders()[0]!;
      const sub = w.all.get(old)!.committee.substitute!;
      // One tree rooted at the leader, the other at its substitute, for everyone.
      for (const f of w.fans) expect(new Set([w.all.get(f)!.trees.rootOf(0), w.all.get(f)!.trees.rootOf(1)]), f).toEqual(new Set([old, sub]));
      const last = new Map<string, number>(), worst = new Map<string, number>();
      let predicted = 0;
      for (const f of w.fans) w.all.get(f)!.onDown((d) => {
        const now = w.sim.t;
        worst.set(f, Math.max(worst.get(f) ?? 0, now - (last.get(f) ?? now)));
        last.set(f, now);
        if (d.b !== undefined) predicted++;
      });
      if (fault === 'crash') w.sim.crash(old);
      else w.sim.vanish(old);
      const at = w.sim.t;
      for (const f of w.fans) last.set(f, at);
      w.run(5000, 500);
      // The substitute leads, and kept its tree.
      expect(w.leaders(), `seed ${seed}`).toEqual([sub]);
      const gaps = [...worst.values()].sort((a, b) => a - b);
      if (process.env.CROWD_SHOW) console.log(`${fault} (seed ${seed}): longest wait for the boss after the crash, median ${gaps[gaps.length >> 1]} ms, worst ${gaps[gaps.length - 1]} ms; ${predicted} predicted states shown`);
      expect(predicted, `seed ${seed}`).toBeGreaterThan(0);
      for (const f of w.fans) expect(worst.get(f) ?? Infinity, `seed ${seed} ${f}`).toBeLessThanOrEqual(550);
      w.run(4000, 500);
      w.run(8000);
      const keep = w.all.get(sub)!.committee;
      let total = 0;
      for (const f of w.fans) {
        expect(keep.countedOf(f), `seed ${seed} ${f}`).toBe(w.sent.get(f));
        total += w.sent.get(f)!;
      }
      expect(keep.state.dmg, `seed ${seed}`).toBe(total);
      for (const f of w.fans) expect((w.all.get(f)!.seen!.s as Boss).dmg, `seed ${seed} ${f}`).toBe(total);
    }, 120_000);
  }

  it('its leader dies in the fight and comes back elsewhere: the lead goes to its substitute, the crowd never stops seeing the boss, every hit counts once', () => {
    for (const seed of [31, 32]) {
      const away = new Set<string>();
      const w = world(seed, 120, { away });
      w.run(6000, 500);
      const old = w.leaders()[0]!;
      const sub = w.all.get(old)!.committee.substitute!;
      const last = new Map<string, number>(), worst = new Map<string, number>();
      for (const f of w.fans) w.all.get(f)!.onDown(() => {
        worst.set(f, Math.max(worst.get(f) ?? 0, w.sim.t - (last.get(f) ?? w.sim.t)));
        last.set(f, w.sim.t);
      });
      away.add(old);
      for (const f of w.fans) last.set(f, w.sim.t);
      w.run(3000, 500);
      expect(w.leaders(), `seed ${seed}`).toEqual([sub]);
      expect(w.all.get(sub)!.committee.members, `seed ${seed}`).not.toContain(old);
      if (process.env.CROWD_SHOW) console.log(`the leader died (seed ${seed}): the longest any player waited for the boss, ${Math.max(...worst.values())} ms`);
      for (const f of w.fans) expect(worst.get(f) ?? Infinity, `seed ${seed} ${f}`).toBeLessThanOrEqual(450);
      w.run(4000, 500);
      w.run(8000);
      const keep = w.all.get(sub)!.committee;
      let total = 0;
      for (const f of w.fans) {
        expect(keep.countedOf(f), `seed ${seed} ${f}`).toBe(w.sent.get(f));
        total += w.sent.get(f)!;
      }
      expect(keep.state.dmg, `seed ${seed}`).toBe(total);
    }
  }, 120_000);

  it('two committees that started apart (each group of keepers sees only its own), their crowds mixed: they meet through the crowd and become one, and every hit counts once', () => {
    for (const seed of ALL ? [11, 12, 13] : [11]) {
      const group = (k: string) => (Number(k.slice(1)) < 3 ? 0 : 1);
      const w = world(seed, 80, { keepers: 6, sees: (a, b) => !a.startsWith('k') || group(a) === group(b) });
      let two = -1;
      for (let i = 0; i < 30; i++) {
        w.run(100, 500);
        if (two < 0 && w.leaders().length === 2) two = w.sim.t;
      }
      // There were two committees, each with its own trees.
      expect(two, `seed ${seed}`).toBeGreaterThan(0);
      let one = -1;
      for (let i = 0; i < 200 && one < 0; i++) {
        w.run(100, 500);
        const ls = w.leaders();
        if (ls.length === 1 && w.fans.every((f) => w.all.get(f)!.roots.current?.root === ls[0])) one = w.sim.t;
      }
      expect(one, `seed ${seed}: one committee, followed by everyone`).toBeGreaterThan(0);
      if (process.env.CROWD_SHOW) console.log(`seed ${seed}: one committee, followed by everyone, ${one - two} ms after there were two`);
      w.run(4000, 500);
      w.run(8000);
      const keep = w.all.get(w.leaders()[0]!)!.committee;
      let total = 0;
      for (const f of w.fans) {
        expect(keep.countedOf(f), `seed ${seed} ${f}`).toBe(w.sent.get(f));
        total += w.sent.get(f)!;
      }
      expect(keep.state.dmg).toBe(total);
      for (const f of w.fans) expect((w.all.get(f)!.seen!.s as Boss).dmg, f).toBe(total);
    }
  }, 120_000);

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
      for (const f of w.fans) expect(w.all.get(f)!.roots.current?.root, `seed ${seed} ${f}`).toBe(leaders[0]);
      let total = 0;
      for (const f of w.fans) {
        expect(keep.countedOf(f), `seed ${seed} ${f}`).toBe(w.sent.get(f));
        total += w.sent.get(f)!;
      }
      for (const f of w.fans) expect((w.all.get(f)!.seen!.s as Boss).dmg, `seed ${seed} ${f}`).toBe(total);
    }
  }, 180_000);

  it('what the crowd does to it (chests picked) reaches the leader up the trees from players not linked with the committee, once, also across a change of leader; each hears down the trees how its attempt went', async () => {
    const w = world(11, 120);
    w.run(6000, 500);
    const old = w.leaders()[0]!;
    // The crowd's actions never reach the committee directly (as for players linked with no member): only up the trees.
    for (const f of w.fans) w.sim.tamper(f, (_to, m) => ((m as { t?: string; k?: string }).t === COMMITTEE_TAG && (m as { k?: string }).k === 'a' ? undefined : m));
    // Each of the first 60 picks its own chest; then the leader crashes, and the other 60 try for the same chests.
    const got = new Map<string, string>();
    const pick = (f: string, c: number) => void w.all.get(f)!.attempt('pick', { c }).outcome.then((o) => got.set(f, o));
    w.fans.slice(0, 60).forEach((f, i) => pick(f, i));
    w.run(1500);
    w.sim.crash(old);
    w.run(4000);
    w.fans.slice(60).forEach((f, i) => pick(f, i));
    w.run(4000);
    await Promise.resolve();
    const leader = w.leaders().find((k) => k !== old)!;
    const picks = w.all.get(leader)!.committee.state.picks;
    for (let i = 0; i < 60; i++) expect(picks[i], `chest ${i}`).toBe(w.fans[i]);
    // Every screen shows the same.
    for (const f of w.fans) expect((w.all.get(f)!.seen!.s as Boss).picks, f).toEqual(picks);
    // The first ones got their chests; the others were refused (another had it).
    for (const [i, f] of w.fans.entries()) expect(got.get(f), f).toBe(i < 60 ? 'confirmed' : 'conflict');
  }, 120_000);

  it('keepers that come to see each other one by one (an open world filling up): one committee in the end, one root for the whole crowd, every hit once', () => {
    for (const seed of ALL ? [21, 22, 23, 24, 25, 26] : [21, 24]) {
      const w = world(seed, 80, { keepers: 8, partial: true });
      w.run(12_000, 500);
      // From then on: one leader, and everyone follows it.
      let two = 0;
      for (let i = 0; i < 40; i++) {
        w.run(100, 500);
        if (w.leaders().length !== 1) two++;
      }
      expect(two, `seed ${seed}: moments with other than one leader`).toBe(0);
      const leader = w.leaders()[0]!;
      for (const id of [...w.keepers, ...w.fans]) expect(w.all.get(id)!.roots.current?.root, `seed ${seed} ${id}`).toBe(leader);
      w.run(8000);
      const keep = w.all.get(leader)!.committee;
      let total = 0;
      for (const f of w.fans) {
        expect(keep.countedOf(f), `seed ${seed} ${f}`).toBe(w.sent.get(f));
        total += w.sent.get(f)!;
      }
      for (const f of w.fans) expect((w.all.get(f)!.seen!.s as Boss).dmg, `seed ${seed} ${f}`).toBe(total);
    }
  }, 180_000);
});
