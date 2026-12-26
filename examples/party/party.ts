// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Party: a tiny 4-player Netplay game (move, grab the coin) over in-memory
 * links with latency and loss. Used to try "what if…" situations with a few
 * clients and to render what every screen shows, side by side.
 */
import type { Netplay } from '@mesh2play/verified';

export type In = { dx: number; dy: number };
export interface PartyState { tick: number; pos: Record<string, [number, number]>; coin: Record<string, [number, number]>; score: Record<string, number> }

/** Deterministic rules: integers only, players in a fixed order. */
export class PartySim {
  state: PartyState;
  constructor(players: string[]) {
    this.state = { tick: 0, pos: {}, coin: {}, score: {} };
    players.forEach((p, i) => {
      this.state.pos[p] = [10 + 80 * (i % 2), 10 + 80 * Math.floor(i / 2)];
      this.state.score[p] = 0;
      this.state.coin[p] = [20 + 60 * (i % 2), 80 - 60 * Math.floor(i / 2)];
    });
  }
  snapshot() { return structuredClone(this.state); }
  restore(s: unknown) { this.state = structuredClone(s as PartyState); }
  step(inputs: Readonly<Record<string, In>>) {
    const s = this.state;
    s.tick++;
    for (const p of Object.keys(s.pos).sort()) {
      const i = inputs[p] ?? { dx: 0, dy: 0 }, at = s.pos[p]!;
      at[0] = Math.max(0, Math.min(100, at[0] + Math.sign(i.dx)));
      at[1] = Math.max(0, Math.min(100, at[1] + Math.sign(i.dy)));
      const c = s.coin[p]!; // each player has its own coin
      if (Math.abs(at[0] - c[0]) <= 2 && Math.abs(at[1] - c[1]) <= 2) {
        s.score[p]!++;
        s.coin[p] = [(c[0] * 37 + s.tick * 11) % 97 + 1, (c[1] * 53 + s.tick * 7) % 97 + 1]; // next coin, same on every screen
      }
    }
  }
}

/** A bot: walks to its own coin, as its own screen shows it. */
export const bot = (s: PartyState, me: string): In => ({ dx: Math.sign(s.coin[me]![0] - s.pos[me]![0]), dy: Math.sign(s.coin[me]![1] - s.pos[me]![1]) });

export interface Peer { id: string; sim: PartySim; play: Netplay<In>; alive: boolean }

/** In-memory network: per-player one-way delay (frames) and loss on the fast lane. */
export function network(ids: string[], delay: Record<string, number>, loss = 0.1, seed = 1) {
  let frame = 0, r = seed;
  const rnd = () => ((r = (r * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const queue: { at: number; to: string; from: string; msg: unknown }[] = [];
  const handlers = new Map<string, (from: string, msg: unknown) => void>();
  const down = new Set<string>();
  const links = (me: string) => ({
    broadcast: (msg: unknown, opts?: { reliable?: boolean }) => {
      if (down.has(me)) return 0;
      for (const to of ids) {
        if (to === me || (opts?.reliable === false && rnd() < loss)) continue;
        queue.push({ at: frame + (delay[me] ?? 2) + (delay[to] ?? 2), to, from: me, msg: structuredClone(msg) });
      }
      return ids.length - 1;
    },
    onMessage: (fn: (from: string, msg: unknown) => void) => (handlers.set(me, fn), () => handlers.delete(me)),
  });
  return {
    links,
    /** Cuts a player off: nothing in or out (a crash, a closed tab, a dead router). */
    cut: (id: string) => down.add(id),
    /** Brings it back (what it sent meanwhile is lost). */
    restore: (id: string) => down.delete(id),
    deliver(now: number) {
      frame = now;
      for (const m of queue.filter((q) => q.at <= now)) if (!down.has(m.to)) handlers.get(m.to)?.(m.from, m.msg);
      queue.splice(0, queue.length, ...queue.filter((q) => q.at > now));
    },
  };
}

/** Every screen side by side (SVG). */
export function render(peers: Peer[], title: string): string {
  const S = 2.4, P = 100 * S, color = (id: string) => ({ a: '#4fc3f7', b: '#f06292', c: '#aed581', d: '#ffb74d' })[id] ?? '#ccc';
  const panel = (p: Peer, i: number) => {
    const s = p.sim.state;
    let g = `<g transform="translate(${10 + i * (P + 14)},44)"><rect width="${P}" height="${P}" fill="#10141c"/>`;
    g += `<text x="0" y="-8" fill="#e8e8e8" font-size="13" font-family="sans-serif">${p.alive ? '' : '✕ '}Screen of ${p.id} · tick ${s.tick} · ${Object.entries(s.score).map(([k, v]) => `${k}:${v}`).join(' ')}</text>`;
    for (const [id, [x, y]] of Object.entries(s.coin)) g += `<rect x="${(x - 2) * S}" y="${(y - 2) * S}" width="${4 * S}" height="${4 * S}" fill="none" stroke="${color(id)}" stroke-width="2"/>`;
    for (const [id, [x, y]] of Object.entries(s.pos)) g += `<circle cx="${x * S}" cy="${y * S}" r="${id === p.id ? 7 : 5}" fill="${color(id)}" ${id === p.id ? 'stroke="#fff" stroke-width="2"' : ''}/>`;
    return g + '</g>';
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${10 + peers.length * (P + 14)}" height="${P + 54}"><rect width="100%" height="100%" fill="#0b0e14"/>` +
    `<text x="10" y="18" fill="#e8e8e8" font-size="14" font-family="sans-serif">${title}</text>${peers.map(panel).join('')}</svg>`;
}
