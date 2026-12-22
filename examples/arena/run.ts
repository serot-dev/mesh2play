// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * An arena with no rooms: players in one open world, each seeing 150 units around it. Every player
 * links only with the players near it (Voronoi areas), gets those it looks at at full rate and the
 * rest less often, and each shot is checked by its target against where the target was when the
 * shooter saw it. The hub is real (in memory); the network is simulated: 60 ± 20 ms, 2 % of the
 * fast messages lost, a link open 300 ms after it is asked for when a player linked to both passes
 * its signals on, 1.5 s when they go through the hub. With `crowd`, everyone is packed in
 * a small square: each player sees only its nearest 16 (and whoever it shoots or is shot by). With
 * `fog`, a fighter is seen only within 80 units (`visibleTo`): its states go to nobody further. With
 * `boss`, the crowd also fights a boss kept by a committee of the eight players guarding its lair
 * (`World.shared` with `crowd`): its state goes to everyone down two trees rooted at the committee's
 * leader, each player's hits come up them, counted once; halfway, the leader crashes and another
 * takes the trees over.
 *
 * Run: npx tsx examples/arena/run.ts [players] [crowd|fog|boss]
 * (every player runs in this one process: past 1000, give Node about 5 GB with
 * NODE_OPTIONS=--max-old-space-size=5200).
 */
import { Rng } from '@mesh2play/core';
import { createHub, withClientIp } from '@mesh2play/hub';
import { publicKeyOf } from '@mesh2play/trust';
import { Mesh2Play, joinWorld, own, type Connect, type GameLinks, type Viewer, type World } from 'mesh2play';

const PLAYERS = Number(process.argv[2] ?? 60);
const BOSS = process.argv[3] === 'boss';
const CROWD = process.argv[3] === 'crowd' || BOSS;
/** In a fog, a fighter is seen within 80 units only. */
const FOG = process.argv[3] === 'fog' ? 80 : undefined;
/**
 * The map grows with the players: as crowded with 60 as with 600. A crowd: everyone in 400 × 400; a
 * boss's crowd past 500, as dense as 500 there.
 */
const SIZE = CROWD ? (BOSS && PLAYERS > 500 ? Math.round(400 * Math.sqrt(PLAYERS / 500)) : 400) : Math.round(Math.sqrt(PLAYERS / 60) * 1500);
const SIGHT = 150;
const SECONDS = Number(process.env.ARENA_SECONDS ?? 20);

type Fighter = { x: number; y: number; hp: number };
type Move = { dx: number; dy: number; to?: [number, number] };
const stats = { shots: 0, fair: 0, naive: 0 };

/** A fighter: walks; a shot lands if it was within 4 units of where the fighter was when the shooter saw it. */
const fighter = own<Fighter, Move>({
  idle: { dx: 0, dy: 0 },
  spawn: () => ({ x: 0, y: 0, hp: 100 }),
  step: (f, m) => {
    const [x, y] = m.to ?? [f.x + m.dx, f.y + m.dy];
    return { ...f, x: Math.min(SIZE, Math.max(0, x)), y: Math.min(SIZE, Math.max(0, y)) };
  },
  position: (f) => f,
  far: (f) => ({ hp: f.hp }), // what players far in a crowd see of it
  // In a fog: seen only within 80 of where the viewer may be (its rough place, and 0.2 s of walking at 90 a second).
  ...(FOG ? { visibleTo: (f: Fighter, v: Viewer) => !!v.place && Math.hypot(f.x - v.place.x, f.y - v.place.y) <= FOG + v.spread + 18 } : {}),
  affect: (f, a, ctx) => {
    const aim = a.data as { x: number; y: number };
    const then = a.seen === undefined ? undefined : ctx.at(a.seen);
    const near = (s: Fighter | undefined) => !!s && Math.hypot(s.x - aim.x, s.y - aim.y) <= 4;
    stats.shots++;
    if (near(f)) stats.naive++; // what checking against where it is now would say
    if (!near(then)) return f;
    stats.fair++;
    return { ...f, hp: f.hp > 10 ? f.hp - 10 : 100 };
  },
});

// ---------- the network: a test bench, the same contract as the real one (WebRTC + Weave) ----------

type Member = { scene: string; asks: Map<string, number>; held: Map<string, number>; msg: Set<(f: string, m: unknown) => void>; status: Set<(p: string, s: 'open' | 'closed') => void> };
const net = {
  t: 0,
  rng: new Rng(42),
  members: new Map<string, Member>(),
  queue: [] as { at: number; from: string; to: string; msg: unknown }[],
  sent: 0,
  /** Packets: the messages one player sends another in one frame go together (`PeerLinks` packs them). */
  packets: 0,
  /** Messages of the boss's trees their root (the committee's leader) gets. */
  toBoss: 0,
  inFrame: new Set<string>(),
  /** Per pair: how long its link takes to open (signalled through a player linked to both, or the hub). */
  delays: new Map<string, number>(),
  throughMesh: 0,
  throughHub: 0,
  linked(a: string, b: string): boolean {
    const A = this.members.get(a), B = this.members.get(b);
    if (!A || !B || A.scene !== 'w' || B.scene !== 'w') return false;
    const since = Math.min(A.asks.get(b) ?? Infinity, B.asks.get(a) ?? Infinity, A.held.get(b) ?? Infinity, B.held.get(a) ?? Infinity);
    return this.t - since >= (this.delays.get(a < b ? `${a}|${b}` : `${b}|${a}`) ?? 300);
  },
  /** A link asked for: through the mesh if a player is linked to both now, else through the hub. */
  ask(a: string, b: string): void {
    const pair = a < b ? `${a}|${b}` : `${b}|${a}`;
    const A = this.members.get(a)!, B = this.members.get(b);
    if (A.asks.has(b) || B?.asks.has(a) || A.held.has(b) || B?.held.has(a)) return; // asked already, by either
    const carrier = [...A.asks.keys(), ...A.held.keys()].some((c) => c !== b && this.linked(a, c) && this.linked(c, b));
    if (carrier) this.throughMesh++;
    else this.throughHub++;
    this.delays.set(pair, carrier ? 300 : 1500);
  },
  deliver(): void {
    const due = this.queue.filter((m) => m.at <= this.t).sort((a, b) => a.at - b.at);
    this.queue = this.queue.filter((m) => m.at > this.t);
    for (const m of due) for (const fn of this.members.get(m.to)?.msg ?? []) fn(m.from, m.msg);
  },
};
const connect: Connect = async ({ me }) => {
  const self: Member = { scene: '', asks: new Map(), held: new Map(), msg: new Set(), status: new Set() };
  net.members.set(me, self);
  const links: GameLinks = {
    send(to, msg, o) {
      if (!net.linked(me, to)) return false;
      net.sent++;
      if (BOSS && to === bossRoot && (msg as { t?: unknown }).t === 'm2p.t') net.toBoss++;
      const pk = `${me}>${to}|${o?.reliable === false ? 'u' : 'r'}`;
      if (!net.inFrame.has(pk)) {
        net.inFrame.add(pk);
        net.packets++;
      }
      if (FOG) fogged(me, to, msg);
      if (o?.reliable === false && net.rng.float() < 0.02) return true;
      net.queue.push({ at: net.t + 60 + (net.rng.float() * 2 - 1) * 20, from: me, to, msg: structuredClone(msg) });
      return true;
    },
    broadcast: () => 0, // no rooms here
    onMessage: (fn) => (self.msg.add(fn), () => self.msg.delete(fn)),
    onStatus: (fn) => (self.status.add(fn), () => self.status.delete(fn)),
    get peers() {
      return [...self.asks.keys()];
    },
    route: (peer) => (net.linked(me, peer) ? 'direct' : 'connecting'),
    enter: async (scene) => void (self.scene = scene === 'world' ? 'w' : ''),
    get contacts() {
      return [...net.members].filter(([id, m]) => id !== me && m.scene === 'w').map(([id]) => id).slice(0, 16);
    },
    connect: (peer) => {
      if (self.asks.has(peer)) return;
      net.ask(me, peer);
      self.asks.set(peer, net.t);
    },
    release: (peer) => void self.asks.delete(peer),
    hold: (peer) => {
      if (self.held.has(peer)) return;
      net.ask(me, peer);
      self.held.set(peer, net.t);
    },
    unhold: (peer) => void self.held.delete(peer),
    close: () => void net.members.delete(me),
  };
  return links;
};

// ---------- the players ----------

// The same run every time for the same seed (ARENA_SEED): the hub's clock is the simulated one, and
// each player's device key comes from the seed, so a fault seen once can be seen again.
const SEED = Number(process.env.ARENA_SEED ?? 1);
const hub = createHub({ secret: 'arena-example-secret-0123456789abcdefgh', bcryptCost: 4, ratePerMinute: 1e6, guests: { perIpPerHour: 1e4 }, now: () => Date.UTC(2026, 0, 1) + net.t });
const keys = new Rng(SEED);
/** A device key from the seed, in a store of its own (the session reads it as this device's key). */
function seededStore() {
  const secretKey = [...Array(32)].map(() => keys.int(0, 255).toString(16).padStart(2, '0')).join('');
  const m = new Map<string, string>([['m2p.device', JSON.stringify({ secretKey, publicKey: publicKeyOf(secretKey) })]]);
  return { get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => void m.set(k, v), remove: async (k: string) => void m.delete(k) };
}
const fetch = ((i: RequestInfo | URL, init?: RequestInit) => hub.fetch(withClientIp(new Request(i, init), '127.0.0.1'))) as typeof globalThis.fetch;
const worlds: World[] = [];
const byId = new Map<string, World>();
let bossRoot = '';
const rng = new Rng(7);
const lair = () => SIZE / 2;
for (let i = 0; i < PLAYERS; i++) {
  const session = await Mesh2Play.create({ hubUrl: 'http://arena.test', fetch, store: seededStore() });
  worlds.push(await joinWorld({ hub: session, game: { id: 'arena', version: '1' }, things: { fighter }, sight: SIGHT, connect, run: false, now: () => net.t }));
}
/** Where each one enters the arena. */
for (const w of worlds) byId.set(w.me, w);
// The boss: kept by a committee of the eight players guarding its lair, in the middle; its state goes
// down two trees rooted at the committee's leader, and every player's hits come up them, summed.
type Boss = { hp: number; dmg: number };
const GUARDS = 8;
const guards = new Set(worlds.slice(0, GUARDS).map((w) => w.me));
const bosses = BOSS
  ? worlds.map((w) =>
      w.shared<Boss>('boss', {
        crowd: true,
        importance: 'high',
        keep: (p) => guards.has(p),
        spawn: () => ({ hp: 1_000_000, dmg: 0 }),
        step: (b, _acts, _near, ctx) => {
          let d = 0;
          for (const n of ctx.added.values()) d += n;
          return { hp: b.hp - d, dmg: b.dmg + d };
        },
      }),
    )
  : [];
const boss = { hits: 0 };
/** Hits per player (the crashed leader's last may never have left it). */
const hitsBy = new Map<string, number>();
/** When each of the leader's ticks ran (to tell how fresh what a player shows is), and the crash. */
const bossAt = new Map<string, number>();
let crashed: World | undefined, crashAt = 0, followedAt = 0;
let bossChecks = 0, bossFresh = 0, depthMax = 0;
const alive = () => worlds.filter((w) => w !== crashed);
const starts = worlds.map((): [number, number] => [rng.float() * SIZE, rng.float() * SIZE]);
const heading = worlds.map(() => rng.float() * Math.PI * 2);
const truth = (w: World) => w.view<Fighter>('fighter').get(w.me)!.state;

/** Pairs well within sight for 2 s that a player did not see; links each player has. */
let checks = 0, missed = 0;
const since = new Map<string, number>();
let most = 0;
/** Of the players well within sight, the share each one sees: closely (from their states) or in its crowd. */
let within = 0, shown = 0, crowdSum = 0, crowdN = 0;
/** In a fog: fighters' states sent and the farthest beyond it one went; pairs well inside it for 1 s, and those drawn. */
let states = 0, farthest = 0, inFog = 0, inFogSeen = 0;
const fogSince = new Map<string, number>();
/** A fighter's state to a player: how far beyond the fog that player really is. */
function fogged(from: string, to: string, msg: unknown): void {
  const m = msg as { t?: string; o?: string };
  const a = byId.get(from), b = byId.get(to);
  if (m.t !== 'm2p.v' || m.o !== 's' || !a || !b || !a.view('fighter').has(a.me) || !b.view('fighter').has(b.me)) return;
  states++;
  const pa = truth(a), pb = truth(b);
  farthest = Math.max(farthest, Math.hypot(pa.x - pb.x, pa.y - pb.y) - FOG!);
}
const linksAt: number[] = [];
const start = Date.now();
for (let frame = 0; frame < SECONDS * 60; frame++) {
  net.t += 1000 / 60;
  net.inFrame.clear();
  net.deliver();
  worlds.forEach((w, i) => {
    if (w === crashed) return;
    if (frame % 120 === i % 120) heading[i] = heading[i]! + (rng.float() - 0.5) * 2;
    if (frame >= 2 && frame % 6 === i % 6) {
      // At a wall: turn back towards the middle (players do not pile up in the corners).
      const f = truth(w);
      if (f.x <= 0 || f.y <= 0 || f.x >= SIZE || f.y >= SIZE) heading[i] = Math.atan2(SIZE / 2 - f.y, SIZE / 2 - f.x) + (rng.float() - 0.5);
    }
    // The guards stay by the lair (they turn back past 40 units from it).
    if (BOSS && i < GUARDS && frame >= 2 && frame % 6 === i % 6) {
      const f = truth(w);
      if (Math.hypot(f.x - lair(), f.y - lair()) > 40) heading[i] = Math.atan2(lair() - f.y, lair() - f.x) + (rng.float() - 0.5);
    }
    const start = BOSS && i < GUARDS ? ([lair() + (i % 4) * 10 - 15, lair() + Math.floor(i / 4) * 10 - 5] as [number, number]) : starts[i]!;
    w.move(frame < 2 ? { dx: 0, dy: 0, to: start } : { dx: Math.cos(heading[i]!) * 1.5, dy: Math.sin(heading[i]!) * 1.5 }); // 90 units a second
    // Every half second: a shot at the nearest fighter in sight, where this screen shows it.
    if (frame % 30 === i % 30 && net.t > 3000) {
      const me = truth(w);
      let best: { id: string; s: Fighter } | undefined;
      for (const [id, v] of w.view<Fighter>('fighter')) {
        if (id === w.me) continue;
        if (!best || Math.hypot(v.state.x - me.x, v.state.y - me.y) < Math.hypot(best.s.x - me.x, best.s.y - me.y)) best = { id, s: v.state };
      }
      if (best && Math.hypot(best.s.x - me.x, best.s.y - me.y) <= 120) w.affect(best.id, 'shoot', { x: best.s.x, y: best.s.y });
    }
    // Every second each player hits the boss for 10 (until 5 s before the end, so every hit is in).
    if (BOSS && frame % 60 === i % 60 && net.t > 4000 && net.t < (SECONDS - 5) * 1000) {
      bosses[i]!.add(10);
      boss.hits++;
      hitsBy.set(w.me, (hitsBy.get(w.me) ?? 0) + 1);
    }
    w.frame();
  });
  if (BOSS) {
    // Who leads now: its ticks, and when each ran.
    const lead = alive().find((w) => bosses[worlds.indexOf(w)]!.leader === w.me);
    if (lead) {
      const b = bosses[worlds.indexOf(lead)]!;
      bossRoot = lead.me;
      const key = `${b.tick}`;
      if (!bossAt.has(key)) bossAt.set(key, net.t);
    }
    // Halfway, the leader crashes: its links go dead and it runs no more.
    if (!crashed && lead && net.t >= (SECONDS / 2) * 1000) {
      crashed = lead;
      crashAt = net.t;
      net.members.get(lead.me)!.scene = '';
    }
    // When the whole crowd shows a tick of the new leader.
    if (crashed && !followedAt && lead && lead !== crashed) {
      const t0 = bossAt.get(`${bosses[worlds.indexOf(lead)]!.tick}`) ?? 0;
      if (alive().every((w) => (bossAt.get(`${bosses[worlds.indexOf(w)]!.tick}`) ?? 0) > crashAt && t0 > crashAt)) followedAt = net.t;
    }
  }
  if (BOSS && frame % 60 === 59 && net.t > 8000 && (!crashed || net.t > crashAt + 4000)) {
    // Fresh: a tick its leader ran at most 0.5 s ago (the trees' own delay included).
    for (const w of alive()) {
      bossChecks++;
      const at = bossAt.get(`${bosses[worlds.indexOf(w)]!.tick}`);
      if (at !== undefined && net.t - at <= 500) bossFresh++;
    }
    depthMax = Math.max(depthMax, ...alive().map((w) => bosses[worlds.indexOf(w)]!.depth).map((d) => (Number.isFinite(d) ? d : 99)));
  }
  // Which pairs stay among each other's nearest the whole time (a pair that drops out even for a
  // moment starts its 2 s again): looked at four times a second up to 300 players, once past that.
  if (frame % (PLAYERS > 300 ? 60 : 15) === 59 % (PLAYERS > 300 ? 60 : 15) && net.t > 5000) {
    const at = new Map(alive().map((w) => [w, truth(w)]));
    const far = (a: Fighter, b: Fighter) => Math.hypot(a.x - b.x, a.y - b.y);
    for (const a of alive()) {
      const pa = at.get(a)!;
      // In a crowd, only its nearest 10 must be seen (it sees its 16 nearest; they move meanwhile).
      const nearest = new Set(alive().filter((b) => b !== a).sort((b, c) => far(at.get(b)!, pa) - far(at.get(c)!, pa)).slice(0, 10));
      for (const b of alive()) {
        if (a === b) continue;
        const key = `${a.me}>${b.me}`;
        if (far(pa, at.get(b)!) > SIGHT * 0.9 || !nearest.has(b)) since.delete(key);
        else if (!since.has(key)) since.set(key, net.t);
      }
    }
  }
  if (frame % 60 === 59 && net.t > 5000) {
    const at = new Map(alive().map((w) => [w, truth(w)]));
    const far = (a: Fighter, b: Fighter) => Math.hypot(a.x - b.x, a.y - b.y);
    for (const a of alive()) {
      const pa = at.get(a)!;
      most = Math.max(most, a.players.length);
      const crowd = a.crowd();
      crowdSum += crowd.size;
      crowdN++;
      const drawn = a.view<Fighter>('fighter');
      for (const b of alive()) {
        if (b === a || far(pa, at.get(b)!) > SIGHT * 0.9) continue;
        within++;
        if (a.players.includes(b.me) || crowd.has(b.me) || (drawn.has(b.me) && !drawn.get(b.me)!.echo)) shown++;
      }
      if (FOG) {
        for (const b of alive()) {
          const key = `${a.me}>${b.me}`;
          // Well inside the fog and seen by the areas for a second: drawn from its states.
          if (b === a || far(pa, at.get(b)!) > FOG * 0.7 || !a.players.includes(b.me)) {
            fogSince.delete(key);
            continue;
          }
          if (!fogSince.has(key)) fogSince.set(key, net.t);
          if (net.t - fogSince.get(key)! < 1000) continue;
          inFog++;
          if (drawn.get(b.me) && !drawn.get(b.me)!.echo) inFogSeen++;
        }
      }
      for (const b of alive()) {
        const key = `${a.me}>${b.me}`;
        if (a === b || !since.has(key) || net.t - since.get(key)! < 2000) continue;
        checks++;
        if (!a.players.includes(b.me)) missed++;
      }
    }
    let links = 0;
    for (const a of alive()) for (const b of alive()) if (a !== b && net.linked(a.me, b.me)) links++;
    linksAt.push(links / PLAYERS);
  }
}
const ms = Date.now() - start;
/** The damage the players' screens show (all the same, or the different ones). */
function bossShown(): string {
  const all = new Set(alive().map((w) => bosses[worlds.indexOf(w)]!.state.dmg / 10));
  return all.size === 1 ? `${[...all][0]} hits counted` : `different counts: ${[...all].join(', ')}`;
}
/**
 * Every hit of the players still there counted, and of the crashed leader's those that had left it
 * (all but its last moment's, at most one): what every screen shows.
 */
function bossExact(): boolean {
  const aliveHits = alive().reduce((n, w) => n + (hitsBy.get(w.me) ?? 0), 0);
  const theirs = crashed ? (hitsBy.get(crashed.me) ?? 0) : 0;
  return alive().every((w) => {
    const counted = bosses[worlds.indexOf(w)]!.state.dmg / 10 - aliveHits;
    return counted >= theirs - 1 && counted <= theirs;
  });
}

const avgLinks = linksAt.reduce((a, b) => a + b, 0) / linksAt.length;
const inSight = alive().reduce((n, w) => n + w.players.length, 0) / alive().length;
console.log(`${PLAYERS} players${CROWD ? ' in a crowd' : ''}, ${SECONDS} s of play in ${(ms / 1000).toFixed(1)} s, no rooms`);
console.log(`  links per player: ${avgLinks.toFixed(1)} (of ${PLAYERS - 1}); seen closely: ${inSight.toFixed(1)}, at most ${most}; in the crowd besides: ${(crowdSum / Math.max(1, crowdN)).toFixed(1)}`);
console.log(`  players well within sight that a player sees, closely or in its crowd: ${((100 * shown) / Math.max(1, within)).toFixed(0)} %`);
console.log(`  messages per player per second: ${(net.sent / PLAYERS / SECONDS).toFixed(0)}, in ${(net.packets / PLAYERS / SECONDS).toFixed(0)} packets; links signalled through another player: ${((100 * net.throughMesh) / Math.max(1, net.throughMesh + net.throughHub)).toFixed(0)} %`);
console.log(`  pairs within sight checked: ${checks}, not seen: ${missed}`);
if (BOSS) {
  console.log(`  boss: its state fresh (under 0.5 s) for ${((100 * bossFresh) / Math.max(1, bossChecks)).toFixed(1)} % of the players, the trees ${depthMax} deep; their root gets ${(net.toBoss / SECONDS).toFixed(0)} of the trees' messages a second`);
  console.log(`  its leader crashed at ${(crashAt / 1000).toFixed(1)} s: the whole crowd showed the next leader's state ${followedAt ? `${((followedAt - crashAt) / 1000).toFixed(1)} s later` : 'never'}`);
  console.log(`  hits: ${boss.hits} (${crashed ? hitsBy.get(crashed.me) ?? 0 : 0} by the leader that crashed); every player shows ${bossShown()}${bossExact() ? ': every hit that left its player, once' : ''}`);
}
if (FOG) {
  console.log(`  in a fog of ${FOG}: fighters well inside it drawn: ${((100 * inFogSeen) / Math.max(1, inFog)).toFixed(0)} %; their states: ${(states / PLAYERS / SECONDS).toFixed(1)} per player per second, to nobody more than ${farthest.toFixed(0)} beyond it`);
}
console.log(`  shots: ${stats.shots}; hit against where the shooter saw the target: ${stats.fair} (${((100 * stats.fair) / Math.max(1, stats.shots)).toFixed(0)} %), against where it is when the shot arrives: ${stats.naive} (${((100 * stats.naive) / Math.max(1, stats.shots)).toFixed(0)} %)`);
// Beyond its 16 nearest, a player also sees whoever shot it or it shot in the last 5 s. In a crowd
// many targets come at the lower rate (a turn reaches the shooter up to 200 ms late): fewer shots land.
// In a fog, a state reaches a player at most its rough place, 0.2 s of its walking and 0.3 s of both
// walking apart (while it hides) beyond the fog.
// With hundreds packed together, the nearest ten change several times a second: a few may be missed.
// A crowd's nearest ten change several times a second too: one in five hundred may be missed.
if (missed > (PLAYERS > 300 ? checks * 0.03 : 0) || avgLinks > (CROWD ? 56 : 15) || most > (PLAYERS > 300 ? 64 : 32) || stats.shots === 0 || stats.fair < stats.shots * (CROWD ? 0.85 : 0.9) || (FOG && (farthest > 110 || inFogSeen < inFog * 0.95)) || (BOSS && (bossFresh < bossChecks * 0.95 || !followedAt || followedAt - crashAt > 5000 || !bossExact()))) {
  console.error('arena: something is off');
  process.exit(1);
}
for (const w of alive()) await w.leave();
process.exit(0);
