// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Three thousand players around one world boss, in one spot that cannot be split by area.
 * `CrowdShards` gives the spot as many hosts as its crowd needs (one per 60 players), growing
 * as people arrive and shrinking as they leave. Each host simulates its own players and serves
 * their clients; hits on the boss reach its one owner (the anchor) with `RemoteActions`, and
 * the boss's area attacks reach each player's host the same way, exactly once, while players
 * change hosts and hosts leave.
 *
 * Measured per host with real `DeltaCodec` packets at 10 Hz: what it uploads to the other
 * hosts and to its own clients, against one host serving the whole crowd.
 *
 * Run: npx tsx examples/crowd/crowd.ts   (frames in examples/crowd/frames/)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { Rng } from '@mesh2play/core';
import { CrowdShards, type CrowdLayout } from '@mesh2play/mesh';
import { DeltaCodec, type DeltaPacket } from '@mesh2play/sync';
import { RemoteActions, type ActionMessage } from '@mesh2play/world';

type Hit = { dmg: number };
type Player = { id: number; x: number; y: number; hp: number; tx: number; ty: number };
type Sample = { t: number; players: number; shards: number; maxUp: number; meanUp: number; maxDown: number; singleUp: number; maxOwn: number };

// Clients get 10 updates a second; hosts send each other their players 5 times a second (the
// players of other hosts are interpolated, as every remote entity is).
const HZ = 10, PEER_HZ = 5, PER = 60, BOSS = 0, HOME_UP = 500_000; // bytes/s a home connection uploads comfortably (4 Mbit/s)
const codec = new DeltaCodec({ x: { step: 0.1 }, y: { step: 0.1 }, hp: 'int' });

export function crowd(seed = 7, arrivalsPerSecond = 100) {
  const rng = new Rng(seed);
  const candidates = Array.from({ length: 120 }, (_, i) => `host-${String(i + 1).padStart(3, '0')}`);
  let live = [...candidates];
  const shards = new CrowdShards({ perShard: PER });
  const players = new Map<number, Player>();
  let nextId = 1;
  const boss = { hp: 2_500_000, x: 32, y: 32 };

  // One RemoteActions per host; messages arrive next tick, and 3% are lost.
  const queue: { to: string; from: string; msg: ActionMessage<Hit> }[] = [];
  const hostsActs = new Map<string, RemoteActions<Hit>>();
  const owns = (host: string, id: number): string | undefined => {
    if (id !== BOSS && !players.has(id)) return undefined;
    const o = id === BOSS ? shards.anchor() : shards.ownerOf(id);
    return o === host ? 'me' : o;
  };
  const acts = (host: string) => {
    let a = hostsActs.get(host);
    if (!a) {
      a = new RemoteActions<Hit>({ me: host, send: (to, msg) => queue.push({ to, from: host, msg }), ownerOf: (id) => owns(host, id) });
      hostsActs.set(host, a);
    }
    return a;
  };
  const applied = new Map<string, number>();
  let sent = 0, gaveUp = 0, handoffs = 0, bossHits = 0;

  const spawn = (n: number) => {
    for (let i = 0; i < n; i++) {
      const a = rng.int(0, 359) * (Math.PI / 180), r = 6 + rng.int(0, 220) / 10;
      players.set(nextId, { id: nextId++, x: rng.int(0, 64), y: rng.chance(5000) ? 0 : 64, hp: 1000, tx: boss.x + Math.cos(a) * r, ty: boss.y + Math.sin(a) * r });
    }
  };
  const leave = (n: number) => {
    for (const id of [...players.keys()].slice(0, n)) players.delete(id);
  };

  const samples: Sample[] = [];
  const frames: Record<string, string> = {};
  let layout: CrowdLayout = { shards: [] };

  const TICKS = 90 * HZ;
  for (let tick = 0; tick < TICKS; tick++) {
    const t = tick / HZ;
    // The story: a quiet start, the crowd arrives, four hosts leave mid-fight, then everyone goes home.
    if (tick === 0) spawn(150);
    if (t >= 10 && t < 40 && tick % HZ === 0) spawn(arrivalsPerSecond);
    if (t >= 60 && t < 78 && tick % HZ === 0) leave(Math.ceil((arrivalsPerSecond * 30) / 18));
    if (tick === 45 * HZ) live = live.filter((h) => !layout.shards.slice(6, 10).includes(h)); // 4 hosts log off

    // Epoch (1 s): the area's authority recomputes the shards and everyone loads the layout.
    if (tick % HZ === 0) {
      const before = layout;
      shards.update(players.size, live);
      layout = shards.toJSON();
      // Handoffs: the old host carries what it applied to the player, the new one adopts it.
      for (const [id, from, to] of shards.moves(before, players.keys())) {
        acts(to).adopt(id as number, acts(from).carry(id as number));
        acts(from).forget(id as number);
        handoffs++;
      }
      for (const h of before.shards) if (!layout.shards.includes(h)) hostsActs.delete(h); // gone (after handing off)
    }

    // Deliver last tick's messages (3% lost; a host that left gets nothing).
    for (const m of queue.splice(0)) {
      if (!layout.shards.includes(m.to) || rng.chance(300)) continue;
      for (const e of acts(m.to).receive(m.from, m.msg)) {
        if (e.type !== 'apply') continue;
        applied.set(e.uid, (applied.get(e.uid) ?? 0) + 1);
        if (e.target === BOSS) { boss.hp -= e.action.dmg; bossHits++; }
        else { const p = players.get(e.target); if (p) p.hp = Math.max(1, p.hp - e.action.dmg); }
      }
    }

    // Players move and hit the boss about once a second; the boss hits everyone near it every 5 s.
    for (const p of players.values()) {
      p.x += Math.sign(p.tx - p.x) * Math.min(Math.abs(p.tx - p.x), 0.4) + (rng.int(-10, 10) / 100);
      p.y += Math.sign(p.ty - p.y) * Math.min(Math.abs(p.ty - p.y), 0.4) + (rng.int(-10, 10) / 100);
      if (boss.hp > 0 && Math.hypot(p.x - boss.x, p.y - boss.y) < 30 && rng.chance(1000)) {
        const host = shards.ownerOf(p.id);
        if (host === shards.anchor()) { boss.hp -= 100; bossHits++; }
        else { acts(host).send(shards.anchor(), BOSS, { dmg: 100 }, tick); sent++; }
      }
    }
    if (boss.hp > 0 && tick % (5 * HZ) === 0 && tick > 0) {
      const anchor = shards.anchor();
      for (const p of players.values()) {
        if (Math.hypot(p.x - boss.x, p.y - boss.y) > 12) continue;
        const host = shards.ownerOf(p.id);
        if (host === anchor) p.hp = Math.max(1, p.hp - 50);
        else { acts(anchor).send(host, p.id, { dmg: 50 }, tick); sent++; }
      }
    }
    for (const a of hostsActs.values()) for (const e of a.tick(tick)) if (e.type === 'done' && !e.applied) gaveUp++;

    // Measure once a second: real packets, real sizes.
    if (tick % HZ === 5) {
      const own = new Map<string, Player[]>();
      for (const p of players.values()) { const h = shards.ownerOf(p.id); own.set(h, [...(own.get(h) ?? []), p]); }
      const k = layout.shards.length;
      const packet = (list: Player[]): DeltaPacket => ({ tick, update: list.map((p) => [p.id, { x: p.x, y: p.y, hp: p.hp }]) });
      const all = [...players.values()];
      const view = codec.encode(packet(all.slice(0, 24))).length; // what one client gets per tick: its 24 closest
      const ups = layout.shards.map((h) => {
        const mine = own.get(h) ?? [];
        return codec.encode(packet(mine)).length * (k - 1) * PEER_HZ + view * mine.length * HZ; // to the other hosts + to its clients
      });
      const sizes = layout.shards.map((h) => codec.encode(packet(own.get(h) ?? [])).length);
      const total = sizes.reduce((a, b) => a + b, 0);
      const maxDown = Math.max(...sizes.map((x) => (total - x) * PEER_HZ)); // what a host receives from the others
      samples.push({ t, players: players.size, shards: k, maxUp: Math.max(...ups), maxDown, meanUp: ups.reduce((a, b) => a + b, 0) / k, singleUp: view * players.size * HZ, maxOwn: Math.max(...[...own.values()].map((l) => l.length)) });
      if (t === 5.5 || t === 50.5 || t === 85.5) frames[t === 5.5 ? 'before' : t === 50.5 ? 'during' : 'after'] = render(t, players, shards, ups, samples.at(-1)!);
    }
  }
  for (let i = 0; i < 400; i++) {
    for (const m of queue.splice(0)) for (const e of acts(m.to).receive(m.from, m.msg)) if (e.type === 'apply') applied.set(e.uid, (applied.get(e.uid) ?? 0) + 1);
    for (const a of hostsActs.values()) a.tick(TICKS + i);
  }
  const twice = [...applied.values()].filter((n) => n > 1).length;
  return { samples, frames, sent, applied: applied.size, twice, gaveUp, handoffs, bossHits, chart: chart(samples) };
}

const PALETTE = ['#4fc3f7', '#aed581', '#ffb74d', '#ba68c8', '#f06292', '#4db6ac', '#fff176', '#90a4ae', '#ff8a65', '#9575cd'];

function render(t: number, players: Map<number, Player>, shards: CrowdShards, ups: number[], s: Sample): string {
  const S = 6, M = 64 * S, TOP = 74, color = (h: string) => PALETTE[shards.shards.indexOf(h) % PALETTE.length]!;
  let g = `<rect x="10" y="${TOP}" width="${M}" height="${M}" fill="#10141c"/>`;
  for (const p of players.values()) g += `<circle cx="${10 + p.x * S}" cy="${TOP + p.y * S}" r="1.6" fill="${color(shards.ownerOf(p.id))}"/>`;
  g += `<circle cx="${10 + 32 * S}" cy="${TOP + 32 * S}" r="10" fill="#e53935" stroke="#fff" stroke-width="2"/><text x="${10 + 32 * S + 14}" y="${TOP + 32 * S + 4}" fill="#fff" font-size="12" font-family="sans-serif">boss (anchor: ${shards.anchor()})</text>`;
  // Upload of each host, against what a home connection uploads comfortably.
  const bx = M + 40, bw = 360, top = Math.max(HOME_UP * 1.3, ...ups), y = (v: number) => TOP + M - (v / top) * M;
  let b = `<rect x="${bx}" y="${TOP}" width="${bw}" height="${M}" fill="#10141c"/>`;
  const w = Math.max(2, Math.floor((bw - 20) / Math.max(ups.length, 1)) - 1);
  ups.forEach((u, i) => (b += `<rect x="${bx + 10 + i * (w + 1)}" y="${y(u)}" width="${w}" height="${TOP + M - y(u)}" fill="${PALETTE[i % PALETTE.length]}"/>`));
  b += `<line x1="${bx}" x2="${bx + bw}" y1="${y(HOME_UP)}" y2="${y(HOME_UP)}" stroke="#ffffffaa" stroke-dasharray="5 4"/><text x="${bx + 8}" y="${y(HOME_UP) - 6}" fill="#ddd" font-size="11" font-family="sans-serif">home upload, 4 Mbit/s</text>`;
  b += `<text x="${bx}" y="${TOP - 8}" fill="#e8e8e8" font-size="13" font-family="sans-serif">Upload of each host (one bar per host)</text><text x="10" y="${TOP - 8}" fill="#e8e8e8" font-size="13" font-family="sans-serif">Players (colour = the host that simulates them)</text>`;
  const kb = (v: number) => `${Math.round(v / 1000)} KB/s`;
  const head = `<text x="10" y="24" fill="#e8e8e8" font-size="16" font-family="sans-serif">t = ${Math.floor(t)} s · ${s.players} players in one spot · ${s.shards} hosts</text>`
    + `<text x="10" y="44" fill="#bbb" font-size="13" font-family="sans-serif">Busiest host uploads ${kb(s.maxUp)}; one host for the whole crowd would upload ${kb(s.singleUp)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${bx + bw + 12}" height="${M + TOP + 12}"><rect width="100%" height="100%" fill="#0b0e14"/>${head}${g}${b}</svg>`;
}

function chart(samples: Sample[]): string {
  const W = 760, H = 260, L = 60, T = 30, tmax = samples.at(-1)!.t, x = (t: number) => L + (t / tmax) * (W - L - 20);
  const top = 2_000_000, y = (v: number) => T + H - (Math.min(v, top) / top) * H;
  const line = (f: (s: Sample) => number, c: string) => `<polyline fill="none" stroke="${c}" stroke-width="2" points="${samples.map((s) => `${x(s.t)},${y(f(s))}`).join(' ')}"/>`;
  const pmax = Math.max(...samples.map((s) => s.players)), py = (v: number) => T + H - (v / pmax) * H * 0.7;
  let g = `<rect x="${L}" y="${T}" width="${W - L - 20}" height="${H}" fill="#10141c"/>`;
  g += `<polyline fill="#4fc3f722" stroke="#4fc3f7" stroke-width="1" points="${x(0)},${T + H} ${samples.map((s) => `${x(s.t)},${py(s.players)}`).join(' ')} ${x(tmax)},${T + H}"/>`;
  g += line((s) => s.singleUp, '#e57373') + line((s) => s.maxUp, '#aed581');
  g += `<text x="${W - 24}" y="${py(pmax) - 4}" fill="#4fc3f7" font-size="10" text-anchor="end" font-family="sans-serif">${pmax} players</text>`;
  g += `<line x1="${L}" x2="${W - 20}" y1="${y(HOME_UP)}" y2="${y(HOME_UP)}" stroke="#ffffffaa" stroke-dasharray="5 4"/>`;
  for (const v of [0, 500_000, 1_000_000, 1_500_000, 2_000_000]) g += `<text x="${L - 6}" y="${y(v) + 4}" fill="#aaa" font-size="10" text-anchor="end" font-family="sans-serif">${v / 1e6} MB/s</text>`;
  for (const t of [0, 30, 60, 90]) g += `<text x="${x(t)}" y="${T + H + 14}" fill="#aaa" font-size="10" text-anchor="middle" font-family="sans-serif">${t} s</text>`;
  const legend = [['#4fc3f7', `players in the spot (up to ${pmax})`], ['#e57373', 'one host for the whole crowd (off the chart: up to ' + Math.round(Math.max(...samples.map((s) => s.singleUp)) / 1e6) + ' MB/s)'], ['#aed581', 'busiest host with CrowdShards'], ['#ffffffaa', 'home upload, 4 Mbit/s']];
  legend.forEach(([c, txt], i) => (g += `<rect x="${L + 10}" y="${T + 10 + i * 16}" width="10" height="10" fill="${c}"/><text x="${L + 26}" y="${T + 19 + i * 16}" fill="#ddd" font-size="11" font-family="sans-serif">${txt}</text>`));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H + T + 26}"><rect width="100%" height="100%" fill="#0b0e14"/><text x="${L}" y="20" fill="#e8e8e8" font-size="14" font-family="sans-serif">Upload of the busiest host, as the crowd comes and goes</text>${g}</svg>`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = crowd(7, Number(process.argv[2] ?? 100));
  const kb = (v: number) => `${Math.round(v / 1000)} KB/s`;
  for (const s of r.samples.filter((_, i) => i % 10 === 0 || i === 50)) console.log(`t=${String(Math.floor(s.t)).padStart(2)} s  players ${String(s.players).padStart(4)}  hosts ${String(s.shards).padStart(2)}  most per host ${s.maxOwn}  busiest host up ${kb(s.maxUp)} down ${kb(s.maxDown)}  (one host for all: up ${kb(s.singleUp)})`);
  console.log(`actions across hosts: ${r.sent} sent, ${r.applied} applied, ${r.twice} applied twice, ${r.gaveUp} given up · ${r.handoffs} players changed host · ${r.bossHits} hits on the boss`);
  const dir = new URL('./frames/', import.meta.url);
  mkdirSync(dir, { recursive: true });
  for (const [k, svg] of Object.entries(r.frames)) writeFileSync(new URL(`crowd-${k}.svg`, dir), svg);
  writeFileSync(new URL('crowd-chart.svg', dir), r.chart);
}
