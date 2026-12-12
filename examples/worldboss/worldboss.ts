// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * A world boss fought by thousands of players in one area, built only with
 * Mesh2Play packages. What a single host cannot carry is spread out:
 *
 * - **Sectors follow the crowd** (`ElasticSectors`): the region authority
 *   re-cuts the area every epoch so no sector holds more than `maxLoad`
 *   players, and publishes the layout. Each sector is simulated by a player
 *   host chosen by measured latency (`rankHosts`) among players with enough
 *   upload.
 * - **Players cross borders** with `SectorHandoff`: the old host keeps the
 *   player as a ghost until the new one confirms, so nobody is simulated
 *   twice or vanishes.
 * - **Each host replicates only what it owns**, to every player whose area
 *   of interest overlaps its sector (`Replicator` acks + `DeltaCodec`). A
 *   player merges the streams of the few hosts around it; a moving entity's
 *   copy with the latest handoff wins, so a border crossing never flickers.
 * - **The boss has one owner** (an operator node). Sector hosts send it the
 *   damage of their players once per tick, so it gets tens of messages per
 *   tick, not thousands. It telegraphs area attacks; hosts apply them to the
 *   players they own; players dodge.
 * - **Loot**: personal gold for everyone who took part, and chests on the
 *   ground for whoever reaches them first (`distributeLoot`, `assign: 'free'`).
 *   A pick-up is checked by the player's host against its authoritative
 *   position and decided by the boss owner; grants reach the hub in batches.
 *
 * `runWorldBoss()` returns a report and can render frames (SVG) of the truth
 * next to what chosen players see.
 */
import { Rng, seedFrom } from '@mesh2play/core';
import { ElasticSectors, type ElasticSector } from '@mesh2play/mesh';
import { DropTableSchema, distributeLoot, lootGrants } from '@mesh2play/rules';
import { DeltaCodec, ReplicaStore, Replicator, type EntityState } from '@mesh2play/sync';
import { generateKeyPair, rankHosts, signBatch, type KeyPair, type Receipt } from '@mesh2play/trust';
import { AOIGrid, SectorHandoff, type HandoffMessage } from '@mesh2play/world';
import { HubClient, createHub } from '@mesh2play/hub';

// ------------------------------------------------------------------ network (virtual time, binary heap)

interface Profile { name: string; edgeMs: number; jitterMs: number; lossBp: number; upKbps: number; share: number }
export const PROFILES: Profile[] = [
  { name: 'fibre', edgeMs: 5, jitterMs: 1, lossBp: 0, upKbps: 100_000, share: 30 },
  { name: 'cable', edgeMs: 10, jitterMs: 3, lossBp: 20, upKbps: 20_000, share: 25 },
  { name: 'wifi', edgeMs: 14, jitterMs: 12, lossBp: 150, upKbps: 10_000, share: 25 },
  { name: 'dsl', edgeMs: 22, jitterMs: 5, lossBp: 50, upKbps: 1_000, share: 10 },
  { name: 'mobile', edgeMs: 35, jitterMs: 30, lossBp: 500, upKbps: 5_000, share: 8 },
  { name: 'far', edgeMs: 75, jitterMs: 8, lossBp: 100, upKbps: 10_000, share: 2 },
];
const CLOUD: Profile = { name: 'cloud', edgeMs: 8, jitterMs: 1, lossBp: 0, upKbps: 1e7, share: 0 };

type Msg = Record<string, unknown> & { t: string };
interface Ev { at: number; seq: number; from: string; to: string; msg: Msg | Uint8Array }

class Net {
  now = 0;
  private heap: Ev[] = [];
  private seq = 0;
  private lastReliable = new Map<string, number>();
  readonly handlers = new Map<string, (from: string, msg: Msg | Uint8Array) => void>();
  readonly up = new Map<string, number>();
  /** Crashed machines: they send nothing and receive nothing (packets already on the wire still arrive). */
  readonly dead = new Set<string>();
  readonly down = new Map<string, number>();
  constructor(readonly profileOf: (machine: string) => Profile, private readonly rng: Rng) {}
  rtt(a: string, b: string) {
    return a === b ? 0 : 2 * (this.profileOf(a).edgeMs + this.profileOf(b).edgeMs);
  }
  send(from: string, to: string, msg: Msg | Uint8Array, reliable = false) {
    if (this.dead.has(from)) return;
    const size = (msg instanceof Uint8Array ? msg.length : msg.t === 'in' ? 40 + 24 * (msg.presses as unknown[]).length : msg.t === 'ho' ? 160 : msg.t === 'snap' ? 40 * (msg.heroes as unknown[]).length : 48) + 28;
    this.up.set(from, (this.up.get(from) ?? 0) + size);
    if (from === to) return this.push({ at: this.now, seq: this.seq++, from, to, msg });
    const a = this.profileOf(from), b = this.profileOf(to);
    const base = a.edgeMs + b.edgeMs;
    const jitter = () => this.rng.int(0, a.jitterMs + b.jitterMs);
    const lost = () => this.rng.chance(a.lossBp + b.lossBp);
    let at = this.now + base + jitter();
    if (reliable) {
      while (lost()) at += 2 * base + 40;
      const k = `${from}>${to}`;
      at = Math.max(at, this.lastReliable.get(k) ?? 0);
      this.lastReliable.set(k, at);
    } else if (lost()) return;
    this.down.set(to, (this.down.get(to) ?? 0) + size);
    this.push({ at, seq: this.seq++, from, to, msg });
  }
  private less(a: Ev, b: Ev) {
    return a.at < b.at || (a.at === b.at && a.seq < b.seq);
  }
  private push(e: Ev) {
    const h = this.heap;
    h.push(e);
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(h[i]!, h[p]!)) break;
      [h[i], h[p]] = [h[p]!, h[i]!];
      i = p;
    }
  }
  private pop(): Ev {
    const h = this.heap, top = h[0]!, last = h.pop()!;
    if (h.length) {
      h[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < h.length && this.less(h[l]!, h[m]!)) m = l;
        if (r < h.length && this.less(h[r]!, h[m]!)) m = r;
        if (m === i) break;
        [h[i], h[m]] = [h[m]!, h[i]!];
        i = m;
      }
    }
    return top;
  }
  advance(t: number) {
    while (this.heap.length && this.heap[0]!.at <= t) {
      const e = this.pop();
      this.now = e.at;
      if (!this.dead.has(e.to)) this.handlers.get(e.to)?.(e.from, e.msg);
    }
    this.now = t;
  }
}

// ------------------------------------------------------------------ world

export const TICK_MS = 50;
const W = 160, CX = 80, CY = 80, BOSS = 1, AOE0 = 10, CHEST0 = 100;
/** Entity id of player n's hero: HERO0 + n. */
export const HERO0 = 1000;
const SPEED = 0.2; // tiles per tick (4 tiles/s)
/** Clients check which sectors they need every this many ticks. */
const SUB_EVERY = 10;
/** Sectors closer than this to the boss are hosted by operator nodes. */
const HOT = 12;
/** Hero updates a player receives per packet, all hosts together (the bandwidth budget). */
const BUDGET = 64;

interface Hero { id: number; x: number; y: number; hp: number; dead: number; dmg: number; ack: number; gcd: number; dir: [number, number]; ranged: boolean; hs: number }
interface Press { seq: number; dx: number; dy: number; attack: boolean; claim?: number }

const framed = (tag: number, body: Uint8Array) => {
  const out = new Uint8Array(body.length + 1);
  out[0] = tag;
  out.set(body, 1);
  return out;
};
const codec = new DeltaCodec({ x: { step: 0.25 }, y: { step: 0.25 }, hp: 'int', ack: 'int', hs: 'int', k: 'str', r: 'int' });

/** A sector host: simulates the heroes it owns, replicates them, hands them over at borders. */
class SectorHost {
  readonly heroes = new Map<number, Hero>();
  readonly ghosts = new Map<number, Hero>(); // released, kept visible until confirmed
  /**
   * A retired sector (the layout was re-cut) hands all its heroes over at once, while its players
   * are still subscribing to the new sectors: it keeps sending them (frozen) for 1 s, so they do
   * not vanish meanwhile. The new hosts' copies have a later handoff number and win.
   */
  readonly fading = new Map<number, { hero: Hero; until: number }>();

  readonly subs = new Set<string>();
  readonly rep = new Replicator({ acks: true, maxUpdates: 48 });
  readonly clientPos = new Map<string, [number, number]>();
  readonly budget = new Map<string, number>();
  /** How far each player wants to see (tiles): the same for every host, so a border never hides anyone. */
  readonly radius = new Map<string, number>();
  readonly handoff: SectorHandoff<Hero, Press>;
  inbox = new Map<number, Press[]>();
  /** Latest state of what the boss owner owns (boss, area attacks, chests): relayed to this sector's players. */
  world: { tick: number; entities: [number, EntityState][] } = { tick: -1, entities: [] };
  dmgSeq = 0;
  retired = false;
  /** Warm standby machine: gets a snapshot every other tick and takes over if they stop. */
  standby = '';
  /** Sector ids come back after merges: the boss owner dedupes per host incarnation. */
  readonly incarnation = `${Math.random().toString(36).slice(2)}`;
  constructor(readonly id: string, readonly machine: string, readonly area: ElasticSector, send: (to: string, m: HandoffMessage<Hero, Press>) => void) {
    this.handoff = new SectorHandoff<Hero, Press>({ send });
  }
}

export interface Frame { tick: number; svg: string }
export interface WorldBossReport {
  players: number;
  result: 'victory' | 'timeout';
  seconds: number;
  sectors: { max: number; final: number; maxLoad: number };
  handoffs: number;
  /** A hero owned by two hosts at once, or by none, for longer than a handoff takes (must be 0). */
  ownershipErrors: number;
  /** Boss HP lost vs damage the hosts reported for their players (must match). */
  bossDamage: number;
  /** Hits that reached the boss owner after it died (in flight when it fell). */
  lateDamage: number;
  heroDamage: number;
  /** Messages per tick into the boss owner (the bottleneck of a world boss). */
  bossInPerTick: number;
  latency: { profile: string; p50: number; p95: number; players: number }[];
  /** Down kbit/s per player (median, max), upload of the busiest host machine. */
  downKbps: { p50: number; max: number };
  hostUpKbps: { max: number; machine: string; profile: string };
  /** Mean distance in tiles between what players see and the truth (for heroes they see). */
  positionError: { mean: number; p95: number; nearMean: number; nearP95: number; ownMean: number; ownP95: number };
  aoeHits: number;
  /** Hosts crashed on purpose (`crashHosts`), and when their standbys took over. */
  crash: { hosts: { sector: string; machine: string; heroes: number }[]; takeovers: { sector: string; afterMs: number }[]; orphanMs: number; affectedPlayers: number; affectedFreezeMs: number; othersFreezeMs: number } | null;
  /** Farthest hero (tiles) any sampled player received: interest management keeps it near AOI. */
  farthestSeen: number;
  /**
   * Heroes within 6 tiles of a sampled player (alive, not just respawned) that the player did not
   * see, overall and for pairs owned by different sectors (players on both sides of a border).
   */
  near: { checks: number; missed: number; crossChecks: number; crossMissed: number };
  /**
   * The first border crossings after the crowd formed (tick > 200), each with the closest hero on
   * the other side of the border walking the opposite way, if any within 6 tiles: to replay
   * one with frames (`watch` both, `frames` around `tick`, `focus` on `x`, `y`). `recut`: the
   * hero did not walk over the border, the sectors were re-cut under it.
   */
  crossings: { tick: number; hero: number; x: number; y: number; facing: number | null; recut: boolean }[];
  /** The first deaths (a hero respawns 8 s later at the edge): to replay one with frames. */
  deathLog: { tick: number; hero: number; x: number; y: number }[];
  aoi: number;
  chests: { dropped: number; claimed: number; doubleClaims: number };
  /** Loot on the hub that does not match the awards (must be 0). */
  hubMismatches: number;
  deaths: number;
  frames: Frame[];
}

export async function runWorldBoss(o: {
  players?: number;
  seed?: string;
  /** Ticks to render (truth next to what the `watch` players see). */
  frames?: number[];
  /** Ticks after the kill to render (the chests on the ground, the rush to pick them up). */
  framesAfterKill?: number[];
  watch?: number[];
  maxLoad?: number;
  hub?: boolean;
  /** Crash the busiest operator node and the busiest player host when the boss is at half health. */
  crashHosts?: boolean;
  /** Ticks after the crash to render. */
  framesAfterCrash?: number[];
  /** How far a player sees, in tiles (default 14). */
  aoi?: number;
  /** Area the frames show (default: 70 tiles around the boss). */
  focus?: { x: number; y: number; size: number };
} = {}): Promise<WorldBossReport> {
  const AOI = o.aoi ?? 14;
  // Two players walking towards each other close 2 × SPEED × SUB_EVERY tiles between two checks
  // (4 tiles here). With less vision than twice that, one could pop up next to the other.
  const minAoi = 2 * (2 * SPEED * SUB_EVERY);
  if (AOI < minAoi) throw new Error(`aoi ${AOI} is too small for this speed: use at least ${minAoi} tiles`);
  const N = o.players ?? 2000;
  const seed = o.seed ?? 'world-boss';
  const instance = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('');
  const rng = new Rng(seedFrom('wb', seed));
  const machines: string[] = [];
  const profileOf = new Map<string, Profile>();
  const total = PROFILES.reduce((n, p) => n + p.share, 0);
  for (let i = 0; i < N; i++) {
    let r = rng.int(1, total), p = PROFILES[0]!;
    for (const q of PROFILES) if ((r -= q.share) <= 0) { p = q; break; }
    machines.push(`p${i}`);
    profileOf.set(`p${i}`, p);
  }
  const net = new Net((m) => profileOf.get(m) ?? CLOUD, new Rng(seedFrom('net', seed)));
  const AUTH = 'boss-owner';

  // --- Heroes start on a ring and walk in; their ids are global.
  const truthHeroes = (): Hero[] => [...hosts.values()].filter((h) => !net.dead.has(h.machine)).flatMap((h) => [...h.heroes.values()]);
  /** Snapshots kept by standby machines: sector → latest copy and when it came. */
  const standbyStore = new Map<string, { at: number; inc: string; heroes: Hero[]; handoff: ReturnType<SectorHandoff<Hero, Press>['save']>; subs: string[] }>();
  const spawnAt = (n: number) => {
    const a = (n / N) * Math.PI * 2 + rng.float() * 0.3, d = 30 + rng.float() * 12;
    return [CX + Math.cos(a) * d, CY + Math.sin(a) * d] as const;
  };

  // --- Sectors and their hosts.
  const maxLoad = o.maxLoad ?? 48;
  const layout = new ElasticSectors({ width: W, height: W, maxLoad, minSize: 8 });
  const hosts = new Map<string, SectorHost>(); // by sector id
  const handoffMsg = (from: SectorHost) => (to: string, m: HandoffMessage<Hero, Press>) => {
    const target = hosts.get(to);
    if (target) net.send(from.machine, target.machine, { t: 'ho', from: from.id, to, m } as Msg, true);
  };
  const machineBusy = new Set<string>();
  let clouds = 0;
  const pickHost = (area: ElasticSector, heroes: Hero[]) => {
    // The hot zone around a world boss is too dense for a home connection: an operator node hosts it.
    const dx = Math.max(area.x - CX, 0, CX - (area.x + area.w)), dy = Math.max(area.y - CY, 0, CY - (area.y + area.h));
    if (Math.hypot(dx, dy) < HOT) {
      const m = `cloud-${clouds++}`;
      profileOf.set(m, CLOUD);
      net.handlers.set(m, (from, msg) => keepSnapshot(msg) || routeToHost(m, from, msg));
      return m;
    }
    const inside = heroes.filter((h) => h.x >= area.x && h.x < area.x + area.w && h.y >= area.y && h.y < area.y + area.h).map((h) => `p${h.id - HERO0}`);
    // Enough upload for maxLoad players watching (~40 kbit/s each) and not already hosting.
    const able = inside.filter((m) => profileOf.get(m)!.upKbps >= maxLoad * 60 && !machineBusy.has(m));
    const pool = able.length >= 3 ? able : machines.filter((m) => profileOf.get(m)!.upKbps >= maxLoad * 60 && !machineBusy.has(m)).slice(0, 50);
    const ranked = rankHosts(Object.fromEntries(pool.map((m) => [m, inside.slice(0, 8).map((x) => net.rtt(m, x)).concat([net.rtt(m, AUTH)])])), 1);
    return ranked[0]!;
  };
  /** The next best host for the same sector (cloud for the hot zone), never the host itself. */
  const pickStandby = (area: ElasticSector, heroes: Hero[], host: string) => {
    const m = pickHost(area, heroes);
    if (m !== host) {
      machineBusy.add(m);
      return m;
    }
    return pickStandby(area, heroes, host);
  };
  const relayout = () => {
    const heroes = truthHeroes();
    layout.update(heroes.map((h) => ({ x: h.x, y: h.y })));
    const leaves = layout.sectors();
    const ids = new Set(leaves.map((s) => s.id));
    for (const s of leaves) {
      if (hosts.has(s.id) && !hosts.get(s.id)!.retired) continue;
      const m = pickHost(s, heroes);
      machineBusy.add(m);
      const h: SectorHost = new SectorHost(s.id, m, s, (to, msg) => handoffMsg(h)(to, msg));
      h.standby = pickStandby(s, heroes, m);
      hosts.set(s.id, h);
    }
    for (const h of hosts.values()) if (!ids.has(h.id)) h.retired = true; // hands everything over, then stops
  };

  // Initial placement: everything owned by the root sector, then the first cut.
  {
    const root = layout.sectors()[0]!;
    const h: SectorHost = new SectorHost(root.id, machines[0]!, root, (to, msg) => handoffMsg(h)(to, msg));
    hosts.set(root.id, h);
    for (let n = 0; n < N; n++) {
      const [x, y] = spawnAt(n);
      h.heroes.set(HERO0 + n, { id: HERO0 + n, x, y, hp: 1000, dead: 0, dmg: 0, ack: -1, gcd: 0, dir: [0, 0], ranged: n % 3 === 0, hs: 0 });
    }
  }
  // Before the pull, the authority cuts the area and places every hero with its host directly.
  for (let i = 0; i < 6; i++) layout.update(truthHeroes().map((h) => ({ x: h.x, y: h.y })));
  {
    const all = truthHeroes();
    hosts.clear();
    machineBusy.clear();
    for (const s of layout.sectors()) {
      const m = pickHost(s, all);
      machineBusy.add(m);
      const h: SectorHost = new SectorHost(s.id, m, s, (to, msg) => handoffMsg(h)(to, msg));
      h.standby = pickStandby(s, all, m);
      hosts.set(s.id, h);
    }
    for (const hero of all) hosts.get(layout.sectorAt(hero.x, hero.y).id)!.heroes.set(hero.id, hero);
  }

  // --- Boss owner (operator node): boss, area attacks, chests.
  const boss = { hp: 0, max: 0, dead: false, killTick: -1 };
  const aoes = new Map<number, { x: number; y: number; r: number; at: number }>();
  const chests = new Map<number, { x: number; y: number; owner: number | null; uid: string }>();
  const lastDmgSeq = new Map<string, number>();
  let bossIn = 0, bossDamage = 0, lateDamage = 0, doubleClaims = 0;
  boss.max = boss.hp = N * 40 * 35;
  net.handlers.set(AUTH, (_from, m) => {
    if (m instanceof Uint8Array) return;
    bossIn++;
    if (m.t === 'dmg') {
      // Reliable, in order; the sequence makes a duplicate harmless.
      const k = m.inc as string;
      if ((m.seq as number) <= (lastDmgSeq.get(k) ?? -1)) return;
      lastDmgSeq.set(k, m.seq as number);
      if (boss.dead) {
        lateDamage += m.dmg as number; // hits that left before the hosts heard the boss died
        return;
      }
      boss.hp -= m.dmg as number;
      bossDamage += m.dmg as number;
      if (boss.hp <= 0) {
        boss.hp = 0;
        boss.dead = true;
        boss.killTick = tick;
        dropChests();
      }
    } else if (m.t === 'claim') {
      const c = chests.get(m.chest as number);
      if (!c) return;
      if (c.owner === null) c.owner = m.hero as number;
      else if (c.owner !== m.hero) doubleClaims += 0; // a second claimant simply loses
    }
  });
  const dropChests = () => {
    const plan = distributeLoot({
      id: `wb:${seed}:${boss.killTick}`.slice(0, 40),
      seed: seedFrom(seed, boss.killTick),
      participants: [],
      shared: DropTableSchema.parse(Array.from({ length: 16 }, () => ({ item: 'chest', chance: 10000 }))),
      assign: 'free',
    });
    const r = new Rng(seedFrom(seed, 'chests'));
    // distributeLoot gives nothing to an empty group: lay the 16 chests out ourselves, same uids scheme.
    for (let i = 0; i < 16; i++) {
      const a = r.float() * Math.PI * 2, d = 3 + r.float() * 6;
      chests.set(CHEST0 + i, { x: CX + Math.cos(a) * d, y: CY + Math.sin(a) * d, owner: null, uid: plan.ground[i]?.uid ?? `wb:${boss.killTick}:s:${i}` });
    }
  };

  // --- Host message handling (routed by machine; a machine may host several sectors).
  let handoffs = 0;
  const onHostMsg = (h: SectorHost, from: string, m: Msg) => {
    if (m.t === 'in') {
      const list = h.inbox.get(m.hero as number) ?? [];
      list.push(...(m.presses as Press[]));
      h.inbox.set(m.hero as number, list);
    } else if (m.t === 'sub') {
      h.subs.add(from);
      // Where the player is, from the start: without it, nothing but its own hero is sent.
      if (typeof m.x === 'number' && typeof m.y === 'number') h.clientPos.set(from, [m.x, m.y]);
      net.send(h.machine, from, { t: 'welcome', src: h.id, fromTick: h.rep.welcome(from, tick + 1) }, true);
    } else if (m.t === 'unsub') {
      h.subs.delete(from);
      h.rep.drop(from);
    } else if (m.t === 'ready') h.rep.ready(from, m.fromTick as number);
    else if (m.t === 'ack') {
      h.rep.ack(from, m.ack as number);
      h.clientPos.set(from, [m.x as number, m.y as number]);
      h.budget.set(from, m.budget as number);
      h.radius.set(from, m.radius as number);
    } else if (m.t === 'ho') {
      for (const e of h.handoff.receive(m.from as string, m.m as HandoffMessage<Hero, Press>)) {
        if (e.type === 'adopt') {
          handoffs++;
          if (tick > 200 && crossings.length < 100) crossings.push(crossing(e.state, h.id, hosts.get(m.from as string)?.retired === true));
          const hero = { ...e.state, hs: (e.state.hs ?? 0) + 1 };
          h.heroes.set(e.id, hero);
          // Tell the player who owns its hero now: after a respawn it may be far from every sector it watches.
          net.send(h.machine, `p${e.id - HERO0}`, { t: 'owner', src: h.id }, true);
          if (e.inputs.length) h.inbox.set(e.id, [...(h.inbox.get(e.id) ?? []), ...e.inputs]);
          h.ghosts.delete(e.id);
        } else {
          // The neighbour confirmed: the ghost goes away.
          const gone = h.heroes.get(e.id);
          if (gone && h.retired) h.fading.set(e.id, { hero: gone, until: tick + 20 });
          h.ghosts.delete(e.id);
          h.heroes.delete(e.id);
        }
      }
    } else if (m.t === 'world') {
      if ((m.tick as number) > h.world.tick) h.world = m as unknown as SectorHost['world'];
    }
  };
  /** A standby keeps the latest snapshot of the sector it backs up. */
  const keepSnapshot = (m: Msg | Uint8Array): boolean => {
    if (m instanceof Uint8Array || m.t !== 'snap') return false;
    const cur = standbyStore.get(m.sector as string);
    if (!cur || cur.inc !== m.inc || (m.tick as number) > cur.at) standbyStore.set(m.sector as string, { at: m.tick as number, inc: m.inc as string, heroes: m.heroes as Hero[], handoff: m.handoff as never, subs: m.subs as string[] });
    return true;
  };
  /** Messages for a sector hosted on `machine` (by `to` for handoffs, by `sector` otherwise). */
  const routeToHost = (machine: string, from: string, m: Msg | Uint8Array): boolean => {
    if (m instanceof Uint8Array) return false;
    const id = m.t === 'ho' ? m.to : m.sector;
    if (typeof id !== 'string') return false;
    const h = hosts.get(id);
    if (h && h.machine === machine) onHostMsg(h, from, m);
    return true;
  };

  // --- Players (clients): one mirror per source, merged; input to the owner of their hero.
  interface Bot { n: number; machine: string; mirrors: Map<string, ReplicaStore>; waiting: Set<string>; seq: number; sent: Map<number, number>; unacked: Press[]; lat: number[]; owner: string; view: Map<number, EntityState>; lastPos: [number, number]; srcOf: Map<string, string>; ownLast: number; maxOwnGap: number; stale: Map<string, { mirror: ReplicaStore; at: number }>; radius: number }
  // At join, the authority tells each player which sector owns its hero (and where it stands).
  const startOwner = new Map<number, [string, number, number]>();
  for (const h of hosts.values()) for (const hero of h.heroes.values()) startOwner.set(hero.id, [h.id, hero.x, hero.y]);
  const bots: Bot[] = machines.map((machine, n) => {
    const [owner, x, y] = startOwner.get(HERO0 + n)!;
    return { n, machine, mirrors: new Map(), waiting: new Set(), seq: 0, sent: new Map(), unacked: [], lat: [], owner, view: new Map(), lastPos: [x, y], srcOf: new Map(), ownLast: -1, maxOwnGap: 0, stale: new Map(), radius: 8 };
  });
  const srcMachine = (src: string) => hosts.get(src)?.machine;
  for (const b of bots) {
    net.handlers.set(b.machine, (from, m) => {
      // A message for a sector hosted on this machine?
      if (keepSnapshot(m) || routeToHost(b.machine, from, m)) return;
      if (m instanceof Uint8Array) {
        // First byte: which sector's stream it is.
        for (const [s, mirror] of b.mirrors) {
          if (b.waiting.has(s) || srcMachine(s) !== from || hostTag.get(s) !== m[0]) continue;
          mirror.apply(codec.decode(m.subarray(1)));
          const me = mirror.entities.get(HERO0 + b.n);
          if (me) {
            // How long the player went without news from the host of its own hero: a crash shows up here.
            if (b.ownLast >= 0 && crashAt >= 0) b.maxOwnGap = Math.max(b.maxOwnGap, net.now - b.ownLast);
            b.ownLast = net.now;
          }
          if (me) for (const [seq, at] of b.sent) if (seq <= (me.ack as number)) {
            b.lat.push(net.now - at);
            b.sent.delete(seq);
          }
          break;
        }
        return;
      }
      if (m.t === 'owner') {
        const s = m.src as string;
        b.owner = s;
        if (!b.mirrors.has(s) && !b.waiting.has(s) && srcMachine(s)) {
          b.waiting.add(s);
          b.srcOf.set(s, srcMachine(s)!);
          net.send(b.machine, srcMachine(s)!, { t: 'sub', sector: s, x: b.lastPos[0], y: b.lastPos[1] } as Msg, true);
        }
        return;
      }
      if (m.t === 'welcome') {
        const s = m.src as string;
        const mirror = new ReplicaStore();
        mirror.reset(m.fromTick as number);
        b.mirrors.set(s, mirror);
        b.waiting.delete(s);
        b.srcOf.set(s, from); // a standby that took over welcomes its players itself
        const old = b.mirrors.get(s);
        if (old && !b.stale.has(s)) b.stale.set(s, { mirror: old, at: net.now });
        net.send(b.machine, from, { t: 'ready', sector: s, fromTick: m.fromTick } as Msg, true);
      }
    });
  }
  // A one-byte tag per sector so a client knows which stream a packet belongs to.
  const hostTag = new Map<string, number>();
  const tagOf = (s: string) => {
    if (!hostTag.has(s)) hostTag.set(s, (hostTag.size % 250) + 1);
    return hostTag.get(s)!;
  };

  /** A player's budget, split between its sources in proportion to how many heroes each one shows it. */
  /**
   * Splits a player's budget between the hosts it listens to by where the heroes it sees are:
   * a sector's host gets the share of heroes standing in that sector. So a new stream (a sector
   * that just split, or a standby that took over) fills up as fast as the area deserves, even
   * while its own stream is still empty. A retired sector gets the heroes only it still shows.
   */
  const shares = (b: Bot, leaves: ElasticSector[]) => {
    const seen = new Map<number, EntityState>();
    for (const m of [...b.mirrors.values(), ...[...b.stale.values()].map((x) => x.mirror)]) {
      for (const [id, e] of m.entities) if (id >= HERO0) seen.set(id, e);
    }
    const weight = new Map<string, number>();
    for (const [s, m] of b.mirrors) {
      const r = leaves.find((l) => l.id === s);
      let w = 0;
      if (r) {
        for (const e of seen.values()) if ((e.x as number) >= r.x && (e.x as number) < r.x + r.w && (e.y as number) >= r.y && (e.y as number) < r.y + r.h) w++;
      } else {
        for (const id of m.entities.keys()) if (id >= HERO0 && ![...b.mirrors.values()].some((o) => o !== m && o.entities.has(id))) w++;
      }
      weight.set(s, w);
    }
    let total = 0;
    for (const w of weight.values()) total += w;
    return new Map([...weight].map(([s, w]) => [s, Math.max(4, Math.round((BUDGET * w) / Math.max(1, total)))]));
  };
  const merge = (b: Bot) => {
    // Every source's copy of an entity; the one with the latest handoff (hs) wins.
    const v = new Map<number, EntityState>();
    let fresh = -1;
    for (const mirror of b.mirrors.values()) if (mirror.tick > fresh) fresh = mirror.tick;
    for (const mirror of b.mirrors.values()) for (const [id, e] of mirror.entities) {
      if (id < HERO0) {
        if (mirror.tick === fresh) v.set(id, e);
        continue;
      }
      const cur = v.get(id);
      if (cur && ((e.hs as number) ?? 0) <= ((cur.hs as number) ?? 0)) continue;
      v.set(id, e);
    }
    // A stream that is being replaced: only for heroes no live stream shows yet, for at most 1.5 s.
    for (const [s2, st] of b.stale) {
      if (net.now - st.at > 1500) {
        b.stale.delete(s2);
        continue;
      }
      for (const [id, e] of st.mirror.entities) if (id >= HERO0 && !v.has(id)) v.set(id, e);
    }
    b.view = v;
    return v;
  };

  // --- Main loop.
  let tick = 0;
  const crossings: WorldBossReport['crossings'] = [];
  const deathLog: WorldBossReport['deathLog'] = [];
  function crossing(a: Hero, sector: string, recut: boolean): WorldBossReport['crossings'][number] {
    let facing: number | null = null, best = 6;
    for (const h of hosts.values()) {
      if (h.id === sector) continue;
      for (const b of h.heroes.values()) {
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        if (b.dead || d >= best || a.dir[0] * b.dir[0] + a.dir[1] * b.dir[1] >= 0) continue;
        [facing, best] = [b.id, d];
      }
    }
    return { tick, hero: a.id, x: Math.round(a.x), y: Math.round(a.y), facing, recut };
  }
  const frames: Frame[] = [];
  let ownershipErrors = 0, deaths = 0, aoeHits = 0, orphanTicks = 0, crashAt = -1;
  const crashed: { sector: string; machine: string; heroes: number }[] = [];
  const takeovers: { sector: string; afterMs: number }[] = [];
  const affected = new Set<number>();
  const posErr: number[] = [], posErrNear: number[] = [], posErrOwn: number[] = [];
  let maxSeen = 0;
  const near = { checks: 0, missed: 0, crossChecks: 0, crossMissed: 0 };
  const respawned = new Map<number, number>(); // hero → tick it came back
  const endTick = 20 * 150;
  let lootUntil = -1;
  const aoeRng = new Rng(seedFrom(seed, 'aoe'));
  for (; tick < endTick; tick++) {
    net.advance(tick * TICK_MS);
    if (boss.dead && lootUntil < 0) lootUntil = tick + 20 * 12;
    if (lootUntil >= 0 && tick > lootUntil) break;

    // Region authority: re-cut the area every 5 s; new sectors get hosts, old ones hand over.
    if (tick % 100 === 50) relayout();

    // Boss owner: an area attack every 2 s, telegraphed 2 s ahead.
    if (!boss.dead && tick % 40 === 0 && tick > 100) {
      const target = truthHeroes()[aoeRng.int(0, N - 1)];
      if (target) {
        const id = AOE0 + ((tick / 40) % 80);
        const aoe = { x: target.x, y: target.y, r: 5, at: tick + 40 };
        aoes.set(id, aoe);
        for (const h of hosts.values()) net.send(AUTH, h.machine, { t: 'aoe', sector: h.id, id, ...aoe } as Msg, true);
      }
    }
    for (const [id, a] of aoes) if (a.at < tick) aoes.delete(id);

    // Clients: subscribe to the sources around them, decide, send inputs and acks.
    const leaves = layout.sectors();
    for (const b of bots) {
      // A sector whose host changed (a standby took over): drop the old stream and subscribe again.
      for (const [s2, mach] of b.srcOf) if (srcMachine(s2) !== mach) {
        // Keep showing what it had until the new host's stream arrives: heroes freeze, they do not vanish.
        const old = b.mirrors.get(s2);
        if (old) b.stale.set(s2, { mirror: old, at: net.now });
        b.mirrors.delete(s2);
        b.waiting.delete(s2);
        b.srcOf.delete(s2);
        const now2 = srcMachine(s2);
        if (now2) {
          b.waiting.add(s2);
          b.srcOf.set(s2, now2);
          net.send(b.machine, now2, { t: 'sub', sector: s2, x: b.lastPos[0], y: b.lastPos[1] } as Msg, true);
        }
      }
      // My own hero: the copy with the latest handoff among my sources.
      let me: EntityState | undefined, owner = '', best = -1;
      for (const [s, mirror] of b.mirrors) {
        const e = mirror.entities.get(HERO0 + b.n);
        if (e && (e.hs as number) > best) [me, owner, best] = [e, s, e.hs as number];
      }
      if (owner) b.owner = owner;
      // Boss, area attacks and chests: relayed by every host, take them from the freshest stream.
      const v = new Map<number, EntityState>();
      let fresh = -1;
      for (const mirror of b.mirrors.values()) if (mirror.tick > fresh) fresh = mirror.tick;
      for (const mirror of b.mirrors.values()) if (mirror.tick === fresh) for (const [id, e] of mirror.entities) if (id < HERO0) v.set(id, e);
      if (me) b.lastPos = [me.x as number, me.y as number];
      const pos = b.lastPos;
      if (tick % SUB_EVERY === b.n % SUB_EVERY) {
        const want = new Set([...leaves.filter((s) => pos[0] + AOI > s.x && pos[0] - AOI < s.x + s.w && pos[1] + AOI > s.y && pos[1] - AOI < s.y + s.h).map((s) => s.id)]);
        if (b.owner) want.add(b.owner); // wherever my hero is, I follow it
        // Retiring hosts still own heroes for a moment: keep listening to them.
        for (const s of b.mirrors.keys()) if (hosts.get(s)?.retired && (hosts.get(s)!.heroes.size || hosts.get(s)!.fading.size)) want.add(s);
        for (const s of want) if (!b.mirrors.has(s) && !b.waiting.has(s)) {
          const mach = srcMachine(s);
          if (!mach) continue;
          b.waiting.add(s);
          b.srcOf.set(s, mach);
          net.send(b.machine, mach, { t: 'sub', sector: s, x: b.lastPos[0], y: b.lastPos[1] } as Msg, true);
        }
        for (const s of [...b.mirrors.keys()]) if (!want.has(s)) {
          const mach = srcMachine(s);
          b.mirrors.delete(s);
          if (mach) net.send(b.machine, mach, { t: 'unsub', sector: s } as Msg, true);
        }
      }
      const ack = (me?.ack as number) ?? -1;
      b.unacked = b.unacked.filter((p) => p.seq > ack);
      if (tick % 4 === b.n % 4 && me && (me.hp as number) > 0) {
        // Decide: dodge telegraphed attacks, pick up a chest, or close in and attack.
        let dx = CX - pos[0], dy = CY - pos[1];
        const dist = Math.hypot(dx, dy);
        const range = b.n % 3 === 0 ? 9 : 3;
        let claim: number | undefined;
        const chestsSeen = [...v].filter(([id, e]) => id >= CHEST0 && id < HERO0 && e.k === 'chest');
        const near = chestsSeen.map(([id, e]) => [id, Math.hypot((e.x as number) - pos[0], (e.y as number) - pos[1])] as const).sort((a, c) => a[1] - c[1])[0];
        if (near && near[1] < 25) {
          const c = v.get(near[0])!;
          [dx, dy] = [(c.x as number) - pos[0], (c.y as number) - pos[1]];
          if (near[1] < 1.5) claim = near[0];
        } else if (dist < range) [dx, dy] = [0, 0];
        for (const [id, e] of v) if (id >= AOE0 && id < CHEST0 && e.k === 'aoe') {
          const ax = pos[0] - (e.x as number), ay = pos[1] - (e.y as number), d = Math.hypot(ax, ay);
          if (d < (e.r as number) + 1) [dx, dy] = d > 0.01 ? [ax, ay] : [1, 0]; // run out of the circle
        }
        const l = Math.hypot(dx, dy) || 1;
        const p: Press = { seq: ++b.seq, dx: dx / l, dy: dy / l, attack: dist <= range + 0.5, ...(claim !== undefined ? { claim } : {}) };
        b.unacked.push(p);
        b.sent.set(p.seq, net.now);
      }
      if (b.owner && b.unacked.length) {
        const mach = srcMachine(b.owner);
        if (mach) net.send(b.machine, mach, { t: 'in', sector: b.owner, hero: HERO0 + b.n, presses: b.unacked.slice(-3) } as Msg);
      }
      // One vision radius for all the hosts around: grow it while few heroes are in view, shrink it
      // in a dense crowd (with a gap between both, so the set of heroes does not churn).
      const heroes = new Set<number>(); // unique: a hero changing sector is in two streams for a moment
      for (const m of b.mirrors.values()) for (const id of m.entities.keys()) if (id >= HERO0) heroes.add(id);
      const shown = heroes.size;
      if (shown < 3 * BUDGET && b.radius < AOI) b.radius++;
      else if (shown > 6 * BUDGET && b.radius > 4) b.radius--;
      const budget = shares(b, leaves);
      for (const [s, mirror] of b.mirrors) {
        const mach = srcMachine(s);
        if (mach) net.send(b.machine, mach, { t: 'ack', sector: s, ack: mirror.tick, x: pos[0], y: pos[1], budget: budget.get(s)!, radius: b.radius } as Msg);
      }
    }

    // Hosts: simulate owned heroes, hand over at borders, report damage, replicate.
    // Crash two hosts mid-fight (the busiest operator node and the busiest player host).
    if (o.crashHosts && crashAt < 0 && boss.hp < boss.max * 0.5) {
      crashAt = tick;
      const live = [...hosts.values()].filter((h) => !h.retired);
      const busiest = (list: SectorHost[]) => list.sort((a, c) => c.heroes.size - a.heroes.size)[0];
      for (const h of [busiest(live.filter((x) => x.machine.startsWith('cloud'))), busiest(live.filter((x) => !x.machine.startsWith('cloud')))]) {
        if (!h) continue;
        net.dead.add(h.machine);
        crashed.push({ sector: h.id, machine: h.machine, heroes: h.heroes.size });
        for (const id of h.heroes.keys()) affected.add(id - HERO0);
      }
    }
    // Standbys: a sector whose snapshots stopped for 500 ms is taken over from the latest one.
    for (const h of [...hosts.values()]) {
      const snap = standbyStore.get(h.id);
      if (!snap || snap.inc !== h.incarnation || tick - snap.at <= 10 || net.dead.has(h.standby) || !net.dead.has(h.machine)) continue;
      const nh: SectorHost = new SectorHost(h.id, h.standby, h.area, (to, msg) => handoffMsg(nh)(to, msg));
      nh.retired = h.retired;
      for (const hero of snap.heroes) nh.heroes.set(hero.id, { ...hero, hs: hero.hs + 1 });
      hosts.set(h.id, nh);
      nh.handoff.load(snap.handoff); // handoffs in flight resume with the same sequence
      nh.standby = pickStandby(h.area, truthHeroes(), nh.machine);
      standbyStore.delete(h.id);
      takeovers.push({ sector: h.id, afterMs: (tick - crashAt) * TICK_MS });
      // Its players do not have to find it: it welcomes every subscriber of the crashed host at once.
      for (const c of snap.subs) {
        nh.subs.add(c);
        net.send(nh.machine, c, { t: 'welcome', src: nh.id, fromTick: nh.rep.welcome(c, tick + 1) }, true);
      }
    }
    const owners = new Map<number, number>();
    for (const h of [...hosts.values()]) {
      if (net.dead.has(h.machine)) continue; // crashed: its heroes have no owner until the standby takes over
      h.handoff.tick(tick);
      let dmg = 0;
      for (const hero of h.heroes.values()) {
        if (h.handoff.isLeaving(hero.id)) continue;
        owners.set(hero.id, (owners.get(hero.id) ?? 0) + 1);
        const presses = (h.inbox.get(hero.id) ?? []).sort((a, c) => a.seq - c.seq);
        for (const p of presses) {
          if (p.seq <= hero.ack) continue;
          hero.ack = p.seq;
          hero.dir = [Math.max(-1, Math.min(1, p.dx)) || 0, Math.max(-1, Math.min(1, p.dy)) || 0];
          if (p.claim !== undefined) {
            const c = chests.get(p.claim);
            // The host checks the claim against the authoritative position before forwarding it.
            if (c && Math.hypot(c.x - hero.x, c.y - hero.y) < 2) net.send(h.machine, AUTH, { t: 'claim', chest: p.claim, hero: hero.id }, true);
          }
          if (p.attack && hero.dead === 0 && hero.gcd <= tick && !boss.dead && Math.hypot(hero.x - CX, hero.y - CY) <= (hero.ranged ? 10 : 4)) {
            hero.gcd = tick + 20;
            const d = (hero.ranged ? 25 : 40) + rng.int(0, 15);
            hero.dmg += d;
            dmg += d;
          }
        }
        h.inbox.delete(hero.id);
        if (hero.dead > 0) {
          if (tick >= hero.dead) {
            const [x, y] = spawnAt(hero.id - HERO0);
            Object.assign(hero, { x, y, hp: 1000, dead: 0 });
            respawned.set(hero.id, tick);
          }
          continue;
        }
        const l = Math.hypot(hero.dir[0], hero.dir[1]);
        if (l > 0) {
          hero.x = Math.max(0, Math.min(W - 0.01, hero.x + (hero.dir[0] / l) * SPEED));
          hero.y = Math.max(0, Math.min(W - 0.01, hero.y + (hero.dir[1] / l) * SPEED));
        }
        for (const a of aoes.values()) if (a.at === tick && Math.hypot(hero.x - a.x, hero.y - a.y) < a.r) {
          hero.hp -= 600;
          aoeHits++;
          if (hero.hp <= 0) {
            hero.hp = 0;
            hero.dead = tick + 160; // back in 8 s at the edge, running in again
            deaths++;
            if (deathLog.length < 20) deathLog.push({ tick, hero: hero.id, x: Math.round(hero.x), y: Math.round(hero.y) });
          }
        }
      }
      if (dmg) net.send(h.machine, AUTH, { t: 'dmg', inc: h.incarnation, seq: h.dmgSeq++, dmg }, true);
      // The warm standby gets everything it needs to take over: heroes and handoffs in flight.
      if (h.standby) net.send(h.machine, h.standby, { t: 'snap', sector: h.id, inc: h.incarnation, tick, heroes: [...h.heroes.values()].map((x) => ({ ...x, dir: [...x.dir] })), handoff: h.handoff.save(), subs: [...h.subs] } as Msg, true);
      // Border crossing (sticky by 2 tiles), or the whole sector when it was retired.
      for (const hero of [...h.heroes.values()]) {
        if (h.handoff.isLeaving(hero.id)) continue;
        const to = layout.ownerOf(h.retired ? undefined : h.id, hero.x, hero.y, 2);
        if (to === h.id || !hosts.has(to)) continue;
        h.handoff.release(hero.id, to, tick, { ...hero }, h.inbox.get(hero.id) ?? []);
        h.ghosts.set(hero.id, hero);
      }
    }
    for (const id of owners.keys()) if (owners.get(id)! > 1) ownershipErrors++;
    const owned = owners.size + [...hosts.values()].filter((h) => !net.dead.has(h.machine)).reduce((n, h) => n + [...h.heroes.keys()].filter((id) => h.handoff.isLeaving(id) && !owners.has(id)).length, 0);
    if (owned < N) {
      // While a crashed host waits for its standby, its heroes have no owner: that is the freeze, not an error.
      if ([...hosts.values()].some((h) => net.dead.has(h.machine))) orphanTicks++;
      else ownershipErrors++;
    }
    for (const [id, h] of hosts) if (h.retired && !h.heroes.size && !h.fading.size && !h.subs.size) hosts.delete(id);

    // Replicate every tick (20 Hz): each source sends what it owns (heroes, or boss/aoes/chests).
    {
      for (const h of hosts.values()) {
        const tag = tagOf(h.id);
        // Interest: in a dense crowd, the nearest heroes (a grid, rings outward) rather than everything in range.
        const states = new Map<number, EntityState>();
        const grid = new AOIGrid({ cellSize: 2 });
        for (const [id, f] of h.fading) if (tick > f.until) h.fading.delete(id);
        for (const x of [...h.heroes.values(), ...[...h.fading.values()].map((f) => f.hero)]) {
          states.set(x.id, { k: 'hero', x: x.x, y: x.y, hp: x.hp, ack: x.ack, hs: x.hs });
          grid.set(x.id, x.x, x.y);
        }
        for (const c of h.subs) {
          const at = h.clientPos.get(c);
          const mine = HERO0 + Number(c.slice(1));
          const visible: (readonly [number, EntityState, number])[] = h.world.entities.map(([id, e]) => [id, e, 0] as const);
          const ids = at ? [...grid.within(at[0], at[1], h.radius.get(c) ?? 8)] : [];
          if (states.has(mine) && !ids.includes(mine)) ids.push(mine);
          for (const id of ids) {
            const e = states.get(id)!;
            // Distance drives the priority; the player's own hero always goes first (its ack is the player's latency).
            visible.push([id, e, id === mine || !at ? -0.999 : Math.hypot((e.x as number) - at[0], (e.y as number) - at[1])]);
          }
          const pkt = h.rep.build(c, tick, visible, h.budget.get(c) ?? BUDGET);
          if (pkt) net.send(h.machine, c, framed(tag, codec.encode(pkt)));
        }
      }
      // The boss owner talks to the sector hosts only (tens of messages), and they relay to their players.
      const world: [number, EntityState][] = [[BOSS, { k: 'boss', x: CX, y: CY, hp: boss.hp, r: boss.max }]];
      for (const [id, a] of aoes) world.push([id, { k: 'aoe', x: a.x, y: a.y, r: a.r }]);
      for (const [id, c] of chests) if (c.owner === null) world.push([id, { k: 'chest', x: c.x, y: c.y }]);
      for (const h of hosts.values()) net.send(AUTH, h.machine, { t: 'world', sector: h.id, tick, entities: world } as Msg);
    }

    // Position error: what a sample of players sees vs the truth, for heroes in view.
    if (tick % 20 === 0 && tick > 100) {
      const truth = new Map(truthHeroes().map((h) => [h.id, h]));
      const sectorOf = new Map<number, string>();
      for (const h of hosts.values()) if (!net.dead.has(h.machine)) for (const id of h.heroes.keys()) sectorOf.set(id, h.id);
      const grid = new AOIGrid({ cellSize: 6 });
      for (const t of truth.values()) if (!t.dead) grid.set(t.id, t.x, t.y);
      for (let i = 0; i < 40; i++) {
        const b = bots[(i * 97 + tick) % N]!;
        const view = merge(b);
        // Players close to each other see each other, also across a border.
        const me = truth.get(HERO0 + b.n);
        if (me && !me.dead) for (const id of grid.within(me.x, me.y, 6)) {
          if (id === me.id || tick - (respawned.get(id) ?? -1e9) < 40) continue;
          const cross = sectorOf.get(id) !== sectorOf.get(me.id);
          near.checks++;
          if (cross) near.crossChecks++;
          if (!view.has(id)) {
            near.missed++;
            if (cross) near.crossMissed++;
          }
        }
        for (const [id, e] of view) {
          if (id < HERO0) continue;
          const t = truth.get(id);
          if (!t || t.dead) continue;
          const err = Math.hypot((e.x as number) - t.x, (e.y as number) - t.y);
          posErr.push(err);
          if (id === HERO0 + b.n) posErrOwn.push(err);
          else if (me && Math.hypot(me.x - t.x, me.y - t.y) < 5) posErrNear.push(err);
          // Interest management is also anti-maphack: nothing beyond the area of interest may arrive.
          const mine = b.view.get(HERO0 + b.n);
          if (mine && id !== HERO0 + b.n) maxSeen = Math.max(maxSeen, Math.abs((e.x as number) - (mine.x as number)), Math.abs((e.y as number) - (mine.y as number)));
        }
      }
    }

    if (o.frames?.includes(tick) || (boss.killTick >= 0 && o.framesAfterKill?.includes(tick - boss.killTick)) || (crashAt >= 0 && o.framesAfterCrash?.includes(tick - crashAt))) {
      for (const n of o.watch ?? [0, 1, 2]) merge(bots[n]!);
      frames.push({ tick, svg: renderFrame(tick, truthHeroes(), [...aoes], [...chests], boss, layout.sectors(), hosts, (o.watch ?? [0, 1, 2]).map((n) => bots[n]!), AOI, o.focus) });
    }
  }

  // --- Loot: personal gold for everyone who did damage; chests for whoever picked them up.
  const heroes = truthHeroes();
  const result = boss.dead ? 'victory' as const : 'timeout' as const;
  let hubMismatches = 0;
  if (o.hub !== false && boss.dead) {
    const ADMIN = 'admin-token-worldboss-0123456789ab';
    const hub = createHub({ secret: 's'.repeat(40), adminToken: ADMIN, bcryptCost: 4, ratePerMinute: 1e9 });
    const client = () => new HubClient({ url: 'http://hub', fetch: (i, init) => hub.fetch(new Request(i, init)) });
    const accounts: string[] = [];
    const cs: HubClient[] = [];
    for (let n = 0; n < N; n++) {
      const c = client();
      accounts.push((await c.register(`wb${n}@test.dev`, 'a-good-password')).account.id);
      cs.push(c);
    }
    const judges: { c: HubClient; k: KeyPair }[] = [];
    for (let j = 0; j < 3; j++) {
      const c = client();
      await c.register(`judge${j}@test.dev`, 'a-good-password');
      const k = generateKeyPair();
      await c.registerKey(k.secretKey, k.publicKey);
      await c.call('POST', '/admin/trust', { key: k.publicKey, trusted: true }, { 'x-admin-token': ADMIN });
      judges.push({ c, k });
    }
    const loot = distributeLoot({
      id: `wb:${instance}:${boss.killTick}`, // unique per boss instance: item uids come from it
      seed: seedFrom(seed, 'boss', boss.killTick),
      participants: heroes.map((h) => ({ id: accounts[h.id - HERO0]!, contribution: h.dmg })),
      personal: DropTableSchema.parse([{ item: 'gold', chance: 10000, min: 20, max: 60 }]),
      minShareBp: 1,
    });
    const awards = [...loot.awards];
    for (const c of chests.values()) if (c.owner !== null) awards.push({ player: accounts[c.owner - HERO0]!, item: 'chest', qty: 1, uid: c.uid, from: 'shared' });
    const receipts: Receipt[] = lootGrants({ awards }, { currencies: ['gold'], kindOf: (i) => `wb.${i}` })
      .map((g) => ({ kind: 'grant', player: g.player, data: g.data, sector: 0, tick: boss.killTick, checkpoint: `wb:${seed}:${boss.killTick}`, value: 10 }));
    for (let i = 0; i < receipts.length; i += 500) {
      const batch = receipts.slice(i, i + 500);
      const keys = judges.map((j) => j.k.publicKey);
      await judges[0]!.c.submitBatch({ receipts: batch, members: keys, signatures: judges.map((j) => signBatch(j.k.secretKey, j.k.publicKey, batch)) });
    }
    for (let n = 0; n < N; n++) {
      const a = await cs[n]!.assets();
      const exp = awards.filter((x) => x.player === accounts[n]);
      const gold = exp.filter((x) => x.item === 'gold').reduce((s, x) => s + x.qty, 0);
      if ((a.balances.gold ?? 0) !== gold || a.items.length !== exp.filter((x) => x.item === 'chest').length) hubMismatches++;
    }
  }

  const seconds = (tick * TICK_MS) / 1000;
  const pct = (l: number[], q: number) => (l.length ? [...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * q))]! : NaN);
  // Players that are not hosts (a host also receives its players' inputs).
  const downs = bots.filter((b) => !machineBusy.has(b.machine)).map((b) => ((net.down.get(b.machine) ?? 0) * 8) / 1000 / seconds);
  const hostMachines = new Set([...machineBusy]);
  let busiest = { max: 0, machine: '', profile: '' };
  for (const m of hostMachines) {
    if (m.startsWith('cloud')) continue; // operator nodes are reported apart
    const k = ((net.up.get(m) ?? 0) * 8) / 1000 / seconds;
    if (k > busiest.max) busiest = { max: Math.round(k), machine: m, profile: profileOf.get(m)!.name };
  }
  return {
    players: N,
    result,
    seconds,
    sectors: { max: Math.max(...[layout.sectors().length]), final: layout.sectors().length, maxLoad: Math.max(...layout.sectors().map((s) => s.load)) },
    handoffs,
    ownershipErrors,
    bossDamage,
    lateDamage,
    heroDamage: heroes.reduce((n, h) => n + h.dmg, 0),
    bossInPerTick: Math.round((bossIn / tick) * 10) / 10,
    latency: PROFILES.map((p) => {
      const l = bots.filter((b) => profileOf.get(b.machine) === p).flatMap((b) => b.lat);
      return { profile: p.name, p50: pct(l, 0.5), p95: pct(l, 0.95), players: bots.filter((b) => profileOf.get(b.machine) === p).length };
    }),
    downKbps: { p50: Math.round(pct(downs, 0.5)), max: Math.round(Math.max(...downs)) },
    hostUpKbps: busiest,
    positionError: {
      mean: Math.round((posErr.reduce((a, b) => a + b, 0) / Math.max(1, posErr.length)) * 100) / 100,
      p95: Math.round(pct(posErr, 0.95) * 100) / 100,
      nearMean: Math.round((posErrNear.reduce((a, b) => a + b, 0) / Math.max(1, posErrNear.length)) * 100) / 100,
      nearP95: Math.round(pct(posErrNear, 0.95) * 100) / 100,
      ownMean: Math.round((posErrOwn.reduce((a, x) => a + x, 0) / Math.max(1, posErrOwn.length)) * 100) / 100,
      ownP95: Math.round(pct(posErrOwn, 0.95) * 100) / 100,
    },
    aoeHits,
    crash: crashAt < 0 ? null : {
      hosts: crashed,
      takeovers,
      orphanMs: orphanTicks * TICK_MS,
      affectedPlayers: affected.size,
      affectedFreezeMs: Math.max(0, ...[...affected].map((n) => bots[n]!.maxOwnGap)),
      othersFreezeMs: Math.max(0, ...bots.filter((b) => !affected.has(b.n) && !machineBusy.has(b.machine)).map((b) => b.maxOwnGap)),
    },
    farthestSeen: Math.round(maxSeen * 10) / 10,
    near,
    crossings,
    deathLog,
    aoi: AOI,
    chests: { dropped: chests.size, claimed: [...chests.values()].filter((c) => c.owner !== null).length, doubleClaims },
    hubMismatches,
    deaths,
    frames,
  };
}

// ------------------------------------------------------------------ rendering

function renderFrame(
  tick: number, heroes: Hero[], aoes: [number, { x: number; y: number; r: number; at: number }][],
  chests: [number, { x: number; y: number; owner: number | null }][], boss: { hp: number; max: number },
  sectors: ElasticSector[], hosts: Map<string, SectorHost>, watch: { n: number; view: Map<number, EntityState> }[], AOI: number,
  focus = { x: CX, y: CY, size: 70 },
): string {
  const VIEW = focus.size, S = Math.max(1, Math.round(420 / VIEW)), x0 = focus.x - VIEW / 2, y0 = focus.y - VIEW / 2, PW = VIEW * S;
  const panel = (title: string, ox: number, draw: () => string) =>
    `<g transform="translate(${ox},30)"><rect width="${PW}" height="${PW}" fill="#10141c"/><text x="6" y="-10" fill="#e8e8e8" font-size="15" font-family="sans-serif">${title}</text>` +
    `<clipPath id="c${ox}"><rect width="${PW}" height="${PW}"/></clipPath><g clip-path="url(#c${ox})">${draw()}</g></g>`;
  const dot = Math.max(2.2, S * 0.4).toFixed(1); // hero size: grows when zoomed in
  const tx = (x: number) => ((x - x0) * S).toFixed(1), ty = (y: number) => ((y - y0) * S).toFixed(1);
  const sectorLines = () => sectors.map((s) => `<rect x="${tx(s.x)}" y="${ty(s.y)}" width="${s.w * S}" height="${s.h * S}" fill="none" stroke="#2c3a52" stroke-width="1"/>`).join('');
  const bossDraw = (hp: number, max: number) => `<circle cx="${tx(CX)}" cy="${ty(CY)}" r="${2 * S}" fill="#c0392b"/><rect x="${tx(CX - 6)}" y="${ty(CY - 4)}" width="${12 * S}" height="5" fill="#333"/><rect x="${tx(CX - 6)}" y="${ty(CY - 4)}" width="${(12 * S * hp) / Math.max(1, max)}" height="5" fill="#e74c3c"/>`;
  const color = (id: number) => `hsl(${(id * 47) % 360},70%,60%)`;
  const truth = () => {
    let s = sectorLines();
    for (const [, a] of aoes) s += `<circle cx="${tx(a.x)}" cy="${ty(a.y)}" r="${a.r * S}" fill="rgba(255,140,0,0.25)" stroke="#ff8c00"/>`;
    for (const [, c] of chests) if (c.owner === null) s += `<rect x="${tx(c.x - 0.6)}" y="${ty(c.y - 0.6)}" width="${1.2 * S}" height="${1.2 * S}" fill="#f1c40f"/>`;
    s += bossDraw(boss.hp, boss.max);
    for (const h of heroes) if (!h.dead) s += `<circle cx="${tx(h.x)}" cy="${ty(h.y)}" r="${dot}" fill="${color(h.id)}"/>`;
    for (const w of watch) {
      const h = heroes.find((x) => x.id === HERO0 + w.n);
      if (h) s += `<circle cx="${tx(h.x)}" cy="${ty(h.y)}" r="7" fill="none" stroke="#fff" stroke-width="2"/><rect x="${tx(h.x - AOI)}" y="${ty(h.y - AOI)}" width="${2 * AOI * S}" height="${2 * AOI * S}" fill="none" stroke="#ffffff55" stroke-dasharray="4 4"/>`;
    }
    return s;
  };
  const seen = (w: { n: number; view: Map<number, EntityState> }) => () => {
    let s = sectorLines();
    const me = w.view.get(HERO0 + w.n);
    for (const [id, e] of w.view) {
      if (e.k === 'aoe') s += `<circle cx="${tx(e.x as number)}" cy="${ty(e.y as number)}" r="${(e.r as number) * S}" fill="rgba(255,140,0,0.25)" stroke="#ff8c00"/>`;
      else if (e.k === 'chest') s += `<rect x="${tx((e.x as number) - 0.6)}" y="${ty((e.y as number) - 0.6)}" width="${1.2 * S}" height="${1.2 * S}" fill="#f1c40f"/>`;
      else if (e.k === 'boss') s += bossDraw(e.hp as number, e.r as number);
      else if (e.k === 'hero' && (e.hp as number) > 0) s += `<circle cx="${tx(e.x as number)}" cy="${ty(e.y as number)}" r="${dot}" fill="${color(id)}"/>`;
    }
    // This player's area of interest: it only receives what is inside the square, so a hero at the
    // edge of one player's square shows on that screen and not on the others.
    if (me) s += `<circle cx="${tx(me.x as number)}" cy="${ty(me.y as number)}" r="7" fill="none" stroke="#fff" stroke-width="2"/><rect x="${tx((me.x as number) - AOI)}" y="${ty((me.y as number) - AOI)}" width="${2 * AOI * S}" height="${2 * AOI * S}" fill="none" stroke="#ffffff55" stroke-dasharray="4 4"/>`;
    for (const o of watch) {
      const e = o.n !== w.n ? w.view.get(HERO0 + o.n) : undefined;
      if (e) s += `<circle cx="${tx(e.x as number)}" cy="${ty(e.y as number)}" r="7" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="3 3"/>`;
    }
    return s;
  };
  const panels = [panel(`Truth · tick ${tick} · ${heroes.filter((h) => !h.dead).length} heroes · ${sectors.length} sectors`, 10, truth), ...watch.map((w, i) => panel(`What player p${w.n} sees (${w.view.size} entities)`, 10 + (i + 1) * (PW + 14), seen(w)))];
  void hosts;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${10 + (watch.length + 1) * (PW + 14)}" height="${PW + 40}"><rect width="100%" height="100%" fill="#0b0e14"/>${panels.join('')}</svg>`;
}
