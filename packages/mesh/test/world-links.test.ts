// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import type { ClientStatus, SendOptions } from '@mesh2play/net';
import { WorldLinks, type WorldRoom } from '@mesh2play/mesh';

/**
 * Signalling rooms and links between players, in memory. Each player has its own links per room, as
 * with one PeerLinks per room; a link connects two players in the same room.
 */
class Rooms {
  readonly present = new Map<string, Set<string>>();
  readonly links = new Map<string, RoomLinks>(); // `${room}|${me}`
  readonly signals = new Map<string, Set<(m: unknown) => void>>();
  /** Links ever opened, as `room:a-b`, to count handshakes. */
  readonly opened: string[] = [];
  starts = 0;
  /** Links take a turn of the event loop to open, as real ones do (with handshakes in flight). */
  slow = false;
  /** Rooms that refuse everyone (full). */
  readonly refuse = new Set<string>();
  room(room: string, me: string, accept: (r: string) => boolean): WorldRoom {
    const links = new RoomLinks(this, room, me, accept);
    this.links.set(`${room}|${me}`, links);
    const key = `${room}|${me}`;
    return {
      links,
      signaler: {
        start: async () => {
          this.starts++;
          if (this.refuse.has(room)) throw new Error('full');
          const set = this.present.get(room) ?? new Set<string>();
          set.add(me);
          this.present.set(room, set);
          return [...set];
        },
        stop: () => this.present.get(room)?.delete(me),
        send: (m: unknown) => {
          const to = (m as { to: string }).to;
          if (!this.present.get(room)?.has(to)) return;
          const copy = { ...(m as object), from: me };
          setTimeout(() => this.signals.get(`${room}|${to}`)?.forEach((fn) => fn(copy)));
        },
        onMessage: (fn: (m: unknown) => void) => {
          const set = this.signals.get(key) ?? new Set();
          set.add(fn);
          this.signals.set(key, set);
          return () => set.delete(fn);
        },
      },
    };
  }
}

class RoomLinks {
  readonly peers = new Set<string>();
  private readonly msgFns = new Set<(f: string, m: unknown) => void>();
  private readonly statusFns = new Set<(p: string, s: ClientStatus) => void>();
  constructor(private readonly w: Rooms, private readonly room: string, private readonly me: string, private readonly accept: (r: string) => boolean) {}
  get open() {
    return [...this.peers].sort();
  }
  connect(p: string) {
    const other = this.w.links.get(`${this.room}|${p}`);
    if (!other || this.peers.has(p) || !this.w.present.get(this.room)?.has(p) || !other.accept(this.me)) return undefined as never;
    this.w.opened.push(`${this.room}:${[this.me, p].sort().join('-')}`);
    const open = () => {
      this.peers.add(p);
      other.peers.add(this.me);
    };
    if (!this.w.slow) open();
    setTimeout(() => {
      if (this.w.slow) open();
      this.statusFns.forEach((fn) => fn(p, 'open'));
      other.statusFns.forEach((fn) => fn(this.me, 'open'));
    });
    return undefined as never;
  }
  send(p: string, m: unknown, _o?: SendOptions) {
    if (!this.peers.has(p)) return false;
    const copy = structuredClone(m);
    setTimeout(() => this.w.links.get(`${this.room}|${p}`)?.msgFns.forEach((fn) => fn(this.me, copy)));
    return true;
  }
  onMessage(fn: (f: string, m: unknown) => void) {
    this.msgFns.add(fn);
    return () => this.msgFns.delete(fn);
  }
  onStatus(fn: (p: string, s: ClientStatus) => void) {
    this.statusFns.add(fn);
    return () => this.statusFns.delete(fn);
  }
  close() {
    for (const p of this.peers) {
      const other = this.w.links.get(`${this.room}|${p}`);
      other?.peers.delete(this.me);
      setTimeout(() => other?.statusFns.forEach((fn) => fn(this.me, 'closed')));
    }
    this.peers.clear();
    this.w.links.delete(`${this.room}|${this.me}`);
  }
}

const settle = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 2));
};

/** A world: hosts are players whose id starts with "host"; players connect only to hosts. */
function world() {
  const rooms = new Rooms();
  const timers: { at: number; fn: () => void; done: boolean }[] = [];
  const clock = { t: 0 };
  const run = async (until: number) => {
    clock.t = until;
    for (const t of timers.filter((x) => !x.done && x.at <= until).sort((a, b) => a.at - b.at)) {
      t.done = true;
      t.fn();
      await settle();
    }
    await settle();
  };
  const node = (me: string, o: { stagger?: number; random?: () => number } = {}) => {
    const got: [string, unknown][] = [];
    const w = new WorldLinks({
      hub: {} as never,
      me,
      network: false,
      staggerMs: o.stagger ?? 2000,
      lingerMs: 10_000,
      random: o.random ?? (() => 0.5),
      targets: (_room, present) => (me.startsWith('host') ? present : present.filter((p) => p.startsWith('host'))),
      createRoom: (room, accept) => rooms.room(room, me, accept),
      weave: { now: () => clock.t, setInterval: () => 0, clearInterval: () => {} },
      now: () => clock.t,
      setTimeout: (fn, ms) => (timers.push({ at: clock.t + ms, fn, done: false }), timers.length - 1),
      clearTimeout: (h) => {
        if (timers[h as number]) timers[h as number]!.done = true;
      },
      setInterval: () => 0,
      clearInterval: () => {},
    });
    w.onMessage((from, m) => got.push([from, m]));
    return { w, got };
  };
  return { rooms, run, node, clock };
}

describe('WorldLinks', () => {
  it('a player near a border is already connected to the next host when it crosses', async () => {
    const { run, node } = world();
    const hostA = node('hostA'), hostB = node('hostB'), p = node('p');
    hostA.w.want(['A']);
    hostB.w.want(['B']);
    await run(0);
    p.w.want(['A']); // in sector A, far from the border
    await run(0);
    expect(p.w.route('hostA')).toBe('direct');
    p.w.want(['A', 'B']); // within the ghost margin of B: B is joined in advance (after the stagger)
    await run(999);
    expect(p.w.rooms).toEqual(['A']); // still waiting its turn (random 0.5 × 2 s)
    await run(1000);
    expect(p.w.rooms).toEqual(['A', 'B']);
    expect(p.w.route('hostB')).toBe('direct');
    // It crosses: inputs go to host B at once, over a link that is already open.
    p.w.want(['B', 'A']);
    expect(p.w.send('hostB', { input: 1 }, { reliable: false })).toBe(true);
    await run(1000);
    expect(hostB.got).toEqual([['p', { input: 1 }]]);
  });

  it('a host met in two rooms is linked once, and a room left behind is kept a while, then left', async () => {
    const { rooms, run, node } = world();
    const host = node('hostAB'), p = node('p');
    host.w.want(['A', 'B']); // one host for two areas
    await run(0);
    p.w.want(['A', 'B']);
    await run(2000);
    expect(rooms.opened.filter((l) => l.endsWith('hostAB-p'))).toHaveLength(1); // one handshake, not two
    p.w.want(['A']); // walked away from B
    await run(5000);
    expect(p.w.rooms).toEqual(['A', 'B']); // not left at once
    p.w.want(['A', 'B']); // back towards the border before the linger ends: nothing to redo
    await run(20_000);
    expect(p.w.rooms).toEqual(['A', 'B']);
    p.w.want(['A']);
    await run(31_000);
    expect(p.w.rooms).toEqual(['A']); // left after the linger
    expect(p.w.route('hostAB')).toBe('direct'); // and still linked to the host, through A
  });

  it('when the room a peer was linked in is left, the link moves to another room it is in', async () => {
    const { rooms, run, node } = world();
    const host = node('hostAB'), p = node('p');
    host.w.want(['A', 'B']);
    await run(0);
    p.w.want(['A', 'B']);
    await run(2000);
    const linkedIn = rooms.opened.find((l) => l.endsWith('hostAB-p'))!.split(':')[0]!;
    const other = linkedIn === 'A' ? 'B' : 'A';
    p.w.want([other]);
    await run(20_000);
    expect(p.w.rooms).toEqual([other]);
    expect(rooms.opened.filter((l) => l.endsWith('hostAB-p'))).toEqual([`${linkedIn}:hostAB-p`, `${other}:hostAB-p`]);
    expect(p.w.route('hostAB')).toBe('direct');
    p.w.send('hostAB', { still: true });
    await run(20_001);
    expect(host.got.at(-1)).toEqual(['p', { still: true }]);
  });

  it('a crowd arriving at once spreads its handshakes over the stagger window', async () => {
    const { rooms, run, node } = world();
    const host = node('hostS');
    host.w.want(['spawn']);
    await run(0);
    const crowd = Array.from({ length: 50 }, (_, i) => {
      let r = i / 50; // each player its own random wait
      const n = node(`p${i}`, { random: () => r });
      n.w.want(['home']); // where they were
      return { n, set: (x: number) => (r = x) };
    });
    await run(0);
    const before = rooms.starts;
    for (const c of crowd) c.n.w.want(['spawn']); // an event teleports everyone to the spawn point
    await run(0);
    const atOnce = rooms.starts - before;
    await run(2000);
    expect(atOnce).toBeLessThanOrEqual(1); // not 50 joins in the same instant
    expect(rooms.starts - before).toBe(50); // all of them within 2 s
    expect(host.w.open).toHaveLength(50);
  });

  it('two rooms joined together start one handshake with a host that is in both', async () => {
    // Found reviewing: only open links were checked, so while both handshakes were in flight each
    // room started its own.
    const { rooms, run, node } = world();
    rooms.slow = true;
    const host = node('hostAB'), p = node('p');
    host.w.want(['A', 'B']);
    await run(0);
    p.w.want(['A', 'B']); // the first areas are joined at once, together
    await run(0);
    await run(10);
    expect(rooms.opened.filter((l) => l.endsWith('hostAB-p'))).toHaveLength(1);
    expect(p.w.route('hostAB')).toBe('direct');
  });

  it('a room that refuses the player is not asked again on every call, only after a while', async () => {
    const { rooms, run, node, clock } = world();
    rooms.refuse.add('full');
    const p = node('p');
    p.w.want(['full']);
    await run(0);
    for (let t = 100; t < 5000; t += 100) {
      p.w.want(['full']); // the game calls it on every tick
      await run(t);
    }
    expect(rooms.starts).toBe(1);
    clock.t = 10_500;
    p.w.want(['full']);
    await run(13_000);
    expect(rooms.starts).toBe(2);
  });

  it('reports how many players it reaches directly, to choose hosts that are well connected', async () => {
    const { run, node } = world();
    const host = node('hostA'), p1 = node('p1'), p2 = node('p2');
    host.w.want(['A']);
    await run(0);
    p1.w.want(['A']);
    p2.w.want(['A']);
    await run(0);
    await run(10);
    expect(host.w.directs).toBe(2);
    expect(p1.w.directs).toBe(1);
  });
});
