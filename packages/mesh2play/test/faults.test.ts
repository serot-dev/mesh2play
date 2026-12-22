// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * A committee under every fault, over many seeds: its leader, its substitute, both at once, a
 * member; each crashing, going silent (its links stay open), slow, cut from some, or gone elsewhere
 * (killed, and back where it may keep it no more). Whatever the fault: never two leaders of one
 * term, every member keeps showing the thing (predicted while the leader is late), one leader again
 * after it, and every hit counted once. `M2P_FAULT_SEEDS=1000` runs a thousand seeds of each.
 */
import { SimNet } from '@mesh2play/mesh';
import { Committee, type CommitteeSpec } from '@mesh2play/verified';
import { describe, expect, it } from 'vitest';

type Boss = { hp: number; hits: number };
const spec: CommitteeSpec<Boss, { damage: number }> = {
  spawn: () => ({ hp: 1_000_000, hits: 0 }),
  step: (b, acts) => {
    let hp = b.hp, hits = b.hits;
    for (const a of acts) if (a.name === 'hit') {
      hp -= a.data.damage;
      hits++;
    }
    return { hp, hits };
  },
};

const SEEDS = Number(process.env.M2P_FAULT_SEEDS ?? 3);
const FROM = Number(process.env.M2P_FAULT_FROM ?? 1);
const meOf = (c: Committee<Boss, { damage: number }>) => (c as unknown as { o: { me: string } }).o.me;

type Fault =
  | 'leader crashes'
  | 'leader goes silent'
  | 'leader is slow'
  | 'substitute crashes'
  | 'leader and substitute crash'
  | 'a member crashes'
  | 'leader cut from its substitute'
  | 'leader cut from most'
  | 'leader goes elsewhere'
  | 'substitute goes elsewhere'
  | 'a member goes elsewhere';

/** The longest a member may show the same thing after each fault (a prediction comes within three ticks, a new leader within a second). */
const WAIT: Record<Fault, number> = {
  'leader crashes': 450,
  'leader goes silent': 450,
  'leader is slow': 450,
  'substitute crashes': 300,
  'leader and substitute crash': 450,
  'a member crashes': 300,
  'leader cut from its substitute': 450,
  'leader cut from most': 450,
  // Killed and back somewhere else (the game's `keep` says no): out of the committee at once.
  'leader goes elsewhere': 300,
  'substitute goes elsewhere': 300,
  'a member goes elsewhere': 300,
};

function run(seed: number, fault: Fault) {
  const size = fault === 'leader and substitute crash' ? 5 : 3;
  // Each seed its own network: latency, jitter and loss, and the moment the fault comes.
  const r = (k: number) => ((Math.imul(seed * 2654435761 + k * 40503, 2246822519) >>> 0) % 1000) / 1000;
  const sim = new SimNet({ seed, latency: { base: 10 + 70 * r(1), jitter: 5 + 55 * r(2) }, loss: 0.08 * r(3), detectMs: fault === 'leader goes silent' ? 60_000 : 3000 });
  const ids = [...Array(size + 2).keys()].map((i) => `k${i}`).concat(['f0', 'f1', 'f2']);
  const links = new Map(ids.map((id) => [id, sim.add(id)]));
  for (const a of ids) for (const b of ids) if (a < b) links.get(a)!.hold(b);
  const all = new Map<string, Committee<Boss, { damage: number }>>();
  // Those the game says may keep it no more (they died, and came back elsewhere).
  const away = new Set<string>();
  for (const id of ids) {
    const l = links.get(id)!;
    const c = new Committee<Boss, { damage: number }>({
      me: id, id: 'boss', spec, links: l, size, tickMs: 100, leaseMs: 1000, now: () => sim.t,
      candidates: () => [id, ...l.peers].filter((p) => p.startsWith('k') && sim.isUp(p) && !away.has(p)).map((p) => ({ id: p })),
      may: (p) => !away.has(p),
    });
    l.onMessage((from, m) => c.receive(from, m));
    all.set(id, c);
  }
  let sent = 0;
  const watched = new Map<string, { at: number; n: number }[]>();
  const leftAt = new Map<string, number>();
  const termOf = new Map<number, string>();
  let twice = '';
  const up = () => [...all.entries()].filter(([id]) => sim.isUp(id));
  const step = (ms: number, hits: boolean) =>
    sim.run(ms, (t) => {
      if (t % 50 === 0) {
        for (const [, c] of up()) c.tick();
        // One the committee let go (silent too long, say) is shown the thing as anyone outside it: not watched from then on.
        const lead = up().map(([, c]) => c).find((c) => c.isLeader);
        if (lead) for (const m of watched.keys()) if (!lead.members.includes(m) && !leftAt.has(m)) leftAt.set(m, sim.t);
        // Never two leaders of one term.
        for (const [id, c] of up()) if (c.isLeader) {
          const was = termOf.get(c.currentTerm);
          if (was && was !== id) twice = `term ${c.currentTerm}: ${was} and ${id}`;
          termOf.set(c.currentTerm, id);
        }
      }
      if (hits && t % 200 === 0) for (const f of ['f0', 'f1', 'f2']) {
        all.get(f)!.act({ name: 'hit', data: { damage: 1 } });
        sent++;
      }
    });
  step(400, false);
  step(3600 + Math.round(r(4) * 20) * 10, true);
  const leader = up().map(([, c]) => c).find((c) => c.isLeader)!;
  const l = meOf(leader), s = leader.substitute!;
  const others = leader.members.filter((m) => m !== l && m !== s);
  // What each member left shows, and when it changed.
  const watch = (keep: (m: string) => boolean) => {
    for (const m of leader.members) if (keep(m)) {
      const list = [{ at: sim.t, n: all.get(m)!.viewAt }];
      watched.set(m, list);
      all.get(m)!.onView((_, n) => list.push({ at: sim.t, n }));
    }
  };
  switch (fault) {
    case 'leader crashes':
      watch((m) => m !== l);
      sim.crash(l);
      break;
    case 'leader goes silent':
      watch((m) => m !== l);
      sim.vanish(l);
      break;
    case 'leader is slow':
      watch((m) => m !== l);
      sim.slow(l, 300);
      break;
    case 'substitute crashes':
      watch((m) => m !== s);
      sim.crash(s);
      break;
    case 'leader and substitute crash':
      watch((m) => m !== l && m !== s);
      sim.crash(l);
      sim.crash(s);
      break;
    case 'a member crashes':
      watch((m) => m !== others[0]);
      sim.crash(others[0]!);
      break;
    case 'leader cut from its substitute':
      watch(() => true);
      sim.split([l], [s]);
      break;
    case 'leader cut from most':
      watch((m) => m !== l);
      sim.split([l, 'f0'], ids.filter((x) => x !== l && x !== 'f0'));
      break;
    case 'leader goes elsewhere':
      watch((m) => m !== l);
      away.add(l);
      break;
    case 'substitute goes elsewhere':
      watch((m) => m !== s);
      away.add(s);
      break;
    case 'a member goes elsewhere':
      watch((m) => m !== others[0]);
      away.add(others[0]!);
      break;
  }
  const at = sim.t;
  // One that went elsewhere: out of the committee (and no longer its leader) soon, as everyone sees it.
  let outAfter = 0;
  if (away.size) {
    for (let i = 0; i < 28 && !outAfter; i++) {
      step(50, true);
      const lead = up().map(([, c]) => c).find((c) => c.isLeader);
      if (lead && [...away].every((x) => !lead.members.includes(x))) outAfter = sim.t - at;
    }
    step(1500 - (sim.t - at), true);
  } else step(1500, true);
  if (fault === 'leader is slow') sim.slow(l, 0);
  if (fault.startsWith('leader cut')) {
    sim.heal();
    for (const a of ids) for (const b of ids) if (a < b && sim.isUp(a) && sim.isUp(b)) links.get(a)!.hold(b);
  }
  step(2500, true);
  // The longest any member watched showed the same thing in the 3 s after the fault.
  let wait = 0;
  for (const [m, list] of watched) {
    const until = Math.min(at + 3000, leftAt.get(m) ?? Infinity);
    const seen = list.filter((x) => x.at <= until);
    for (let i = 1; i < seen.length; i++) if (seen[i]!.at > at) wait = Math.max(wait, seen[i]!.at - Math.max(at, seen[i - 1]!.at));
    wait = Math.max(wait, Math.min(until, sim.t) - Math.max(at, seen[seen.length - 1]!.at));
  }
  step(6000, false);
  const leaders = up().map(([, c]) => c).filter((c) => c.isLeader);
  return { twice, leaders: leaders.length, hits: leaders[0]?.state.hits, sent, wait, predicting: up().filter(([, c]) => c.predicted).length, outAfter: away.size ? outAfter || Infinity : 0, awayLeads: leaders.some((c) => away.has(meOf(c))) };
}

describe('a committee under every fault', () => {
  for (const fault of Object.keys(WAIT) as Fault[]) {
    it(`${fault}: never two leaders of one term, nobody stops seeing it, one leader again, every hit once (${SEEDS} seeds)`, () => {
      let worst = 0, out = 0;
      for (let seed = FROM; seed < FROM + SEEDS; seed++) {
        const r = run(seed, fault);
        expect(r.twice, `seed ${seed}`).toBe('');
        expect(r.leaders, `seed ${seed}`).toBe(1);
        expect(r.hits, `seed ${seed}`).toBe(r.sent);
        expect(r.predicting, `seed ${seed}`).toBe(0);
        expect(r.wait, `seed ${seed}`).toBeLessThanOrEqual(WAIT[fault]);
        expect(r.outAfter, `seed ${seed}`).toBeLessThanOrEqual(1000);
        out = Math.max(out, r.outAfter);
        expect(r.awayLeads, `seed ${seed}`).toBe(false);
        worst = Math.max(worst, r.wait);
      }
      if (process.env.M2P_FAULT_SHOW) console.log(`${fault}: the longest a member showed the same thing, ${worst} ms${out ? `; out of the committee within ${out} ms` : ''} (${SEEDS} seeds)`);
    }, 600_000);
  }
});
