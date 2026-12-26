// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * A raid boss fought to the end in a "real" environment, built only with
 * Mesh2Play packages:
 *
 * - Players on very different connections (fibre, cable, Wi-Fi, 4G with
 *   loss and an outage, another continent), on a simulated network with
 *   latency, jitter, loss, duplicates and reordering (virtual time).
 * - The fight is kept by a committee of two players (`Committee`): the
 *   leader is the player with the lowest latency to the others (measured by
 *   the others, `rankHosts`), the other runs every tick too and confirms it.
 *   Players send intentions (`act`), never results; the leader sends each
 *   player only what changed (`Replicator` in acks mode + `DeltaCodec`, on
 *   the unreliable channel).
 * - When the leader crashes, the other takes over within a lease, from the
 *   last tick they both have; players call `ReplicaStore.reset()`.
 * - A player loses connection for a few seconds and comes back.
 * - Three operator judges audit the committee from outside: every tick goes to
 *   them, they run it and check its hash, compute the loot (`distributeLoot`:
 *   personal gold, one shared rare item weighted by contribution) and sign one
 *   receipt batch for the hub.
 *
 * `runRaid()` returns a report (latency per player, bandwidth, loot, hub
 * balances); `examples/raid/run.ts` prints it and `packages/mesh/test/raid.test.ts`
 * checks it.
 */
import { Rng, canonicalJson, hashState, seedFrom } from '@mesh2play/core';
import { DropTableSchema, distributeLoot, lootGrants, type LootResult } from '@mesh2play/rules';
import { DeltaCodec, ReplicaStore, Replicator, type EntityState } from '@mesh2play/sync';
import { generateKeyPair, rankHosts, signBatch, type KeyPair, type Receipt } from '@mesh2play/trust';
import { COMMITTEE_TAG, Committee, type Action, type CommitteeSpec } from '@mesh2play/verified';
import { HubClient } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';

// ------------------------------------------------------------------ network

export interface Profile {
  name: string;
  /** One-way latency from this player to the internet backbone, ms. */
  edgeMs: number;
  jitterMs: number;
  lossBp: number;
  dupBp: number;
  role: 'tank' | 'healer' | 'dps';
  /** [from, to] ms of virtual time with no connectivity at all. */
  outage?: [number, number];
}

export const PROFILES: Profile[] = [
  { name: 'fibre', edgeMs: 4, jitterMs: 1, lossBp: 0, dupBp: 0, role: 'tank' },
  { name: 'cable', edgeMs: 10, jitterMs: 3, lossBp: 20, dupBp: 0, role: 'healer' },
  { name: 'wifi', edgeMs: 14, jitterMs: 12, lossBp: 150, dupBp: 50, role: 'dps' },
  { name: 'dsl', edgeMs: 22, jitterMs: 5, lossBp: 50, dupBp: 0, role: 'dps' },
  { name: 'mobile-4g', edgeMs: 35, jitterMs: 30, lossBp: 500, dupBp: 100, role: 'dps', outage: [70_000, 74_500] },
  { name: 'other-continent', edgeMs: 75, jitterMs: 8, lossBp: 100, dupBp: 0, role: 'healer' },
];

type Msg = Record<string, unknown> & { t: string };
interface Pending { at: number; seq: number; from: string; to: string; msg: Msg | Uint8Array }

class Net {
  now = 0;
  private q: Pending[] = [];
  private seq = 0;
  private lastReliable = new Map<string, number>();
  readonly handlers = new Map<string, (from: string, msg: Msg | Uint8Array) => void>();
  readonly dead = new Set<string>();
  bytes = new Map<string, number>();
  constructor(private readonly edge: (id: string) => Profile, private readonly rng: Rng) {}
  private down(id: string) {
    const o = this.edge(id).outage;
    return this.dead.has(id) || (!!o && this.now >= o[0] && this.now < o[1]);
  }
  oneWay(a: string, b: string) {
    return this.edge(a).edgeMs + this.edge(b).edgeMs;
  }
  send(from: string, to: string, msg: Msg | Uint8Array, reliable: boolean) {
    if (this.down(from)) return;
    if (msg instanceof Uint8Array && !this.down(to)) this.bytes.set(to, (this.bytes.get(to) ?? 0) + msg.length + 28); // + UDP/IP headers
    const ea = this.edge(from), eb = this.edge(to);
    const base = this.oneWay(from, to);
    const jitter = () => this.rng.int(0, ea.jitterMs + eb.jitterMs);
    const lost = () => this.rng.chance(ea.lossBp + eb.lossBp);
    if (reliable) {
      // Retransmitted until it arrives (one RTT per loss), delivered in order.
      let at = this.now + base + jitter();
      while (lost()) at += 2 * base + 40;
      const key = `${from}>${to}`;
      at = Math.max(at, this.lastReliable.get(key) ?? 0);
      this.lastReliable.set(key, at);
      this.push({ at, seq: this.seq++, from, to, msg });
      return;
    }
    if (lost()) return;
    this.push({ at: this.now + base + jitter(), seq: this.seq++, from, to, msg });
    if (this.rng.chance(ea.dupBp + eb.dupBp)) this.push({ at: this.now + base + jitter(), seq: this.seq++, from, to, msg });
  }
  private push(p: Pending) {
    this.q.push(p);
  }
  /** Delivers everything due up to `t` (in time order). */
  advance(t: number) {
    this.q.sort((a, b) => a.at - b.at || a.seq - b.seq);
    while (this.q.length && this.q[0]!.at <= t) {
      const p = this.q.shift()!;
      this.now = p.at;
      if (this.down(p.to)) continue; // arrives during an outage: lost
      this.handlers.get(p.to)?.(p.from, p.msg);
    }
    this.now = t;
  }
}

// ------------------------------------------------------------------ the fight (the same code on the committee and the judges)

export interface Press { seq: number; act: 'attack' | 'heal' | 'revive'; target: number }
interface Hero { id: string; n: number; role: Profile['role']; hp: number; max: number; alive: boolean; gcd: number; channel: number; channelTarget: number; ack: number; dmg: number; heal: number; threat: number; deaths: number }

export const TICK_MS = 50;
const BOSS = 1, HERO0 = 1000;

export class RaidSim {
  tick = 0;
  rng: Rng;
  boss = { hp: 260_000, max: 260_000, phase: 1, enraged: false };
  adds = new Map<number, { hp: number; max: number }>();
  heroes: Hero[];
  result: 'fighting' | 'victory' | 'wipe' = 'fighting';
  killTick = -1;
  revives = 0;
  private nextAdd = 100;

  constructor(seed: string, players: { id: string; role: Profile['role'] }[], private readonly difficulty = 1) {
    this.rng = new Rng(seedFrom('raid', seed));
    this.heroes = [...players].sort((a, b) => (a.id < b.id ? -1 : 1)).map((p, n) => {
      const max = p.role === 'tank' ? 9000 : 4000;
      return { id: p.id, n, role: p.role, hp: max, max, alive: true, gcd: 0, channel: 0, channelTarget: -1, ack: -1, dmg: 0, heal: 0, threat: 0, deaths: 0 };
    });
  }

  /** One tick. `presses`: per player, the presses that arrived this tick (in seq order). */
  step(presses: ReadonlyMap<string, readonly Press[]>) {
    if (this.result !== 'fighting') return;
    const t = this.tick;
    for (const h of this.heroes) {
      for (const p of presses.get(h.id) ?? []) {
        if (p.seq <= h.ack) continue; // duplicate or already applied
        h.ack = p.seq; // seen: the client measures its latency with it
        if (!h.alive || h.gcd > t || h.channel > t) continue;
        h.gcd = t + 20; // 1 s global cooldown
        if (p.act === 'attack') {
          const crit = this.rng.chance(2000);
          const base = h.role === 'dps' ? 900 : h.role === 'tank' ? 450 : 150;
          const dmg = Math.round(base * (crit ? 2 : 1) * (0.9 + this.rng.float() * 0.2));
          const add = this.adds.get(p.target);
          if (add) {
            add.hp -= dmg;
            if (add.hp <= 0) this.adds.delete(p.target);
          } else this.boss.hp -= dmg;
          h.dmg += dmg;
          h.threat += dmg * (h.role === 'tank' ? 5 : 1);
        } else if (p.act === 'heal') {
          const target = this.heroes[p.target - HERO0];
          if (target?.alive) {
            const amount = Math.min(target.max - target.hp, 1400);
            target.hp += amount;
            h.heal += amount;
            h.threat += amount / 2;
          }
        } else if (p.act === 'revive') {
          const target = this.heroes[p.target - HERO0];
          if (target && !target.alive) {
            h.channel = t + 40; // 2 s channel
            h.channelTarget = target.n;
          }
        }
      }
      if (h.alive && h.channelTarget >= 0 && h.channel <= t) {
        const target = this.heroes[h.channelTarget]!;
        if (!target.alive) {
          Object.assign(target, { alive: true, hp: Math.round(target.max / 2) });
          this.revives++;
        }
        h.channelTarget = -1;
      }
    }
    // The boss.
    const living = this.heroes.filter((h) => h.alive);
    const mult = (this.boss.enraged ? 1.5 : 1) * this.difficulty;
    const hit = (h: Hero, n: number) => {
      h.hp -= Math.round(n * mult);
      if (h.channelTarget >= 0 && n >= 1000) h.channelTarget = -1; // a big hit interrupts a revive
      if (h.hp <= 0) Object.assign(h, { hp: 0, alive: false, deaths: h.deaths + 1, threat: 0, channelTarget: -1 });
    };
    if (living.length && t % 40 === 0) hit([...living].sort((a, b) => b.threat - a.threat || a.n - b.n)[0]!, 1500); // melee the top threat
    if (living.length && t % 200 === 100) for (const h of living) hit(h, 1100); // raid-wide blast
    for (let k = 0; k < this.adds.size; k++) if (t % 30 === 0 && living.length) hit(this.rng.pick(living), 350);
    const doom = () => {
      const victims = this.heroes.filter((h) => h.alive && h.role !== 'tank');
      if (victims.length) hit(this.rng.pick(victims), 1e9); // a mechanic: someone dies, a healer must revive them
    };
    if (this.boss.phase === 1 && this.boss.hp <= this.boss.max * 0.5) {
      this.boss.phase = 2;
      doom();
      for (let i = 0; i < 3; i++) this.adds.set(this.nextAdd++, { hp: 9000, max: 9000 });
    }
    if (this.boss.phase === 2 && this.boss.hp <= this.boss.max * 0.2) {
      this.boss.phase = 3;
      this.boss.enraged = true;
      doom();
    }
    if (t >= 20 * 60 * 8) this.boss.enraged = true; // soft enrage after 8 min
    if (t >= 20 * 60 * 12) for (const h of this.heroes) hit(h, 1e9); // hard enrage: the fight always ends
    this.tick++;
    if (this.boss.hp <= 0) {
      this.boss.hp = 0;
      this.result = 'victory';
      this.killTick = t;
    } else if (!this.heroes.some((h) => h.alive)) this.result = 'wipe';
  }

  /** What players see (replicated). */
  entities(): [number, EntityState][] {
    const out: [number, EntityState][] = [[BOSS, { k: 'boss', hp: this.boss.hp, max: this.boss.max, ph: this.boss.phase }]];
    for (const [id, a] of this.adds) out.push([id, { k: 'add', hp: a.hp, max: a.max }]);
    for (const h of this.heroes) out.push([HERO0 + h.n, { k: h.role, hp: h.hp, max: h.max, alive: h.alive, ack: h.ack }]);
    return out;
  }

  hash(): number {
    return hashState({ t: this.tick, b: this.boss, a: [...this.adds], h: this.heroes, r: this.rng.getState(), v: this.revives });
  }

  /** Its whole state as plain data: what the committee keeps, hashes and sends to a member that joins. */
  state(): RaidState {
    return structuredClone({ tick: this.tick, boss: this.boss, adds: [...this.adds], heroes: this.heroes, rng: this.rng.getState(), result: this.result, killTick: this.killTick, nextAdd: this.nextAdd, revives: this.revives });
  }

  /** Takes a state given by `state()` (a copy: the one given is never changed). */
  load(s: RaidState): this {
    const c = structuredClone(s);
    Object.assign(this, { tick: c.tick, boss: c.boss, adds: new Map(c.adds), heroes: c.heroes, result: c.result, killTick: c.killTick, nextAdd: c.nextAdd, revives: c.revives });
    this.rng.setState(c.rng);
    return this;
  }
}

/** A raid's whole state as plain data (`RaidSim.state`). */
export type RaidState = {
  tick: number;
  boss: RaidSim['boss'];
  adds: [number, { hp: number; max: number }][];
  heroes: Hero[];
  rng: [number, number, number, number];
  result: RaidSim['result'];
  killTick: number;
  nextAdd: number;
  revives: number;
};

/** The fight as a committee runs it: each tick, every player's presses that reached the leader, in order. */
export function raidSpec(make: () => RaidSim): CommitteeSpec<RaidState, Press> {
  return {
    spawn: () => make().state(),
    step: (state, actions: readonly Action<Press>[]) => {
      const presses = new Map<string, Press[]>();
      for (const a of actions) presses.set(a.by, [...(presses.get(a.by) ?? []), a.data]);
      for (const l of presses.values()) l.sort((x, y) => x.seq - y.seq);
      const sim = make().load(state);
      sim.step(presses);
      return sim.state();
    },
  };
}

export const codec = new DeltaCodec({ hp: 'int', max: 'int', ack: 'int', ph: 'int', alive: 'bool', k: 'str' });

// ------------------------------------------------------------------ the raid

export interface RaidReport {
  result: RaidSim['result'];
  seconds: number;
  host: string;
  failoverAt: number | null;
  latency: { name: string; rttToHost: number; p50: number; p95: number; presses: number; kbps: number }[];
  /** Ticks that came out otherwise at the other member or a judge than at the leader (must be 0). */
  divergences: number;
  /** Entities a player still saw that no longer existed, after reconnect/failover. */
  ghosts: number;
  loot: LootResult;
  /** Balances and items on the hub after the batch, per player. */
  hub: Record<string, { gold: number; items: string[] }>;
  /** Loot that reached the hub twice (must be 0). */
  duplicates: number;
  deaths: number;
  revives: number;
  /** Longest time without a new state, per player (the freeze a crash causes). The 4G outage player is left out. */
  freezeMs: Record<string, number>;
  /** Presses the crashed leader had shown as done that the one taking over never got. */
  lostPresses: number;
  /** Damage and healing per player (from the final state). */
  done: Record<string, { dmg: number; heal: number }>;
}

export async function runRaid(o: {
  seed?: string;
  hostCrash?: boolean;
  profiles?: Profile[];
  phpHub?: string;
  difficulty?: number;
  /** The 'wifi' player cheats: 20 presses per tick, absurd sequence numbers, heals aimed at the boss. */
  cheat?: boolean;
  /** The committee's lease: silence after which the other member takes over (default 500 ms; a tick goes every 50 ms). */
  failoverMs?: number;
} = {}): Promise<RaidReport> {
  const seed = o.seed ?? 'raid-1';
  // This fight's boss instance (a real game gets it when the boss spawns). Loot ids must never repeat
  // across fights, or the hub refuses the items as already granted.
  const instance = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('');
  const profiles = o.profiles ?? PROFILES;
  const rng = new Rng(seedFrom('net', seed));
  const ids = profiles.map((p) => p.name);
  const JUDGES = ['judge-a', 'judge-b', 'judge-c'];
  const judgeProfile: Profile = { name: 'judge', edgeMs: 45, jitterMs: 2, lossBp: 0, dupBp: 0, role: 'dps' };
  const prof = (id: string) => profiles.find((p) => p.name === id) ?? judgeProfile;
  const net = new Net(prof, rng);

  // --- Accounts on the hub (Node in memory, or a PHP hub when given).
  const ADMIN = 'admin-token-raid-0123456789abcdef';
  const local = o.phpHub ? null : createHub({ secret: 's'.repeat(40), adminToken: ADMIN, bcryptCost: 4, ratePerMinute: 1e9 });
  const client = () => new HubClient(o.phpHub ? { url: o.phpHub } : { url: 'http://hub', fetch: (i, init) => local!.fetch(new Request(i, init)) });
  const account = async () => {
    const c = client();
    const r = await c.register(`raid-${Math.random().toString(36).slice(2)}@test.dev`, 'a-good-password');
    const k = generateKeyPair();
    await c.registerKey(k.secretKey, k.publicKey);
    return { c, id: r.account.id, k };
  };
  const players = new Map<string, Awaited<ReturnType<typeof account>>>();
  for (const id of ids) players.set(id, await account());
  const judges = new Map<string, Awaited<ReturnType<typeof account>> & { k: KeyPair }>();
  for (const id of JUDGES) {
    const j = await account();
    await client().call('POST', '/admin/trust', { key: j.k.publicKey, trusted: true }, { 'x-admin-token': o.phpHub ? (process.env.M2P_PHP_ADMIN ?? 'admin-token-123') : ADMIN });
    judges.set(id, j);
  }

  // --- The committee: two players, the best ranked by the round trip the others measured to them
  // (the leader is the one closest to everyone); the judges audit it from outside.
  const byLatency = rankHosts(Object.fromEntries(ids.map((c) => [c, ids.filter((x) => x !== c).map((x) => 2 * net.oneWay(c, x))])));
  const roles = profiles.map((p) => ({ id: p.name, role: p.role }));
  const sim0 = () => new RaidSim(seed, roles, o.difficulty ?? 1);
  const spec = raidSpec(sim0);
  const committees = new Map<string, Committee<RaidState, Press>>();
  const join = (me: string, settleMs = 0) => {
    const c = new Committee<RaidState, Press>({
      me, id: `raid:${instance}`, spec, size: 2, tickMs: TICK_MS, leaseMs: o.failoverMs ?? 500, settleMs, now: () => net.now,
      links: { send: (to, m, x) => (net.send(me, to, m as Msg, x?.reliable !== false), true) },
      candidates: () => ids.map((id) => ({ id, rank: byLatency.indexOf(id) })),
      auditors: () => JUDGES,
      ...(JUDGES.includes(me) ? { audit: true } : {}),
    });
    committees.set(me, c);
    return c;
  };
  for (const id of [...ids, ...JUDGES]) join(id);
  for (const c of committees.values()) c.tick();
  const leaderNow = () => {
    let best: string | null = null;
    for (const id of ids) {
      const c = committees.get(id)!;
      if (!net.dead.has(id) && c.isLeader && (!best || c.currentTerm > committees.get(best)!.currentTerm)) best = id;
    }
    return best;
  };
  let host = byLatency[0]!;
  const firstHost = host;
  let divergences = 0;
  const onCommittee = (me: string, from: string, m: Msg) => m.t === COMMITTEE_TAG && committees.get(me)!.receive(from, m);
  for (const j of JUDGES) net.handlers.set(j, (from, m) => !(m instanceof Uint8Array) && onCommittee(j, from, m));
  // The state of the fight at the leader, as a sim (to build what each player sees).
  const view = (id: string) => sim0().load(committees.get(id)!.state);

  // --- Leader side: what each player saw last (acks), and who said hello.
  let rep = new Replicator({ acks: true });
  const lastHeard = new Map<string, number>();

  let failoverAt: number | null = null;
  let lostPresses = 0;
  const goneAt = new Map<number, number>(); // entity → tick it disappeared
  const seenAdds = new Set<number>();
  const hostHandler = (me: string) => (from: string, m: Msg | Uint8Array) => {
    if (me !== host || m instanceof Uint8Array) return;
    lastHeard.set(from, net.now);
    if (m.t === 'in') rep.ack(from, m.ack as number);
    else if (m.t === 'hello') {
      // A player (re)connects: it starts over from the next tick, with a full resend
      // once it confirms it reset its mirror ('ready'), so no new state can land before the reset.
      net.send(me, from, { t: 'welcome', fromTick: rep.welcome(from, committees.get(me)!.at + 1) }, true);
    } else if (m.t === 'ready') {
      rep.ready(from, m.fromTick as number);
    }
  };

  // --- Player side.
  interface Bot { id: string; mirror: ReplicaStore; seq: number; sent: Map<number, number>; lat: number[]; lastPacket: number; hostId: string; ghosts: number; reconnecting: boolean; lastApplied: number; maxGap: number; ackSeen: number }
  const bots = new Map<string, Bot>();
  const heroOf = (id: string) => view(host).heroes.find((h) => h.id === id)!;
  for (const id of ids) {
    const b: Bot = { id, mirror: new ReplicaStore(), seq: 0, sent: new Map(), lat: [], lastPacket: 0, hostId: host, ghosts: 0, reconnecting: false, lastApplied: -1, maxGap: 0, ackSeen: -1 };
    bots.set(id, b);
    const asHost = hostHandler(id);
    net.handlers.set(id, (from, m) => {
      if (!(m instanceof Uint8Array) && onCommittee(id, from, m)) return;
      asHost(from, m);
      if (from !== b.hostId) return;
      b.lastPacket = net.now; // the leader is alive
      if (m instanceof Uint8Array) {
        if (b.reconnecting) return; // a new session starts with 'welcome'
        const before = b.mirror.tick;
        b.mirror.apply(codec.decode(m));
        if (b.mirror.tick === before) return;
        // The longest time without a new state: what the player feels as a freeze.
        if (b.lastApplied >= 0) b.maxGap = Math.max(b.maxGap, net.now - b.lastApplied);
        b.lastApplied = net.now;
        seen(b);
      } else if (m.t === 'welcome') {
        b.mirror.reset(m.fromTick as number);
        b.reconnecting = false;
        net.send(id, from, { t: 'ready', fromTick: m.fromTick }, true);
      }
    });
  }
  // What a player's mirror says it did: its latency, measured from each press to the tick that ran it.
  const seen = (b: Bot) => {
    const me = b.mirror.entities.get(HERO0 + heroOf(b.id).n);
    const ack = (me?.ack as number) ?? -1;
    b.ackSeen = Math.max(b.ackSeen, ack);
    for (const [seq, at] of b.sent) if (seq <= ack) {
      b.lat.push(net.now - at);
      b.sent.delete(seq);
    }
  };

  // --- Bot behaviour: what a player would press, decided only from its own mirror.
  const decide = (b: Bot): Press | null => {
    const me = heroOf(b.id);
    const view = b.mirror.entities;
    const self = view.get(HERO0 + me.n);
    if (!self || !self.alive) return null;
    const heroes = [...view].filter(([id]) => id >= HERO0);
    if (me.role === 'healer') {
      const low = heroes.filter(([, e]) => e.alive).sort(([, a], [, c]) => (a.hp as number) / (a.max as number) - (c.hp as number) / (c.max as number))[0];
      const ratio = low ? (low[1].hp as number) / (low[1].max as number) : 1;
      if (low && ratio < 0.4) return { seq: ++b.seq, act: 'heal', target: low[0] };
      const dead = heroes.find(([, e]) => !e.alive);
      if (dead) return { seq: ++b.seq, act: 'revive', target: dead[0] };
      if (low && ratio < 0.8) return { seq: ++b.seq, act: 'heal', target: low[0] };
    }
    const add = [...view].find(([id, e]) => e.k === 'add' && id < HERO0);
    return { seq: ++b.seq, act: 'attack', target: me.role === 'dps' && add ? add[0] : BOSS };
  };

  // --- The loop: the committee ticks every 50 ms, players act every ~250 ms.
  const end = 20 * 60 * 13 * TICK_MS;
  for (let t = 0; t < end; t += TICK_MS) {
    net.advance(t);
    for (const [id, c] of committees) if (!net.dead.has(id)) c.tick();
    // Who leads now (the one taking over, after a crash): it sends each player what it sees.
    const lead = leaderNow();
    if (lead && lead !== host) {
      const from = host;
      host = lead;
      rep = new Replicator({ acks: true });
      // Presses the old leader had shown as done that the new one never got: lost in the crash.
      const s = view(host);
      for (const h of s.heroes) if (h.id !== from) lostPresses += Math.max(0, bots.get(h.id)!.ackSeen - h.ack);
      for (const id of ids) if (!net.dead.has(id)) {
        const b = bots.get(id)!;
        b.hostId = host;
        if (id === host) {
          // Its own view is local: a new session with itself, from the next tick.
          b.mirror.reset(s.tick + 1);
          rep.ready(host, rep.welcome(host, s.tick + 1));
          b.reconnecting = false;
          continue;
        }
        net.send(host, id, { t: 'welcome', fromTick: rep.welcome(id, s.tick + 1) }, true);
      }
    }
    const sim = view(host);
    if (sim.result !== 'fighting') break;
    if (process.env.RAID_DEBUG && t % 5000 === 0) console.log(t, host, sim.tick, sim.boss.hp, sim.heroes.map((h) => `${h.id.slice(0, 4)}:${h.hp}${h.alive ? '' : 'X'}:a${h.ack}`).join(' '), [...bots.values()].map((b) => `${b.id.slice(0, 4)}:${b.reconnecting ? 'R' : ''}${b.mirror.entities.size}/${b.mirror.tick}`).join(' '));

    // Players: one decision per 5 ticks (staggered), sent to the committee (it runs each once).
    for (const [i, id] of ids.entries()) {
      if (net.dead.has(id)) continue;
      const b = bots.get(id)!;
      const c = committees.get(id)!;
      if (net.now - b.lastPacket > 2000 && b.lastPacket > 0 && !b.reconnecting) {
        b.reconnecting = true;
        net.send(id, b.hostId, { t: 'hello' }, true);
      }
      if (b.reconnecting && net.now - b.lastPacket > 4000 && (t / TICK_MS) % 20 === 0) net.send(id, b.hostId, { t: 'hello' }, true);
      if (o.cheat && id === 'wifi' && !b.reconnecting) {
        for (let k = 0; k < 20; k++) c.act({ name: 'press', data: { seq: ++b.seq, act: k % 3 ? 'attack' : 'heal', target: k % 5 ? BOSS : 2 ** 40 } });
        if (t % 10_000 === 0) c.act({ name: 'press', data: { seq: (b.seq += 1_000_000), act: 'attack', target: BOSS } }); // jumps ahead: only hurts itself
      } else if ((t / TICK_MS + i) % 5 === 0) {
        const p = decide(b);
        if (p) {
          c.act({ name: 'press', data: p });
          b.sent.set(p.seq, net.now);
        }
      }
      // What its mirror has, so the leader sends only what changed.
      if (id !== host) net.send(id, b.hostId, { t: 'in', ack: b.mirror.tick }, false);
    }

    // The leader crashes (once, in phase 2): it stops sending; the other member takes over.
    if (o.hostCrash !== false && failoverAt === null && sim.boss.hp < sim.boss.max * 0.6 && host === firstHost) {
      net.dead.add(host);
      failoverAt = net.now;
      continue;
    }
    // The crashed player restarts the game 8 s later and comes back as a player: a new committee
    // that waits to be told who leads before it may stand.
    if (failoverAt !== null && net.dead.has(firstHost) && net.now > failoverAt + 8000) {
      net.dead.delete(firstHost);
      join(firstHost, 3000);
      const b = bots.get(firstHost)!;
      Object.assign(b, { hostId: host, reconnecting: true, lastPacket: net.now - 5000, mirror: new ReplicaStore(), sent: new Map() });
      net.send(firstHost, host, { t: 'hello' }, true);
    }
    if (host === firstHost && net.dead.has(host)) continue;

    // The leader sends each player what changed since what it last saw.
    const visible = sim.entities().map(([id, e]) => [id, e, 0] as const);
    for (const id of ids) {
      if (id === host) continue;
      if (net.now - (lastHeard.get(id) ?? net.now) > 2000) {
        rep.drop(id); // silent for 2 s: forget what it had, it will say hello
        continue;
      }
      const pkt = rep.build(id, sim.tick, visible);
      if (pkt) net.send(host, id, codec.encode(pkt), false);
    }
    // The leader's own view is local (no network).
    const hb = bots.get(host)!;
    const hp = rep.build(host, sim.tick, visible);
    if (hp) {
      hb.mirror.apply(hp);
      rep.ack(host, hp.tick);
      seen(hb);
      hb.lastPacket = net.now;
    }
    // Ghost check: anything a player still sees 1 s after it went.
    for (const id of seenAdds) if (!sim.adds.has(id) && !goneAt.has(id)) goneAt.set(id, sim.tick);
    for (const id of sim.adds.keys()) seenAdds.add(id);
    if (!goneAt.size || sim.tick % 20 !== 0) continue;
    for (const b of bots.values()) {
      if (net.dead.has(b.id) || b.reconnecting) continue;
      for (const id of b.mirror.entities.keys()) if (goneAt.has(id) && b.mirror.tick > goneAt.get(id)! + 20) {
        b.ghosts++;
        if (process.env.RAID_DEBUG) console.log('ghost', b.id, id, 'mirror tick', b.mirror.tick, 'leader tick', sim.tick);
      }
    }
  }
  // The last ticks reach the other member and the judges.
  for (let t = net.now, until = net.now + 2000; t < until; t += TICK_MS) net.advance(t);
  for (const id of [...ids, ...JUDGES]) if (!net.dead.has(id)) divergences += committees.get(id)!.mismatches;

  // --- Loot: every judge computes it from its own replay; they must agree.
  const final = view(host);
  const lootOf = (s: RaidSim) =>
    distributeLoot({
      id: `raid:${instance}:${s.killTick}`, // the boss instance makes it unique forever: item uids come from it
      seed: seedFrom(seed, 'boss', s.killTick),
      participants: s.heroes.map((h) => ({ id: players.get(h.id)!.id, contribution: h.dmg + h.heal })),
      personal: DropTableSchema.parse([{ item: 'gold', chance: 10000, min: 200, max: 400 }, { item: 'potion', chance: 3000 }]),
      shared: DropTableSchema.parse([{ chance: 10000, oneOf: [{ item: 'dragon_crown', weight: 1 }, { item: 'scale_cape', weight: 3 }] }]),
      assign: 'contribution',
      minShareBp: 300,
    });
  const verdicts = JUDGES.map((j) => view(j)).map((s) => ({ hash: s.hash(), loot: lootOf(s) }));
  if (verdicts.some((v) => v.hash !== final.hash() || canonicalJson(v.loot) !== canonicalJson(verdicts[0]!.loot))) divergences++;
  const loot: LootResult = final.result === 'victory' ? verdicts[0]!.loot : { awards: [], ground: [], eligible: [], cursor: 0 };

  // --- Receipts: one batch, signed by the three judges; every judge submits it (retries are harmless).
  const receipts: Receipt[] = final.result === 'victory'
    ? lootGrants(loot, { currencies: ['gold'], kindOf: (i) => `raid.${i}` }).map((g) => ({ kind: 'grant', player: g.player, data: g.data, sector: 1, tick: final.killTick, checkpoint: `raid:${seed}:${final.hash()}`, value: 10 }))
    : [];
  const keys = JUDGES.map((j) => judges.get(j)!.k.publicKey);
  const signatures = JUDGES.map((j) => signBatch(judges.get(j)!.k.secretKey, judges.get(j)!.k.publicKey, receipts));
  if (receipts.length) for (const j of JUDGES) await judges.get(j)!.c.submitBatch({ receipts, signatures, members: keys });

  const hub: RaidReport['hub'] = {};
  let duplicates = 0;
  for (const [name, p] of players) {
    const a = await p.c.assets();
    hub[name] = { gold: a.balances.gold ?? 0, items: a.items.map((i) => i.kind).sort() };
    const expected = loot.awards.filter((x) => x.player === p.id);
    const gold = expected.filter((x) => x.item === 'gold').reduce((n, x) => n + x.qty, 0);
    const items = expected.filter((x) => x.item !== 'gold').reduce((n, x) => n + x.qty, 0);
    if (hub[name].gold !== gold || hub[name].items.length !== items) duplicates++;
  }

  const pct = (l: number[], q: number) => (l.length ? [...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * q))]! : NaN);
  const seconds = (final.tick * TICK_MS) / 1000;
  return {
    result: final.result,
    seconds,
    host: firstHost,
    failoverAt,
    latency: ids.map((id) => ({
      name: id,
      rttToHost: id === firstHost ? 0 : 2 * net.oneWay(id, firstHost),
      p50: pct(bots.get(id)!.lat, 0.5),
      p95: pct(bots.get(id)!.lat, 0.95),
      presses: bots.get(id)!.lat.length,
      kbps: Math.round(((net.bytes.get(id) ?? 0) * 8) / 1000 / seconds),
    })),
    divergences,
    ghosts: [...bots.values()].reduce((n, b) => n + b.ghosts, 0),
    loot,
    hub,
    duplicates,
    deaths: final.heroes.reduce((n, h) => n + h.deaths, 0),
    revives: final.revives,
    freezeMs: Object.fromEntries(ids.filter((id) => id !== firstHost && !prof(id).outage).map((id) => [id, bots.get(id)!.maxGap])),
    lostPresses,
    done: Object.fromEntries(final.heroes.map((h) => [h.id, { dmg: h.dmg, heal: h.heal }])),
  };
}
