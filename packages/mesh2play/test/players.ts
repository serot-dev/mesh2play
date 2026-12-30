// Mesh2Play — developed by Serot.Dev — MIT License
/** Several players of a game in one process: a real hub, and a bus instead of the network. */
import { HubClient, type HubStatusView } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';
import { Mesh2Play, joinWorld, own, presence, type Connect, type GameLinks, type World } from 'mesh2play';
import { estimate, type Coord } from '@mesh2play/weave';

type Member = {
  /** '' (nowhere), 'w' (the open world), 'r:<room>' or 'a:<room>' (a big room, by areas). */
  scene: string;
  /** In the open world: the players it asked to link with. */
  asks: Set<string>;
  /** In any scene: the players it keeps a link with for a tree. */
  held: Set<string>;
  msg: Set<(f: string, m: unknown) => void>;
  status: Set<(p: string, s: 'open' | 'closed') => void>;
};

/**
 * The players of a game on one bus, delivering on the next turn of the event loop (as a network
 * would). A room's players all reach each other; in the open world, a pair reaches each other once
 * either side asked for the link.
 */
export class Bus {
  readonly members = new Map<string, Member>();
  /** `delayMs`: how long each message takes (default: the next turn of the event loop). */
  constructor(private readonly delayMs = 0) {}
  /** Where each player is on the Netmap, and where it says it is (a liar), if set. */
  readonly places = new Map<string, Coord>();
  readonly claims = new Map<string, Coord>();
  /** Players on a phone: they carry for nobody, and each says so once linked. */
  readonly phones = new Set<string>();
  /** Players whose messages are lost on the way, for now. */
  readonly muted = new Set<string>();
  /** Messages lost on the way, for now: by who sends them, to whom, and their kind. */
  lost: ((from: string, to: string, kind: string) => boolean) | undefined;
  /** Neighbours on the game's mesh, in any scene: what the hub signs for everybody goes between them, nothing else. */
  readonly near = new Map<string, Set<string>>();
  /** Tells a player the hub's status, as its polls do. */
  readonly hub = new Map<string, (s: HubStatusView) => void>();
  /** Messages sent, by their kind (`t`). */
  readonly sent = new Map<string, number>();
  /** Lets an outsider (with no seat) talk to `me` directly, as a neighbour might introduce it. */
  inject(from: string, to: string, msg: unknown): void {
    for (const fn of this.members.get(to)?.msg ?? []) fn(from, JSON.parse(JSON.stringify(msg)));
  }
  connect: Connect = async ({ me }) => {
    const self: Member = { scene: '', asks: new Set(), held: new Set(), msg: new Set(), status: new Set() };
    const all = this.members, near = this.near, hub = this.hub;
    all.set(me, self);
    const tell = (m: Member | undefined, peer: string, s: 'open' | 'closed') => m?.status.forEach((fn) => fn(peer, s));
    const reach = (to: string) => {
      const m = this.members.get(to);
      if (m && this.members.get(me) === self && (self.held.has(to) || m.held.has(me))) return true;
      if (!m || this.members.get(me) !== self || m.scene !== self.scene) return false;
      if (self.scene.startsWith('r:')) return true;
      return (self.scene === 'w' || self.scene.startsWith('a:')) && (self.asks.has(to) || m.asks.has(me));
    };
    const roommates = () => (self.scene.startsWith('r:') ? [...this.members].filter(([id, m]) => id !== me && m.scene === self.scene).map(([id]) => id) : []);
    const send = (to: string, msg: unknown) => {
      if (!reach(to) && !(this.near.get(me)?.has(to) && ['m2p.bans', 'm2p.pub'].includes(String((msg as { t?: unknown } | null)?.t)))) return false;
      if (this.muted.has(me)) return true;
      const kind = String((msg as { t?: unknown } | null)?.t ?? '');
      this.sent.set(kind, (this.sent.get(kind) ?? 0) + 1);
      if (this.lost?.(me, to, kind)) return true;
      const copy = JSON.parse(JSON.stringify(msg)) as unknown; // as on the real links
      setTimeout(() => {
        if (this.members.get(me) === self) for (const fn of this.members.get(to)?.msg ?? []) fn(me, copy);
      }, this.delayMs);
      return true;
    };
    const links: GameLinks = {
      send,
      broadcast: (msg) => roommates().filter((id) => send(id, msg)).length,
      onMessage: (fn) => (self.msg.add(fn), () => self.msg.delete(fn)),
      onStatus: (fn) => (self.status.add(fn), () => self.status.delete(fn)),
      get peers() {
        // Open links: those asked for or held that reach (not one that left).
        return self.scene === 'w' || self.scene.startsWith('a:') ? [...new Set([...self.asks, ...self.held])].filter(reach) : roommates();
      },
      route: () => 'direct',
      placeOf: (peer) => this.claims.get(peer) ?? this.places.get(peer),
      rttOf: (peer) => (this.places.has(me) && this.places.has(peer) ? estimate(this.places.get(me)!, this.places.get(peer)!) : undefined),
      carries: (peer) => !this.phones.has(peer),
      enter: async (scene) => {
        const key = scene === null ? '' : scene === 'world' ? 'w' : `${scene.areas ? 'a' : 'r'}:${scene.room}`;
        if (key === self.scene) return;
        for (const id of roommates()) {
          tell(self, id, 'closed');
          tell(this.members.get(id), me, 'closed');
        }
        self.scene = key;
        self.asks.clear();
        setTimeout(() => {
          for (const id of roommates()) {
            tell(this.members.get(id), me, 'open');
            tell(self, id, 'open');
          }
        });
      },
      get contacts() {
        return self.scene === 'w' || self.scene.startsWith('a:') ? [...all].filter(([id, m]) => id !== me && m.scene === self.scene).map(([id]) => id) : [];
      },
      connect: (peer) => {
        if ((self.scene !== 'w' && !self.scene.startsWith('a:')) || self.asks.has(peer)) return;
        self.asks.add(peer);
        setTimeout(() => {
          if (!reach(peer)) return;
          tell(self, peer, 'open');
          tell(this.members.get(peer), me, 'open');
        });
      },
      release: (peer) => void self.asks.delete(peer),
      hold: (peer) => {
        if (self.held.has(peer)) return;
        self.held.add(peer);
        setTimeout(() => {
          if (!reach(peer)) return;
          tell(self, peer, 'open');
          tell(this.members.get(peer), me, 'open');
        });
      },
      unhold: (peer) => void self.held.delete(peer),
      get neighbours() {
        return [...(near.get(me) ?? [])];
      },
      onHub: (fn) => (hub.set(me, fn), () => void hub.delete(me)),
      close: () => {
        if (this.members.get(me) !== self) return;
        const near = [...roommates(), ...[...this.members.keys()].filter((id) => id !== me && reach(id))];
        this.members.delete(me);
        for (const id of near) tell(this.members.get(id), me, 'closed');
      },
    };
    return links;
  };
}

export type Runner = { x: number };
export const runner = own<Runner, number>({
  idle: 0,
  spawn: () => ({ x: 0 }),
  step: (r, dx) => ({ x: r.x + dx }),
  isInput: (v): v is number => v === 0 || v === 1 || v === -1,
});
export const cursor = presence<{ x: number }>({ rate: 30 });

export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Runs every world's frame for `ms` of real time. */
export async function play(worlds: World[], ms: number): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    for (const w of worlds) w.frame();
    await wait(10);
  }
}

export const ADMIN = 'admin-token-123';

export function setup(clock?: { t: number }, delayMs = 0) {
  const hub = createHub({
    secret: 's'.repeat(40), adminToken: ADMIN, bcryptCost: 4, ratePerMinute: 1e6, guests: { perIpPerHour: 1000 }, committeeValuePerHour: 1000, witnessedValuePerHour: 5000, committeeSpaces: ['sleep'],
    roomTypes: { duel: { max: 2, spectators: 1, visibility: ['public', 'private'], holdSeconds: 5 }, party: { max: 8, visibility: ['public', 'private'] }, royale: { max: 100, visibility: ['public', 'private'] } },
    ...(clock ? { now: () => clock.t } : {}),
  });
  const bus = new Bus(delayMs);
  const fetch = ((i: RequestInfo | URL, init?: RequestInit) => hub.fetch(new Request(i, init))) as typeof globalThis.fetch;
  const join = async (o: Partial<Parameters<typeof joinWorld>[0]> & { account?: boolean } = {}) => {
    const session = await Mesh2Play.create({ hubUrl: 'http://hub.test', fetch });
    // (A player with an account: what a guest is given is never kept.)
    if (o.account) await session.register(`p${Math.random().toString(36).slice(2)}@test.dev`, 'a-good-password');
    return joinWorld({ hub: session, app: { id: 'test', version: '1' }, things: { runner, cursor }, connect: bus.connect, run: false, now: () => clock?.t ?? Date.now(), ...o });
  };
  return { bus, join, fetch, admin: new HubClient({ url: 'http://hub.test', fetch }) };
}

/** Runs every world's frame, `ms` of the clock in steps of 50 ms (each a turn of the event loop for the messages). */
export async function fast(worlds: World[], clock: { t: number }, ms: number): Promise<void> {
  for (let t = 0; t < ms; t += 50) {
    clock.t += 50;
    for (const w of worlds) w.frame();
    await wait(0);
  }
}

export type Walker = { x: number; y: number; hp: number };
/** A walker in an open world: its input is how far it steps each tick; a hit lands if the shot was within 3 of where it was when the shooter saw it. */
export const shots: { seen?: number; then?: Walker; now: Walker }[] = [];
export const walker = own<Walker, { dx: number; dy: number; at?: [number, number] }>({
  idle: { dx: 0, dy: 0 },
  spawn: () => ({ x: 0, y: 0, hp: 100 }),
  step: (w, i) => (i.at ? { ...w, x: i.at[0], y: i.at[1] } : { ...w, x: w.x + i.dx, y: w.y + i.dy }),
  position: (w) => w,
  affect: (w, a, ctx) => {
    const then = a.seen !== undefined ? ctx.at(a.seen) : undefined;
    shots.push({ ...(a.seen !== undefined ? { seen: a.seen } : {}), ...(then ? { then } : {}), now: w });
    const aim = a.data as { x: number; y: number };
    return then && Math.hypot(then.x - aim.x, then.y - aim.y) <= 3 ? { ...w, hp: w.hp - 10 } : w;
  },
});

export type Ghost = { x: number; y: number };
/** In a fog: seen only within 60 (and the viewer's place is rough: `spread` more). */
export const ghost = own<Ghost, { at?: [number, number] }>({
  idle: {},
  spawn: () => ({ x: 0, y: 0 }),
  step: (g, i) => (i.at ? { x: i.at[0], y: i.at[1] } : g),
  position: (g) => g,
  far: () => 'shape',
  visibleTo: (g, v) => !!v.place && Math.hypot(g.x - v.place.x, g.y - v.place.y) <= 60 + v.spread,
});

export type Dragon = { hp: number; hits: number };
export const dragon = {
  importance: 'high' as const,
  spawn: (): Dragon => ({ hp: 10_000, hits: 0 }),
  step: (d: Dragon, acts: readonly { data: { damage: number } }[]): Dragon => ({ hp: d.hp - acts.reduce((n, a) => n + a.data.damage, 0), hits: d.hits + acts.length }),
};
