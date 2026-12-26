// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * A world boss fought by a crowd in one open world, built only with Mesh2Play, on a simulated
 * network (`../arena/sim`: the same contract as WebRTC and the hub, a real hub in memory):
 *
 * - **Each player owns its hero** (`own`): it walks, dodges, takes the hits that land on it, falls
 *   and comes back. Every player links only with those near it and sees the rest as a crowd.
 * - **The boss is kept by a committee** of the players guarding its lair (`World.shared` with
 *   `crowd`): one leads, the others run each tick too and confirm it. Its state goes to everyone down
 *   two trees rooted at the leader; each player's hits go up them, signed, and count once.
 * - **It telegraphs area attacks** at where the crowd is (from the positions its leader sees); they
 *   land two seconds later, and whoever is still inside is hit.
 * - **When it falls it drops chests**: whoever reaches one first and picks it up (`act`, up the
 *   trees from wherever it is) gets it, and no chest goes to two players.
 * - **Halfway, its leader crashes**: another member takes the committee and the trees over, and the
 *   fight goes on; every hit that had left its player still counts once.
 *
 * `runWorldBoss()` returns a report and can draw frames (SVG) of the truth next to what chosen
 * players see. `examples/worldboss/run.ts` prints it; the docs' page runs it in the browser.
 */
import { Rng, hashState } from '@mesh2play/core';
import { own, type World, type WorldShared } from 'mesh2play';
import { SimWorldNet, simPlayers } from '../arena/sim';

export type Hero = { x: number; y: number; hp: number; down: number };
type Move = { dx: number; dy: number; to?: [number, number]; hurt?: number; up?: boolean };
type Attack = { id: number; x: number; y: number; r: number; at: number };
type Chest = { x: number; y: number; owner: string };
export type Boss = { hp: number; max: number; attacks: Attack[]; next: number; fell: number; chests: Record<string, Chest>; dmg: number };

/** Ticks a second (the boss's), frames a second (the players'), and how far a player sees. */
const TICK_MS = 100;
const FRAME_MS = 1000 / 30;
const SIGHT = 60;
/** The boss hits where the crowd is every 5 s; an attack lands 2 s after it shows, and hurts 40. */
const ATTACK_EVERY = 50, ATTACK_AFTER = 20, ATTACK_R = 9, ATTACK_HURT = 40;
const RESPAWN_MS = 5000;
const CHESTS = 12;
/** Players close enough to it hit it for 10 a second. */
const REACH = 30;
/** The crowd's map: the players following the boss, counted by cells this big, beyond those a screen sees. */
const MAP = 4;

export interface Frame { at: number; svg: string }
export interface WorldBossReport {
  players: number;
  result: 'victory' | 'timeout';
  seconds: number;
  /** Hits sent, the counts every screen shows (all the same: one number), and the crashed leader's own. */
  hits: { sent: number; shown: number[]; byCrashed: number };
  /**
   * The committee: its size, when its leader crashed, when the whole crowd showed the next
   * leader's state, its fewest members from 5 s after the crash on (it takes another), and the
   * longest any screen showed the boss without a change in the 5 s after the crash (what its
   * substitute predicted fills the wait for the next leader); and how many times, in the whole fight,
   * a screen went back to an older state of it (never).
   */
  committee: { size: number; crashAt: number | null; followedMs: number | null; fewestAfter: number | null; stallMs: number | null; back: number };
  /** Chests dropped, picked up, and those two screens give to different players (must be 0). */
  chests: { dropped: number; picked: number; disputed: number };
  deaths: number;
  /** Attacks shown, and heroes that walked out of one in time. */
  attacks: number;
  dodged: number;
  /** Of the screens looked at once a second: the share whose boss state was under 0.5 s old. */
  fresh: number;
  /**
   * Once a second, each player's six nearest heroes standing within 20 of it (and among them a
   * second before too): how many were looked at, how many its screen drew one by one, and how far
   * from where they were, on average.
   */
  near: { checks: number; seen: number; error: number };
  /** Messages of the boss's trees their root gets a second, and messages each player sends a second. */
  rootPerSecond: number;
  perPlayerPerSecond: number;
  frames: Frame[];
}

/**
 * `frames`: when to draw (ms of game time); `framesAfterFall`: ms after the boss falls; `watch`: the
 * players whose screens are drawn next to the truth; `crash: false` keeps its leader up.
 */
export async function runWorldBoss(o: { players?: number; seed?: number; crash?: boolean; frames?: number[]; framesAfterFall?: number[]; watch?: number[]; maxSeconds?: number } = {}): Promise<WorldBossReport> {
  const PLAYERS = o.players ?? 100;
  // The map grows with the crowd (as crowded with 60 as with 600); the lair in the middle.
  const SIZE = Math.round(Math.sqrt(PLAYERS / 60) * 260);
  const LAIR = SIZE / 2;
  const clamp = (v: number) => Math.min(SIZE, Math.max(0, v));
  const hero = own<Hero, Move>({
    idle: { dx: 0, dy: 0 },
    spawn: () => ({ x: 0, y: 0, hp: 100, down: 0 }),
    step: (h, m) => {
      if (m.to) return { ...h, x: m.to[0], y: m.to[1], ...(m.up ? { hp: 100, down: 0 } : {}) };
      if (h.down) return h;
      const hp = h.hp - (m.hurt ?? 0);
      if (hp <= 0) return { ...h, hp: 0, down: 1 };
      return { ...h, hp, x: clamp(h.x + m.dx), y: clamp(h.y + m.dy) };
    },
    position: (h) => h,
    far: (h) => ({ down: h.down }),
  });

  let rootIn = 0, root = '';
  let lastHash = NaN;
  const changes: { n: number; at: number }[] = [];
  const net = new SimWorldNet((_from, to, msg) => {
    if (to === root && (msg as { t?: unknown }).t === 'm2p.t') rootIn++;
  });
  const worlds = await simPlayers(net, { players: PLAYERS, seed: o.seed ?? 1, game: 'worldboss', things: { hero }, sight: SIGHT });
  const index = new Map(worlds.map((w, i) => [w.me, i]));
  const rng = new Rng(o.seed ?? 1);
  // Eight players guard the lair: they may keep the boss.
  const GUARDS = Math.min(8, PLAYERS);
  const guards = new Set(worlds.slice(0, GUARDS).map((w) => w.me));
  const where = (w: World) => w.view<Hero>('hero').get(w.me)?.state;
  const bosses: WorldShared<Boss, { c: string }>[] = worlds.map((w) =>
    w.shared<Boss, { c: string }>('boss', {
      crowd: { map: MAP },
      importance: 'high',
      tickMs: TICK_MS,
      keep: (p) => guards.has(p),
      // The positions its leader sees: where the crowd is, for its attacks.
      near: () => [...w.view<Hero>('hero').values()].filter((v) => !v.state.down).map((v) => ({ x: v.state.x, y: v.state.y })),
      spawn: () => ({ hp: 20 * PLAYERS * 10, max: 20 * PLAYERS * 10, attacks: [], next: ATTACK_EVERY, fell: -1, chests: {}, dmg: 0 }),
      step: (b, acts, near, ctx) => {
        let d = 0;
        for (const n of ctx.added.values()) d += n;
        let next: Boss = { ...b, dmg: b.dmg + d, hp: b.fell >= 0 ? b.hp : Math.max(0, b.hp - d), attacks: b.attacks.filter((a) => a.at + 5 > ctx.tick) };
        if (next.fell < 0 && next.hp <= 0) {
          // It falls: chests round the lair, past the crowd (a race to them).
          const chests: Record<string, Chest> = {};
          for (let i = 0; i < CHESTS; i++) {
            const a = ctx.random() * Math.PI * 2, r = 32 + ctx.random() * 12;
            chests[`c${i}`] = { x: LAIR + Math.cos(a) * r, y: LAIR + Math.sin(a) * r, owner: '' };
          }
          next = { ...next, fell: ctx.tick, attacks: [], chests };
        } else if (next.fell < 0 && ctx.tick >= next.next && near.length) {
          // Where the crowd is: one of the players it sees.
          const p = near[Math.floor(ctx.random() * near.length)]!;
          next = { ...next, next: ctx.tick + ATTACK_EVERY, attacks: [...next.attacks, { id: ctx.tick, x: p.x, y: p.y, r: ATTACK_R, at: ctx.tick + ATTACK_AFTER }] };
        }
        // A chest goes to the first that picks it up.
        for (const a of acts) {
          const c = next.chests[a.data.c];
          if (a.name === 'pick' && c && !c.owner) next = { ...next, chests: { ...next.chests, [a.data.c]: { ...c, owner: a.by } } };
        }
        return next;
      },
    }),
  );

  // Where each one starts (on a ring round the lair, the guards inside it), and how it plays.
  const start = worlds.map((_, i): [number, number] => {
    if (i < GUARDS) return [LAIR + Math.cos(i) * 10, LAIR + Math.sin(i) * 10];
    const a = rng.float() * Math.PI * 2, r = SIZE * (0.25 + rng.float() * 0.2);
    return [clamp(LAIR + Math.cos(a) * r), clamp(LAIR + Math.sin(a) * r)];
  });
  /** The spot each one fights from (round the boss), the attacks it was hit by, when it fell, when it last tried a chest. */
  const spot = worlds.map((_, i): [number, number] => {
    const a = rng.float() * Math.PI * 2, r = i < GUARDS ? 7 + rng.float() * 5 : 12 + rng.float() * 16;
    return [LAIR + Math.cos(a) * r, LAIR + Math.sin(a) * r];
  });
  const hitBy = worlds.map(() => new Set<number>());
  const fellAt = worlds.map(() => -1);
  const triedAt = worlds.map(() => -Infinity);
  const hitsBy = new Map<string, number>();
  let deaths = 0, dodged = 0, freshN = 0, freshOk = 0, nearN = 0, nearSeen = 0, nearErr = 0;
  let wasNear = new Set<string>();
  const shownAttacks = new Set<number>();
  const dodging = new Set<string>();
  /** When each of the leader's ticks ran (to tell how fresh what a screen shows is). */
  const tickAt = new Map<number, number>();
  let crashed: World | undefined, crashAt: number | null = null, followedAt: number | null = null, fewestAfter: number | null = null, stall: number | null = null, back = 0;
  /** What each screen showed of the boss last, and since when. */
  const shownTick = worlds.map(() => -1), shownSince = worlds.map(() => 0);
  const alive = () => worlds.filter((w) => w !== crashed);
  const frames: Frame[] = [];
  const watch = (o.watch ?? [GUARDS + 3, GUARDS + 7, GUARDS + 11]).filter((n) => n < PLAYERS);
  const shotAt = [...(o.frames ?? [])].sort((a, b) => a - b);
  let fellShots = [...(o.framesAfterFall ?? [])].sort((a, b) => a - b), fellSeen = -1;
  const maxMs = (o.maxSeconds ?? 150) * 1000;
  let end: 'victory' | 'timeout' = 'timeout';

  for (let frame = 0; net.t < maxMs; frame++) {
    await net.step(FRAME_MS);
    for (const [i, w] of worlds.entries()) {
      if (w === crashed) continue;
      const me = where(w);
      const b = bosses[i]!.state;
      if (!me || frame < 2) {
        w.move({ dx: 0, dy: 0, to: start[i]! });
        w.frame();
        continue;
      }
      // Fallen: back at its start five seconds later.
      if (me.down) {
        if (fellAt[i]! < 0) {
          fellAt[i] = net.t;
          deaths++;
        }
        if (net.t - fellAt[i]! >= RESPAWN_MS) {
          fellAt[i] = -1;
          w.move({ dx: 0, dy: 0, to: start[i]!, up: true });
        }
        w.frame();
        continue;
      }
      // An attack that landed on it: hurt once.
      let hurt = 0;
      for (const a of b.attacks) if (a.at <= bosses[i]!.tick && !hitBy[i]!.has(a.id) && Math.hypot(me.x - a.x, me.y - a.y) <= a.r) {
        hitBy[i]!.add(a.id);
        hurt += ATTACK_HURT;
      }
      // Where to go: out of an attack about to land, else to a chest once it fell, else its spot.
      let goal = spot[i]!;
      const danger = b.attacks.find((a) => a.at > bosses[i]!.tick && Math.hypot(me.x - a.x, me.y - a.y) <= a.r + 2);
      if (danger) {
        shownAttacks.add(danger.id);
        const away = Math.atan2(me.y - danger.y, me.x - danger.x);
        goal = [danger.x + Math.cos(away) * (danger.r + 4), danger.y + Math.sin(away) * (danger.r + 4)];
        dodging.add(`${w.me}|${danger.id}`);
      } else if (b.fell >= 0) {
        let best: [string, Chest] | undefined;
        for (const [id, c] of Object.entries(b.chests)) if (!c.owner && (!best || Math.hypot(c.x - me.x, c.y - me.y) < Math.hypot(best[1].x - me.x, best[1].y - me.y))) best = [id, c];
        if (best) {
          goal = [best[1].x, best[1].y];
          if (Math.hypot(best[1].x - me.x, best[1].y - me.y) <= 1.5 && net.t - triedAt[i]! >= 1000) {
            triedAt[i] = net.t;
            bosses[i]!.act('pick', { c: best[0] });
          }
        }
      }
      const dx = goal[0] - me.x, dy = goal[1] - me.y, d = Math.hypot(dx, dy);
      const speed = 0.4; // 12 units a second
      w.move({ dx: d > 0.3 ? (dx / d) * Math.min(speed, d) : 0, dy: d > 0.3 ? (dy / d) * Math.min(speed, d) : 0, ...(hurt ? { hurt } : {}) });
      // Within reach, and the boss up: a hit a second.
      if (b.fell < 0 && frame % 30 === i % 30 && Math.hypot(me.x - LAIR, me.y - LAIR) <= REACH && net.t > 3000) {
        bosses[i]!.add(10);
        hitsBy.set(w.me, (hitsBy.get(w.me) ?? 0) + 1);
      }
      w.frame();
    }
    while (shotAt.length && net.t >= shotAt[0]!) {
      shotAt.shift();
      frames.push({ at: net.t, svg: draw() });
    }
    if (fellSeen < 0 && root && bosses[index.get(root)!]!.state.fell >= 0) fellSeen = net.t;
    while (fellSeen >= 0 && fellShots.length && net.t >= fellSeen + fellShots[0]!) {
      fellShots = fellShots.slice(1);
      frames.push({ at: net.t, svg: draw() });
    }
    // How long each screen has shown the same tick of the boss (after the crash: the longest wait).
    for (const [i, w] of worlds.entries()) {
      if (w === crashed) continue;
      const t = bosses[i]!.tick;
      if (t !== shownTick[i]) {
        if (t < shownTick[i]!) back++;
        if (crashAt !== null && net.t <= crashAt + 5000) {
          const g = net.t - Math.max(shownSince[i]!, crashAt);
          stall = Math.max(stall ?? 0, Math.round(g));
        }
        shownTick[i] = t;
        shownSince[i] = net.t;
      }
    }
    // Who leads, its ticks and when each ran; a dodge counted when the attack lands and the hero is out.
    const lead = alive().find((w) => bosses[index.get(w.me)!]!.leader === w.me);
    if (lead) {
      const b = bosses[index.get(lead.me)!]!;
      root = lead.me;
      if (!tickAt.has(b.tick)) tickAt.set(b.tick, net.t);
      // When its state last changed (a boss whose ticks change nothing is sent once a second).
      const h = hashState(b.state);
      if (h !== lastHash) {
        lastHash = h;
        changes.push({ n: b.tick, at: net.t });
        if (changes.length > 64) changes.shift();
      }
      for (const key of [...dodging]) {
        const [id, attack] = key.split('|');
        const a = b.state.attacks.find((x) => x.id === Number(attack));
        if (a && a.at > b.tick) continue;
        dodging.delete(key);
        const i = index.get(id!)!;
        if (!hitBy[i]!.has(Number(attack))) dodged++;
      }
      // Halfway through its life, its leader crashes: its links go dead and it runs no more.
      if (o.crash !== false && !crashed && b.state.hp < b.state.max / 2 && b.state.fell < 0) {
        crashed = lead;
        crashAt = net.t;
        net.cut(lead.me);
      }
      if (crashAt !== null && net.t > crashAt + 5000 && b.state.fell < 0) fewestAfter = Math.min(fewestAfter ?? Infinity, b.members.length);
      if (crashed && lead !== crashed && followedAt === null && alive().every((w) => (tickAt.get(bosses[index.get(w.me)!]!.newest) ?? 0) > crashAt!)) followedAt = net.t;
      // Done: every chest picked up.
      if (b.state.fell >= 0 && Object.values(b.state.chests).every((c) => c.owner)) {
        end = 'victory';
        if ((!shotAt.length || net.t > shotAt[shotAt.length - 1]!) && !fellShots.length) break;
      }
    }
    // Once a second: how fresh what each screen shows is (not in the seconds after the crash).
    if (frame % 30 === 0 && net.t > 8000 && (crashAt === null || net.t > crashAt + 5000)) {
      const up = alive().map((w) => [w, where(w)] as const).filter((x): x is readonly [World, Hero] => !!x[1] && !x[1].down);
      const nowNear = new Set<string>();
      for (const [w, me] of up) {
        freshN++;
        // It has every change its leader made more than 0.5 s ago (the trees' own delay included):
        // the leader's newest tick it has is at least the last of those.
        const old = changes.filter((c) => c.at <= net.t - 500).at(-1);
        if (!old || bosses[index.get(w.me)!]!.newest >= old.n) freshOk++;
        const view = w.view<Hero>('hero');
        const nearest = up.filter(([o, h]) => o !== w && Math.hypot(h.x - me.x, h.y - me.y) <= 20).sort((a, b) => Math.hypot(a[1].x - me.x, a[1].y - me.y) - Math.hypot(b[1].x - me.x, b[1].y - me.y)).slice(0, 6);
        for (const [o, h] of nearest) {
          nowNear.add(`${w.me}|${o.me}`);
          if (!wasNear.has(`${w.me}|${o.me}`)) continue;
          nearN++;
          const v = view.get(o.me);
          if (!v || v.echo) continue;
          nearSeen++;
          nearErr += Math.hypot(v.state.x - h.x, v.state.y - h.y);
        }
      }
      wasNear = nowNear;
    }
  }
  // The last hits reach the committee and its state every screen.
  for (let i = 0; i < 4000 / FRAME_MS; i++) {
    await net.step(FRAME_MS);
    for (const w of alive()) w.frame();
  }

  function draw(): string {
    // The fight: the lair and around it.
    const VIEW = 2 * (REACH + 25), PW = 420, S = PW / VIEW, x0 = LAIR - VIEW / 2, y0 = LAIR - VIEW / 2;
    const tx = (x: number) => ((x - x0) * S).toFixed(1), ty = (y: number) => ((y - y0) * S).toFixed(1);
    const color = (id: string) => `hsl(${(index.get(id)! * 47) % 360},70%,60%)`;
    const bossOf = (w: World) => bosses[index.get(w.me)!]!;
    const lead = alive().find((w) => bossOf(w).leader === w.me);
    const members = new Set(lead ? bossOf(lead).members : []);
    const bossDraw = (b: Boss) =>
      `<circle cx="${tx(LAIR)}" cy="${ty(LAIR)}" r="${(4 * S).toFixed(1)}" fill="${b.fell >= 0 ? '#555' : '#c0392b'}"/><rect x="${tx(LAIR - 15)}" y="${ty(LAIR - 8)}" width="${(30 * S).toFixed(1)}" height="4" fill="#333"/><rect x="${tx(LAIR - 15)}" y="${ty(LAIR - 8)}" width="${((30 * S * b.hp) / Math.max(1, b.max)).toFixed(1)}" height="4" fill="#e74c3c"/>` +
      b.attacks.map((a) => `<circle cx="${tx(a.x)}" cy="${ty(a.y)}" r="${(a.r * S).toFixed(1)}" fill="rgba(255,140,0,0.2)" stroke="#ff8c00" stroke-dasharray="4 3"/>`).join('') +
      Object.values(b.chests).filter((c) => !c.owner).map((c) => `<rect x="${tx(c.x - 1.2)}" y="${ty(c.y - 1.2)}" width="${(2.4 * S).toFixed(1)}" height="${(2.4 * S).toFixed(1)}" fill="#f1c40f"/>`).join('');
    const panel = (title: string, ox: number, body: string) =>
      `<g transform="translate(${ox},30)"><rect width="${PW}" height="${PW}" fill="#10141c"/><text x="6" y="-10" fill="#e8e8e8" font-size="14" font-family="sans-serif">${title}</text><clipPath id="c${ox}"><rect width="${PW}" height="${PW}"/></clipPath><g clip-path="url(#c${ox})">${body}</g></g>`;
    // The truth: every hero where it is; the committee ringed in green, its leader in gold; the
    // watched players in white, with how far each sees.
    let truth = lead ? bossDraw(bossOf(lead).state) : '';
    for (const w of alive()) {
      const h = where(w);
      if (!h || h.down) continue;
      truth += `<circle cx="${tx(h.x)}" cy="${ty(h.y)}" r="3" fill="${color(w.me)}"/>`;
      if (members.has(w.me)) truth += `<circle cx="${tx(h.x)}" cy="${ty(h.y)}" r="7" fill="none" stroke="${w === lead ? '#f1c40f' : '#2ecc71'}" stroke-width="2"/>`;
    }
    for (const n of watch) {
      const h = where(worlds[n]!);
      if (h) truth += `<circle cx="${tx(h.x)}" cy="${ty(h.y)}" r="10" fill="none" stroke="#fff" stroke-width="2"/><circle cx="${tx(h.x)}" cy="${ty(h.y)}" r="${(SIGHT * S).toFixed(1)}" fill="none" stroke="#ffffff40" stroke-dasharray="4 4"/>`;
    }
    const panels = [panel(`Truth · ${(net.t / 1000).toFixed(1)} s · ${alive().filter((w) => !where(w)?.down).length} heroes · committee of ${members.size}`, 10, truth)];
    // What a player's screen shows: those it sees one by one, the crowd (grey) beyond, and the boss as its trees brought it.
    for (const [k, n] of watch.entries()) {
      const w = worlds[n]!;
      if (w === crashed) continue;
      let s = '';
      // The whole crowd's shape, from the trees' map: the more players in a cell, the lighter.
      for (const c of bossOf(w).map()?.cells ?? []) s += `<rect x="${tx(c.x - MAP / 2)}" y="${ty(c.y - MAP / 2)}" width="${(MAP * S).toFixed(1)}" height="${(MAP * S).toFixed(1)}" fill="#5a6378" fill-opacity="${Math.min(0.85, 0.2 + c.players * 0.12).toFixed(2)}"/>`;
      s += bossDraw(bossOf(w).state);
      for (const c of w.crowd().values()) s += `<circle cx="${tx(c.place.x)}" cy="${ty(c.place.y)}" r="2.4" fill="#9aa3b5"/>`;
      for (const [id, v] of w.view<Hero>('hero')) if (!v.state.down && !v.echo) s += `<circle cx="${tx(v.state.x)}" cy="${ty(v.state.y)}" r="3" fill="${color(id)}"/>`;
      const me = where(w);
      if (me) s += `<circle cx="${tx(me.x)}" cy="${ty(me.y)}" r="10" fill="none" stroke="#fff" stroke-width="2"/><circle cx="${tx(me.x)}" cy="${ty(me.y)}" r="${(SIGHT * S).toFixed(1)}" fill="none" stroke="#ffffff40" stroke-dasharray="4 4"/>`;
      const mapped = (bossOf(w).map()?.cells ?? []).reduce((t, c) => t + c.players, 0);
      panels.push(panel(`What p${n} sees: ${w.view('hero').size} one by one, ${w.crowd().size} more near, ${mapped} in the map`, 10 + (k + 1) * (PW + 14), s));
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${10 + panels.length * (PW + 14)}" height="${PW + 40}"><rect width="100%" height="100%" fill="#0b0e14"/>${panels.join('')}</svg>`;
  }

  const final = bosses[index.get(alive()[0]!.me)!]!.state;
  const owners = Object.values(final.chests).map((c) => c.owner).filter(Boolean);
  const disputed = Object.keys(final.chests).filter((id) => new Set(alive().map((w) => bosses[index.get(w.me)!]!.state.chests[id]?.owner ?? '')).size > 1).length;
  const report: WorldBossReport = {
    players: PLAYERS,
    result: end,
    seconds: net.t / 1000,
    hits: { sent: [...hitsBy.values()].reduce((a, b) => a + b, 0), shown: [...new Set(alive().map((w) => bosses[index.get(w.me)!]!.state.dmg / 10))], byCrashed: crashed ? (hitsBy.get(crashed.me) ?? 0) : 0 },
    committee: { size: alive().map((w) => bosses[index.get(w.me)!]!).find((b) => b.leader)?.members.length ?? 0, crashAt, followedMs: crashAt !== null && followedAt !== null ? followedAt - crashAt : null, fewestAfter, stallMs: stall, back },
    chests: { dropped: Object.keys(final.chests).length, picked: owners.length, disputed },
    deaths,
    attacks: shownAttacks.size,
    dodged,
    fresh: freshN ? freshOk / freshN : 0,
    near: { checks: nearN, seen: nearSeen, error: nearSeen ? nearErr / nearSeen : 0 },
    rootPerSecond: rootIn / (net.t / 1000),
    perPlayerPerSecond: net.sent / PLAYERS / (net.t / 1000),
    frames,
  };
  for (const w of alive()) await w.leave();
  return report;
}
