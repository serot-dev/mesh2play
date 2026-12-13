// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { createHub } from '@mesh2play/hub';
import { Mesh2Play } from '@mesh2play/sdk';
import { joinWorld, own, presence, type Connect, type RoomLinks, type World } from 'mesh2play';

/** Players of one room on one bus, delivering on the next turn of the event loop (as a network would). */
class Bus {
  private readonly members = new Map<string, { room: string; msg: Set<(f: string, m: unknown) => void>; status: Set<(p: string, s: 'open' | 'closed') => void> }>();
  /** Lets an outsider (with no seat) talk to `me` directly, as a neighbour might introduce it. */
  inject(from: string, to: string, msg: unknown): void {
    for (const fn of this.members.get(to)?.msg ?? []) fn(from, structuredClone(msg));
  }
  connect: Connect = async ({ room, me }) => {
    const self = { room, msg: new Set<(f: string, m: unknown) => void>(), status: new Set<(p: string, s: 'open' | 'closed') => void>() };
    const others = () => [...this.members].filter(([id, m]) => id !== me && m.room === room);
    this.members.set(me, self);
    setTimeout(() => {
      for (const [id, m] of others()) {
        for (const fn of m.status) fn(me, 'open');
        for (const fn of self.status) fn(id, 'open');
      }
    });
    const send = (to: string, msg: unknown) => {
      const m = this.members.get(to);
      if (!m || m.room !== room || !this.members.has(me)) return false;
      const copy = structuredClone(msg);
      setTimeout(() => {
        if (this.members.get(me) === self) for (const fn of m.msg) fn(me, copy);
      });
      return true;
    };
    const links: RoomLinks = {
      send,
      broadcast: (msg) => others().filter(([id]) => send(id, msg)).length,
      onMessage: (fn) => (self.msg.add(fn), () => self.msg.delete(fn)),
      onStatus: (fn) => (self.status.add(fn), () => self.status.delete(fn)),
      get peers() {
        return others().map(([id]) => id);
      },
      route: () => 'direct',
      close: () => {
        if (this.members.get(me) !== self) return;
        this.members.delete(me);
        for (const [, m] of others()) for (const fn of m.status) fn(me, 'closed');
      },
    };
    return links;
  };
}

type Runner = { x: number };
const runner = own<Runner, number>({
  idle: 0,
  spawn: () => ({ x: 0 }),
  step: (r, dx) => ({ x: r.x + dx }),
  isInput: (v): v is number => v === 0 || v === 1 || v === -1,
});
const cursor = presence<{ x: number }>({ rate: 30 });

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Runs every world's frame for `ms` of real time. */
async function play(worlds: World[], ms: number): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    for (const w of worlds) w.frame();
    await wait(10);
  }
}

function setup(clock?: { t: number }) {
  const hub = createHub({
    secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 1e6, guests: { perIpPerHour: 1000 },
    roomTypes: { duel: { max: 2, spectators: 1, visibility: ['public', 'private'], holdSeconds: 5 }, party: { max: 8, visibility: ['public', 'private'] } },
    ...(clock ? { now: () => clock.t } : {}),
  });
  const bus = new Bus();
  const fetch = ((i: RequestInfo | URL, init?: RequestInit) => hub.fetch(new Request(i, init))) as typeof globalThis.fetch;
  const join = async (o: Partial<Parameters<typeof joinWorld>[0]> = {}) => {
    const session = await Mesh2Play.create({ hubUrl: 'http://hub.test', fetch });
    return joinWorld({ hub: session, game: { id: 'test', version: '1' }, things: { runner, cursor }, connect: bus.connect, run: false, now: () => clock?.t ?? Date.now(), ...o });
  };
  return { bus, join };
}

describe('joinWorld', () => {
  it('plays as a guest, enters a room with a seat; players see each other and move without waiting', async () => {
    const { join } = setup();
    const a = await join({ room: { create: { type: 'party', visibility: 'private' } } });
    expect(a.session.account?.guest).toBe(true);
    expect(a.room?.owner).toBe(a.me);
    const b = await join({ room: { join: a.room!.code } });
    await play([a, b], 300);
    expect(a.players).toEqual([b.me]);
    expect(b.players).toEqual([a.me]);
    const got: unknown[] = [];
    b.on('message', (from, m) => got.push([from === a.me, m]));
    a.send({ hello: 1 });
    a.move(1);
    a.presence<{ x: number }>('cursor').set({ x: 5 });
    await play([a, b], 400);
    expect(got).toEqual([[true, { hello: 1 }]]);
    const seen = b.view<Runner>('runner').get(a.me)!;
    expect(seen.state.x).toBeGreaterThan(10);
    expect(seen.echo).toBe(false);
    expect(b.presence<{ x: number }>('cursor').others.get(a.me)).toEqual({ x: 5 });
    expect(b.net().waits).toBe(0);
    expect(b.net().links).toMatchObject([{ peer: a.me, route: 'direct', echo: false }]);
  });

  it('a hub from before rooms with seats is told apart from a missing room: hub_outdated', async () => {
    const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 1e6, guests: { perIpPerHour: 1000 } });
    // An old hub: everything as before, but no GET /v1/key.
    const fetch = ((i: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(i, init);
      return new URL(req.url).pathname === '/v1/key'
        ? Promise.resolve(new Response(JSON.stringify({ error: 'not_found' }), { status: 404, headers: { 'content-type': 'application/json' } }))
        : hub.fetch(req);
    }) as typeof globalThis.fetch;
    const session = await Mesh2Play.create({ hubUrl: 'http://hub.test', fetch });
    await expect(joinWorld({ hub: session, game: { id: 'test', version: '1' }, things: { runner }, connect: new Bus().connect, run: false })).rejects.toMatchObject({ code: 'hub_outdated', status: 404 });
  });

  it('ignores anyone without a seat, even introduced by a neighbour', async () => {
    const { bus, join } = setup();
    const a = await join({ room: { create: { type: 'party' } } });
    await play([a], 100);
    const intruder = 'e'.repeat(64);
    for (let i = 0; i < 5; i++) bus.inject(intruder, a.me, { t: 'm2p.v', w: `test@1/${a.room!.id}/room`, o: 's', k: 'runner', n: 100 + i, s: { x: 999 }, i: 0 });
    bus.inject(intruder, a.me, { t: 'm2p.seat', seat: { t: 'seat', room: a.room!.id, account: 'x', player: intruder, as: 'player', at: Date.now(), until: Date.now() + 60_000, sig: '0'.repeat(128) } });
    await play([a], 100);
    expect(a.view('runner').has(intruder)).toBe(false);
    expect(a.players).toEqual([]);
  });

  it('a kick reaches everyone: the kicked player is out of every screen and out of the room', async () => {
    const { join } = setup();
    const a = await join({ room: { create: { type: 'party' } } });
    const b = await join({ room: { join: a.room!.code } });
    const c = await join({ room: { join: a.room!.code } });
    await play([a, b, c], 400);
    expect(c.view('runner').has(b.me)).toBe(true);
    const why: unknown[] = [];
    b.on('room', (r, w) => why.push([r, w]));
    const left: unknown[] = [];
    c.on('leave', (p, w) => left.push([p === b.me, w]));
    await a.room!.kick(b.me);
    await play([a, b, c], 400);
    expect(c.view('runner').has(b.me)).toBe(false);
    expect(a.view('runner').has(b.me)).toBe(false);
    expect(left.length).toBeGreaterThanOrEqual(1); // kicked, or its link closed first
    expect(why).toEqual([[null, 'kicked']]);
    expect(b.room).toBe(null);
    expect(a.room!.players).toEqual([a.me, c.me]);
  });

  it('a player who leaves is dropped at once; a spectator watches and controls nothing', async () => {
    const { join } = setup();
    const a = await join({ room: { create: { type: 'duel' } } });
    const b = await join({ room: { join: a.room!.code } });
    const s = await join({ room: { join: a.room!.code, as: 'spectator' } });
    expect(s.room!.seat.as).toBe('spectator');
    a.move(1);
    await play([a, b, s], 400);
    expect([...s.view('runner').keys()].sort()).toEqual([a.me, b.me].sort());
    expect(a.view('runner').has(s.me)).toBe(false);
    await b.room!.leave();
    await play([a, s], 200);
    expect(a.view('runner').has(b.me)).toBe(false);
    expect(s.view('runner').has(b.me)).toBe(false);
    expect(b.room).toBe(null);
  });

  it('a full room gives a place on the waiting list, ready when a place frees', async () => {
    const { join } = setup();
    const a = await join({ room: { create: { type: 'duel' } } });
    const b = await join({ room: { join: a.room!.code } });
    const c = await join();
    const w = await c.rooms.join(a.room!.code);
    expect('ready' in w && w.position).toBe(1);
    await b.room!.leave();
    const room = await (w as { ready: Promise<NonNullable<World['room']>> }).ready;
    expect(room.players).toEqual([a.me, c.me]);
    expect(c.room).toBe(room);
  }, 10_000);

  it('a new match starts every thing again at a shared time', async () => {
    const { join } = setup();
    const a = await join({ room: { quick: { type: 'party', mode: 'm' } } });
    const b = await join({ room: { quick: { type: 'party', mode: 'm' } } });
    expect(b.room!.id).toBe(a.room!.id);
    a.move(1);
    b.move(1);
    await play([a, b], 300);
    const start = a.now() + 200;
    a.match('race-1', { start });
    b.match('race-1', { start });
    await play([a, b], 100);
    expect(a.tick).toBe(0);
    expect(a.view<Runner>('runner').get(a.me)!.state.x).toBe(0);
    a.move(1);
    await play([a, b], 500);
    expect(a.tick).toBeGreaterThan(10);
    expect(Math.abs(a.tick - b.tick)).toBeLessThanOrEqual(2);
    expect(b.view<Runner>('runner').get(a.me)!.state.x).toBeGreaterThan(5);
  });

  it('a seat that lapses (signal gone too long): the others drop it at once; back, it gets in again if there is a place, else it is told', async () => {
    const clock = { t: Date.now() };
    const { join } = setup(clock);
    const renew = (w: World) => (w.room as unknown as { renew(): Promise<void> }).renew();
    const a = await join({ room: { create: { type: 'duel' } } });
    const b = await join({ room: { join: a.room!.code } });
    await play([a, b], 200);
    expect(a.players).toEqual([b.me]);
    // b is gone for 6 s (the room keeps a seat 5 s); a renews meanwhile.
    for (let k = 0; k < 3; k++) {
      clock.t += 2000;
      await renew(a);
    }
    expect(a.players).toEqual([]);
    expect(a.room!.players).toEqual([a.me]);
    // b is back: its seat lapsed, but there is a place: in again, and the others see it again.
    await renew(b);
    expect(b.room).not.toBe(null);
    await play([a, b], 200);
    expect(a.players).toEqual([b.me]);
    // Gone again, and this time someone takes the place meanwhile: b is told it lapsed.
    for (let k = 0; k < 3; k++) {
      clock.t += 2000;
      await renew(a);
    }
    const c = await join({ room: { join: a.room!.code } });
    expect(c.room!.players).toEqual([a.me, c.me]);
    const why: unknown[] = [];
    b.on('room', (r, w) => why.push([r, w]));
    await renew(b);
    expect(why).toEqual([[null, 'lapsed']]);
    expect(b.room).toBe(null);
  });
});
