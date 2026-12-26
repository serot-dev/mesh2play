// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it, vi } from 'vitest';
import { createHub } from '@mesh2play/hub/server';
import { Mesh2Play, joinWorld, own, shared, type World } from 'mesh2play';
import { fnv1a } from '@mesh2play/core';
import { ADMIN, Bus, fast, play, runner, setup, wait, type Runner } from './players';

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

  it('a player who left, or was kicked, and comes back to the room is seen again, with its things', async () => {
    const { join } = setup();
    const a = await join({ room: { create: { type: 'party' } } });
    const b = await join({ room: { join: a.room!.code } });
    const code = a.room!.code;
    for (const out of [() => b.room!.leave(), () => a.room!.kick(b.me), () => b.room!.leave()]) {
      await play([a, b], 300);
      expect(a.view('runner').has(b.me)).toBe(true);
      await out();
      await play([a, b], 300);
      expect(a.view('runner').has(b.me)).toBe(false);
      expect(a.players).toEqual([]); // at once, not at its next look at the room
      await b.rooms.join(code);
      b.move(1);
      await play([a, b], 1000);
      expect(a.players).toEqual([b.me]);
    }
    expect(a.view<Runner>('runner').get(b.me)?.state.x).toBeGreaterThan(5);
    expect(b.view('runner').has(a.me)).toBe(true);
  });

  it('one account, one place in a room: entering it on another device (or in another tab) takes the place there, and the first is told', async () => {
    const { join, fetch } = setup();
    const a = await join({ room: { create: { type: 'party' } } });
    const [computer, phone] = [await Mesh2Play.create({ hubUrl: 'http://hub.test', fetch }), await Mesh2Play.create({ hubUrl: 'http://hub.test', fetch })];
    await computer.register('two@test.dev', 'a-good-password');
    await phone.login('two@test.dev', 'a-good-password');
    const b = await join({ hub: computer, room: { join: a.room!.code } });
    await play([a, b], 300);
    const out: unknown[] = [], seen: unknown[] = [];
    b.on('room', (r, why) => out.push([r, why]));
    a.on('leave', (p) => seen.push(['leave', p]));
    a.on('join', (p) => seen.push(['join', p]));
    const p = await join({ hub: phone, room: { join: a.room!.code } });
    expect(p.me).not.toBe(b.me);
    await play([a, b, p], 1500);
    expect(out).toEqual([[null, 'elsewhere']]);
    expect(a.players).toEqual([p.me]);
    expect(seen).toEqual([['leave', b.me], ['join', p.me]]);
    expect([...a.view('runner').keys()].sort()).toEqual([a.me, p.me].sort());
    expect([...p.room!.players].sort()).toEqual([a.me, p.me].sort());
    // Its closing the game there does not take the place from the phone.
    await b.leave();
    expect((await p.session.hub!.room(p.room!.id)).room.members).toHaveLength(2);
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

type Walker = { x: number; y: number; hp: number };
/** A walker in an open world: its input is how far it steps each tick; a hit lands if the shot was within 3 of where it was when the shooter saw it. */
const shots: { seen?: number; then?: Walker; now: Walker }[] = [];
const walker = own<Walker, { dx: number; dy: number; at?: [number, number] }>({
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

describe('joinWorld: the open world', () => {
  /** Players without a room, each walked to its place first. */
  async function world(places: [number, number][]) {
    const { bus, join } = setup();
    const worlds: World[] = [];
    for (const [x, y] of places) {
      const w = await join({ things: { walker }, sight: 100 });
      w.move({ dx: 0, dy: 0, at: [x, y] });
      w.frame();
      w.move({ dx: 0, dy: 0 });
      worlds.push(w);
    }
    return { bus, worlds };
  }

  it('each player sees those within sight, and nothing of the others reaches it', async () => {
    const { worlds: [a, b, c] } = await world([[0, 0], [50, 0], [500, 0]]);
    expect(a!.scene).toBe('world');
    await play([a!, b!, c!], 1500);
    expect(a!.players).toEqual([b!.me]);
    expect(b!.players).toEqual([a!.me]);
    expect(c!.players).toEqual([]);
    expect([...a!.view('walker').keys()].sort()).toEqual([a!.me, b!.me].sort());
    expect([...c!.view('walker').keys()]).toEqual([c!.me]);
    expect(a!.net().nearby).toBe(1);
    // c walks over: it comes into sight of both; then it walks away again and is gone at once.
    const met: unknown[] = [];
    a!.on('join', (p) => met.push(['join', p === c!.me]));
    a!.on('leave', (p, why) => met.push(['leave', p === c!.me, why]));
    c!.move({ dx: -6, dy: 0 }); // 420 in 70 ticks
    await play([a!, b!, c!], 1200);
    c!.move({ dx: 0, dy: 0 });
    await play([a!, b!, c!], 1000);
    expect(a!.players.includes(c!.me)).toBe(true);
    expect(a!.view<Walker>('walker').get(c!.me)?.state.x).toBeLessThan(100);
    c!.move({ dx: 8, dy: 0 });
    await play([a!, b!, c!], 1000);
    expect(a!.players.includes(c!.me)).toBe(false);
    expect(a!.view('walker').has(c!.me)).toBe(false);
    expect(met).toEqual([['join', true], ['leave', true, 'far']]);
  });

  it('a shot is checked against where the target was when the shooter saw it', async () => {
    const { worlds: [a, b] } = await world([[0, 0], [40, 0]]);
    await play([a!, b!], 1500);
    shots.length = 0;
    b!.move({ dx: 0, dy: 1 }); // b keeps walking
    await play([a!, b!], 300);
    const seen = a!.view<Walker>('walker').get(b!.me)!;
    a!.affect(b!.me, 'shoot', { x: seen.state.x, y: seen.state.y });
    await play([a!, b!], 300);
    expect(shots).toHaveLength(1);
    expect(shots[0]!.seen).toBe(seen.tick);
    expect(shots[0]!.then).toEqual(seen.state); // exactly what a's screen showed
    expect(b!.view<Walker>('walker').get(b!.me)!.state.hp).toBe(90);
    await play([a!, b!], 300);
    expect(a!.view<Walker>('walker').get(b!.me)!.state.hp).toBe(90);
  });

  it('entering a room leaves the open world (the others see it go at once); leaving the room comes back', async () => {
    const { worlds: [a, b] } = await world([[0, 0], [30, 0]]);
    await play([a!, b!], 1500);
    expect(b!.players).toEqual([a!.me]);
    const gone: unknown[] = [];
    b!.on('leave', (p, why) => gone.push([p === a!.me, why]));
    const room = await a!.rooms.create({ type: 'party' });
    expect(a!.scene).toBe('room');
    await play([a!, b!], 300);
    expect(gone).toEqual([[true, 'left']]);
    expect(b!.view('walker').has(a!.me)).toBe(false);
    await room.leave();
    expect(a!.scene).toBe('alone');
    await play([a!, b!], 2500);
    expect(a!.scene).toBe('world');
    expect(b!.players).toEqual([a!.me]);
  });
});

describe('joinWorld: a big room plays by areas', () => {
  it('each player links with and sees only the seated players near it; one that leaves is gone at once', async () => {
    const { bus, join } = setup();
    const at = (w: World, x: number) => w.move({ dx: 0, dy: 0, at: [x, 0] }); // stays there
    const first = await join({ things: { walker }, sight: 120, room: { create: { type: 'royale', visibility: 'private' } } });
    at(first, 0);
    const worlds = [first];
    for (let i = 1; i < 10; i++) {
      const w = await join({ things: { walker }, sight: 120, room: { join: first.room!.code } });
      at(w, i * 50); // a line, 50 apart: each sees two on each side
      worlds.push(w);
    }
    await play(worlds, 2500);
    const name = new Map(worlds.map((w, i) => [w.me, i]));
    for (const [i, w] of worlds.entries()) {
      expect(w.scene).toBe('room');
      const want = [i - 2, i - 1, i + 1, i + 2].filter((j) => j >= 0 && j < 10);
      expect(w.players.map((p) => name.get(p)).sort((a, b) => a! - b!), `player ${i}`).toEqual(want);
      expect([...w.view('walker').keys()].filter((p) => p !== w.me).map((p) => name.get(p)).sort((a, b) => a! - b!)).toEqual(want);
    }
    // Nobody keeps links with the whole room (those asked for a way in are let go after 10 s).
    await play(worlds, 9000);
    const links = worlds.map((w) => [...bus.members.get(w.me)!.asks.keys()].length);
    expect(Math.max(...links)).toBeLessThanOrEqual(6); // of 9
    // Player 5 leaves the room: 3, 4, 6 and 7 see it go at once.
    const gone: unknown[] = [];
    worlds[4]!.on('leave', (p, why) => gone.push([name.get(p), why]));
    await worlds[5]!.room!.leave();
    await play(worlds, 300);
    expect(gone).toEqual([[5, 'left']]);
    expect(worlds[4]!.players.map((p) => name.get(p))).not.toContain(5);
  }, 30_000);
});

type Fighter = { x: number; y: number; hp: number };
/** A fighter: hurt 25 by a blast (the library checks who was inside), 1 by a poke. */
const fighter = own<Fighter, { at?: [number, number] }>({
  idle: {},
  spawn: () => ({ x: 0, y: 0, hp: 100 }),
  step: (f, i) => (i.at ? { ...f, x: i.at[0], y: i.at[1] } : f),
  position: (f) => f,
  far: (f) => ({ hp: f.hp }),
  affect: (f, a) => (a.name === 'blast' ? { ...f, hp: f.hp - 25 } : a.name === 'poke' ? { ...f, hp: f.hp - 1 } : f),
});

describe('joinWorld: crowds', () => {
  async function crowd(places: [number, number][], most: number) {
    const { join } = setup();
    const worlds: World[] = [];
    for (const at of places) {
      const w = await join({ things: { fighter }, sight: 300, crowd: most });
      w.move({ at }); // stays there
      worlds.push(w);
    }
    await play(worlds, 3000);
    return worlds;
  }
  const hp = (w: World) => w.view<Fighter>('fighter').get(w.me)!.state.hp;

  it('beyond the few it sees closely, a player sees more of the crowd through its neighbours, and can act on them', async () => {
    const worlds = await crowd([...Array(12)].map((_, i) => [(i % 4) * 20, Math.floor(i / 4) * 20]), 3);
    const [a] = worlds;
    expect(a!.players).toHaveLength(3);
    const far = a!.crowd();
    expect(far.size).toBeGreaterThanOrEqual(3);
    for (const [id, c] of far) {
      expect(a!.players).not.toContain(id);
      const w = worlds.find((x) => x.me === id)!;
      const at = w.view<Fighter>('fighter').get(id)!.state;
      expect(Math.hypot(c.place.x - at.x, c.place.y - at.y)).toBeLessThan(1);
      expect(c.look).toEqual({ hp: 100 });
    }
    expect(a!.net().crowd).toBe(far.size);
    // Acting on one of the crowd: the neighbour that sees it carries the action (signed by a).
    const target = worlds.find((w) => w.me === [...far.keys()][0])!;
    a!.affect(target.me, 'poke', null);
    await play(worlds, 600);
    expect(hp(target)).toBe(99);
  }, 20_000);

  it('an area action reaches every thing inside it, those beyond the caster\'s links too, once', async () => {
    const worlds = await crowd([...Array(10)].map((_, i) => [i * 30, 0]), 2); // a line, 30 apart
    const [caster] = worlds;
    worlds[0]!.affectArea({ x: 135, y: 0 }, 50, 'blast', null); // reaches 90, 120, 150 and 180
    await play(worlds, 800);
    expect(worlds.map(hp)).toEqual([100, 100, 100, 75, 75, 75, 75, 100, 100, 100]);
    expect([3, 4, 5, 6].filter((i) => caster!.players.includes(worlds[i]!.me)).length).toBeLessThan(4); // not all linked to the caster
  }, 20_000);
});

type Seeker = { x: number; y: number; thermal: boolean };
/** A wall stands at x = 50: a player sees those on its side; through it, with a thermal scope, only a warm shape. */
const seeker = own<Seeker, { at?: [number, number]; thermal?: boolean }>({
  idle: {},
  spawn: () => ({ x: 0, y: 0, thermal: false }),
  step: (s, i) => ({ ...s, ...(i.at ? { x: i.at[0], y: i.at[1] } : {}), ...(i.thermal !== undefined ? { thermal: i.thermal } : {}) }),
  position: (s) => s,
  far: () => ({ warm: true }),
  eyes: (s) => ({ thermal: s.thermal }),
  visibleTo: (s, v) => {
    if (!v.place) return false;
    if (s.x < 50 === v.place.x < 50) return true;
    return (v.eyes as { thermal?: boolean } | undefined)?.thermal ? 'far' : false;
  },
});
type Ghost = { x: number; y: number };
/** In a fog: seen only within 60 (and the viewer's place is rough: `spread` more). */
const ghost = own<Ghost, { at?: [number, number] }>({
  idle: {},
  spawn: () => ({ x: 0, y: 0 }),
  step: (g, i) => (i.at ? { x: i.at[0], y: i.at[1] } : g),
  position: (g) => g,
  far: () => 'shape',
  visibleTo: (g, v) => !!v.place && Math.hypot(g.x - v.place.x, g.y - v.place.y) <= 60 + v.spread,
});

describe('joinWorld: the page in the background', () => {
  it('a player who locks its phone stops at once on every screen, also in a match that starts then, and is back when it looks again', async () => {
    const { bus, join } = setup();
    const page = { visibilityState: 'visible', fns: new Set<() => void>(), addEventListener: (_: string, f: () => void) => void page.fns.add(f), removeEventListener: (_: string, f: () => void) => void page.fns.delete(f) };
    const look = (state: 'visible' | 'hidden') => {
      page.visibilityState = state;
      for (const f of page.fns) f();
    };
    const g = globalThis as { document?: unknown };
    g.document = page;
    const a = await join({ room: { create: { type: 'party', visibility: 'private' } } });
    delete g.document;
    const b = await join({ room: { join: a.room!.code } });
    a.move(1);
    await play([a, b], 300);
    const seen = () => b.view<{ x: number }>('runner').get(a.me)!;
    expect(seen()).toMatchObject({ away: false, input: 1 });
    look('hidden');
    await play([b], 200); // (a sleeps: no frame of its own)
    expect(seen()).toMatchObject({ away: true, input: 0 });
    for (const w of [a, b]) w.match('second');
    await play([a, b], 300);
    expect(seen()).toMatchObject({ away: true });
    look('visible');
    a.move(1);
    await play([a, b], 300);
    expect(seen()).toMatchObject({ away: false, input: 1, echo: false });
    // b leaves while a sleeps, and nothing of it reaches a: the room says so as soon as a is back.
    look('hidden');
    bus.members.delete(b.me);
    await b.leave();
    expect(a.players).toEqual([b.me]);
    look('visible');
    for (let i = 0; i < 50 && a.players.length; i++) await wait(10);
    expect(a.players).toEqual([]);
    await a.leave();
    expect(page.fns.size).toBe(0);
  });
});

describe('Rooms.resume: back into the room after the page was closed or reloaded', () => {
  /** A device: what it stores outlives its pages. `open()` is a page on it; `gone()`, that page going away without leaving. */
  const device = () => {
    const kept = new Map<string, string>(), { bus, join, fetch } = setup();
    const store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
    const open = async () => {
      const hides = new Set<() => void>();
      const g = globalThis as { addEventListener?: unknown; removeEventListener?: unknown };
      const was = [g.addEventListener, g.removeEventListener];
      g.addEventListener = (t: string, f: () => void) => t === 'pagehide' && hides.add(f);
      g.removeEventListener = () => {};
      const world = await join({ hub: await Mesh2Play.create({ hubUrl: 'http://hub.test', fetch, store }) });
      [g.addEventListener, g.removeEventListener] = was;
      return { world, gone: () => hides.forEach((f) => f()) };
    };
    return { bus, join, open };
  };

  it('the same player, in the same room, seen by the others again; and once it leaves on purpose there is nothing to go back to', async () => {
    const { join, open } = device();
    const first = await open();
    expect(await first.world.rooms.resume()).toBeNull();
    const room = await first.world.rooms.create({ type: 'party', visibility: 'private' });
    const b = await join({ room: { join: room.code } });
    await play([first.world, b], 300);
    first.gone();
    await play([b], 300);
    expect(b.view('runner').has(first.world.me)).toBe(false);

    const second = await open();
    expect(second.world.me).toBe(first.world.me);
    expect((await second.world.rooms.resume())?.id).toBe(room.id);
    await play([second.world, b], 1500);
    expect(second.world.players).toEqual([b.me]);
    expect(b.view('runner').has(second.world.me)).toBe(true);
    await second.world.room!.leave();
    second.gone();

    const third = await open();
    expect(await third.world.rooms.resume()).toBeNull();
    for (const w of [third.world, b]) await w.leave();
  });

  it('not after a long time, nor while another tab is in it, nor into a room that is full or gone', async () => {
    const { join, open } = device();
    const first = await open();
    await first.world.rooms.create({ type: 'duel', visibility: 'private' });
    const code = first.world.room!.code;
    const b = await join({ room: { join: code } });
    first.gone();
    await wait(20);

    const second = await open();
    expect(await second.world.rooms.resume(0)).toBeNull(); // too long ago
    const g = globalThis as { document?: unknown }, had = Object.getOwnPropertyDescriptor(globalThis, 'navigator'); // (Node 20 has none)
    g.document = {};
    Object.defineProperty(globalThis, 'navigator', { value: { locks: { request: () => Promise.reject(new Error('held by another tab')) } }, configurable: true });
    const busy = await second.world.rooms.resume();
    delete g.document;
    if (had) Object.defineProperty(globalThis, 'navigator', had);
    else delete (globalThis as { navigator?: unknown }).navigator;
    expect(busy).toBeNull();

    const c = await join({ room: { join: code } }); // takes its place
    expect(await second.world.rooms.resume()).toBeNull();
    expect((await second.world.rooms.join(code)) as { position?: number }).toMatchObject({ position: 1 }); // (it was not left waiting: this is a new wait)
    expect(await second.world.rooms.resume()).toBeNull();
    for (const w of [b, c]) await w.leave();

    await second.world.rooms.create({ type: 'duel', visibility: 'private' });
    second.gone(); // alone in it: the room goes with it
    await wait(20);
    const third = await open();
    expect(await third.world.rooms.resume()).toBeNull();
    expect(third.world.room).toBeNull();
    await third.world.leave();
  });
});

describe('joinWorld: what each player may see', () => {
  it('in a room, a player behind a wall is not sent; through a thermal scope only a warm shape at a rough place; it comes and goes at once', async () => {
    const { join } = setup();
    const first = await join({ things: { seeker }, grain: 25, room: { create: { type: 'party', visibility: 'private' } } });
    const [a, b, c] = [first, await join({ things: { seeker }, grain: 25, room: { join: first.room!.code } }), await join({ things: { seeker }, grain: 25, room: { join: first.room!.code } })];
    a!.move({ at: [10, 0] });
    b!.move({ at: [90, 0] });
    c!.move({ at: [20, 0] });
    const all = [a!, b!, c!];
    await play(all, 1500);
    expect([...a!.players].sort()).toEqual([b!.me, c!.me].sort()); // seated all the same
    expect([...a!.view('seeker').keys()].sort()).toEqual([a!.me, c!.me].sort());
    expect([...b!.view('seeker').keys()]).toEqual([b!.me]);
    expect(a!.crowd().size).toBe(0);
    // a looks through the wall with a thermal scope: b is a warm shape, roughly placed.
    a!.move({ at: [10, 0], thermal: true });
    await play(all, 1200);
    expect(a!.view('seeker').has(b!.me)).toBe(false);
    expect([...a!.crowd().values()].map((v) => [v.id, v.place, v.look])).toEqual([[b!.me, { x: 100, y: 0 }, { warm: true }]]);
    // b comes round the wall: a sees it at once; back behind it, it is gone at once (no Echo).
    b!.move({ at: [30, 0] });
    await play(all, 600);
    expect(a!.view<Seeker>('seeker').get(b!.me)?.state.x).toBe(30);
    expect(a!.crowd().has(b!.me)).toBe(false);
    b!.move({ at: [90, 0] });
    await play(all, 700);
    expect(a!.view('seeker').has(b!.me)).toBe(false);
    expect(c!.view('seeker').has(b!.me)).toBe(false);
    await play(all, 500);
    expect(a!.crowd().get(b!.me)?.place).toEqual({ x: 100, y: 0 });
    expect(c!.crowd().size).toBe(0); // no scope
  }, 20_000);

  it('in the open world, states go only to whom may see them, and no neighbour passes on what a player may not see', async () => {
    const { join } = setup();
    const worlds: World[] = [];
    for (const x of [0, 40, 80]) {
      const w = await join({ things: { ghost }, sight: 300, grain: 10 });
      w.move({ at: [x, 0] });
      worlds.push(w);
    }
    const [a, b, c] = worlds;
    await play(worlds, 2500);
    expect(a!.players).toContain(c!.me); // in sight, linked: but in the fog
    expect([...a!.view('ghost').keys()].sort()).toEqual([a!.me, b!.me].sort());
    expect([...b!.view('ghost').keys()].sort()).toEqual([a!.me, b!.me, c!.me].sort());
    expect(a!.crowd().has(c!.me)).toBe(false); // b sees c, but does not pass it on to a
    c!.move({ at: [30, 0] });
    await play(worlds, 600);
    expect(a!.view<Ghost>('ghost').get(c!.me)?.state.x).toBe(30);
    c!.move({ at: [80, 0] });
    await play(worlds, 700);
    expect(a!.view('ghost').has(c!.me)).toBe(false);
    expect(a!.crowd().has(c!.me)).toBe(false);
  }, 20_000);
});

describe('joinWorld: something many follow (a tree)', () => {
  it('what the root publishes reaches everyone in the tree, in any scene, signed; what they add reaches the root summed; the map counts them', async () => {
    const { join } = setup();
    const worlds: World[] = [];
    // Twenty players far apart in the open world (none sees another), and one in a room.
    for (let i = 0; i < 20; i++) {
      const w = await join({ things: { walker }, sight: 50 });
      w.move({ dx: 0, dy: 0, at: [i * 200, i % 2 ? 300 : 0] });
      worlds.push(w);
    }
    worlds.push(await join({ things: { walker }, room: { create: { type: 'party', visibility: 'private' } } }));
    await play(worlds, 300);
    const root = worlds[0]!;
    const got = new Map<string, unknown>();
    const trees = worlds.map((w) => w.topic<{ hp: number }>('boss', { root: root.me, map: 500 }));
    trees.forEach((t, i) => t.onData((d) => got.set(worlds[i]!.me, d)));
    let total = 0;
    trees[0]!.onTotal((n) => (total = n));
    await play(worlds, 3000);
    expect(trees.slice(1).every((t) => t.depth >= 1 && t.depth < 5)).toBe(true);
    trees[0]!.publish({ hp: 900 });
    await play(worlds, 600);
    expect(got.size).toBe(21);
    expect([...got.values()].every((d) => (d as { hp: number }).hp === 900)).toBe(true);
    for (const t of trees.slice(1)) t.add(5);
    await play(worlds, 1500);
    expect(total).toBe(100);
    expect(trees[0]!.totalOf(worlds[5]!.me)).toBe(5);
    const map = trees[7]!.map()!;
    expect(map.cells.reduce((n, c) => n + c.players, 0)).toBe(21);
    // Only the root signs: a member's own "publish" goes nowhere.
    trees[3]!.publish({ hp: 1 });
    await play(worlds, 600);
    expect([...got.values()].every((d) => (d as { hp: number }).hp === 900)).toBe(true);
  }, 30_000);
});

type Dragon = { hp: number; hits: number };
const dragon = {
  importance: 'high' as const,
  spawn: (): Dragon => ({ hp: 10_000, hits: 0 }),
  step: (d: Dragon, acts: readonly { data: { damage: number } }[]): Dragon => ({ hp: d.hp - acts.reduce((n, a) => n + a.data.damage, 0), hits: d.hits + acts.length }),
};

describe('joinWorld: a shared thing (a committee)', () => {
  it('a boss kept by three of the room: every screen sees it, every hit counts once, and its leader leaving pauses nobody', async () => {
    const { join } = setup();
    const a = await join({ room: { create: { type: 'party', visibility: 'private' } } });
    const others = [];
    for (let i = 0; i < 4; i++) others.push(await join({ room: { join: a.room!.code } }));
    const worlds = [a, ...others];
    await play(worlds, 600);
    const bosses = worlds.map((w) => w.shared<Dragon, { damage: number }>('dragon', dragon));
    await play(worlds, 2500);
    const leader = bosses.find((b, i) => b.leader === worlds[i]!.me)!;
    expect(leader.members.length).toBe(3);
    for (let k = 0; k < 4; k++) {
      for (const b of bosses) b.act('hit', { damage: 7 });
      await play(worlds, 250);
    }
    await play(worlds, 800);
    for (const b of bosses) expect(b.state).toEqual({ hp: 10_000 - 7 * 20, hits: 20 });
    expect(leader.confirmed).toBeGreaterThan(leader.tick - 10);
    // The leader leaves: another member carries on from the last tick.
    const gone = worlds[bosses.indexOf(leader)]!;
    await gone.leave();
    const left = worlds.filter((w) => w !== gone);
    const rest = bosses.filter((b) => b !== leader);
    await play(left, 2500);
    for (let k = 0; k < 3; k++) {
      for (const b of rest) b.act('hit', { damage: 7 });
      await play(left, 250);
    }
    await play(left, 1000);
    const next = rest.find((b, i) => b.leader === left[i]!.me);
    expect(next).toBeDefined();
    expect(next!.members).not.toContain(gone.me);
    for (const b of rest) expect(b.state).toEqual({ hp: 10_000 - 7 * 32, hits: 32 });
  }, 30_000);

  for (const who of ['leader', 'substitute', 'member'] as const) {
    it(`its ${who} dies and comes back elsewhere (the game's keep says no): out of the committee at once, the lead goes on, every hit counts once`, async () => {
      const { join } = setup();
      const a = await join({ room: { create: { type: 'party', visibility: 'private' } } });
      const others = [];
      for (let i = 0; i < 4; i++) others.push(await join({ room: { join: a.room!.code } }));
      const worlds = [a, ...others];
      await play(worlds, 600);
      const dead = new Set<string>();
      const bosses = worlds.map((w) => w.shared<Dragon, { damage: number }>('dragon', { ...dragon, size: 3, keep: (p) => !dead.has(p) }));
      await play(worlds, 2500);
      const lead = bosses.find((b, i) => b.leader === worlds[i]!.me)!;
      const members = (lead as unknown as { members: readonly string[] }).members;
      const gone = who === 'leader' ? lead.leader! : who === 'substitute' ? members[1]! : members[2]!;
      for (const b of bosses) b.act('hit', { damage: 7 });
      await play(worlds, 300);
      // Killed: every screen's `keep` says so (its player comes back far from the lair).
      dead.add(gone);
      await play(worlds, 1000);
      for (const [i, b] of bosses.entries()) {
        expect(b.leader, who).not.toBe(gone);
        expect((b as unknown as { members: readonly string[] }).members, `${who}: screen ${i}${worlds[i]!.me === gone ? ' (its own)' : ''}, leader ${b.leader === worlds[i]!.me}`).not.toContain(gone);
      }
      for (const b of bosses) b.act('hit', { damage: 7 });
      await play(worlds, 1000);
      for (const b of bosses) expect(b.state, who).toEqual({ hp: 10_000 - 7 * 10, hits: 10 });
    }, 30_000);
  }

  it("its leader's tab goes to the background: the lead goes to its substitute at once, and every hit counts once", async () => {
    // A page the test can send to the background.
    const fns = new Set<() => void>();
    const doc = { visibilityState: 'visible', addEventListener: (_: string, f: () => void) => fns.add(f), removeEventListener: (_: string, f: () => void) => fns.delete(f) };
    (globalThis as { document?: unknown }).document = doc;
    try {
      const { join } = setup();
      const a = await join({ room: { create: { type: 'party', visibility: 'private' } } });
      const others = [];
      for (let i = 0; i < 3; i++) others.push(await join({ room: { join: a.room!.code } }));
      const worlds = [a, ...others];
      await play(worlds, 600);
      const bosses = worlds.map((w) => w.shared<Dragon, { damage: number }>('dragon', dragon));
      await play(worlds, 2500);
      const leader = bosses.find((b, i) => b.leader === worlds[i]!.me)!;
      const sub = (leader as unknown as { members: readonly string[] }).members[1]!;
      for (const b of bosses) b.act('hit', { damage: 7 });
      await play(worlds, 300);
      // Only the leader's page goes to the background: the others are told nothing.
      doc.visibilityState = 'hidden';
      const leaderWorld = worlds[bosses.indexOf(leader)]!;
      for (const f of [...fns]) f();
      doc.visibilityState = 'visible';
      await play(worlds, 1000);
      for (const b of bosses) expect(b.leader).toBe(sub);
      expect(leaderWorld.me).not.toBe(sub);
      for (const b of bosses) b.act('hit', { damage: 7 });
      await play(worlds, 1000);
      for (const b of bosses) expect(b.state).toEqual({ hp: 10_000 - 7 * 8, hits: 8 });
    } finally {
      delete (globalThis as { document?: unknown }).document;
    }
  }, 30_000);

  it("outside its committee a screen never stops: while the leader's states are late it runs the thing on by itself, then the leader's replace it, never a tick back", async () => {
    type Clock = { t: number; hits: number };
    // Every message 120 ms on the way: more than a tick.
    const { bus, join } = setup(undefined, 120);
    const a = await join({ room: { create: { type: 'party', visibility: 'private' } } });
    const worlds = [a];
    for (let i = 0; i < 4; i++) worlds.push(await join({ room: { join: a.room!.code } }));
    await play(worlds, 800);
    const things = worlds.map((w) => w.shared<Clock, never>('clock', { spawn: () => ({ t: 0, hits: 0 }), step: (c, acts, _near, ctx) => ({ t: ctx.tick, hits: c.hits + acts.length }), size: 3 }));
    await play(worlds, 3000);
    const leader = things.find((x, i) => x.leader === worlds[i]!.me)!;
    const lw = worlds[things.indexOf(leader)]!;
    const outside = things.filter((x, i) => !x.members.includes(worlds[i]!.me));
    expect(outside.length).toBe(2);
    let back = 0, wrong = 0, stopped = 0;
    const last = new Map<object, { n: number; at: number }>();
    for (const x of outside) x.onState((st, n) => {
      const was = last.get(x);
      if (was && n < was.n) back++;
      last.set(x, { n, at: Date.now() });
      if (st.t !== n) wrong++;
    });
    const watch = async (ms: number) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        for (const w of worlds) w.frame();
        for (const x of outside) if (Date.now() - (last.get(x)?.at ?? Date.now()) > 350) stopped++;
        await wait(10);
      }
    };
    await watch(1000);
    // Its states stop coming for 800 ms (a busy tab, a stalled link): nobody outside stops seeing it.
    bus.muted.add(lw.me);
    await watch(800);
    expect(outside.every((x) => x.predicted)).toBe(true);
    bus.muted.delete(lw.me);
    await watch(1500);
    expect(stopped).toBe(0);
    expect(back).toBe(0);
    expect(wrong).toBe(0);
    for (const w of worlds) await w.leave();
  }, 30_000);

  it('a player that goes into the committee, or out of it, never sees an older state: it goes on from the last it showed', async () => {
    type Clock = { t: number };
    for (const crowd of [false, true]) {
      const { join } = setup(undefined, 120);
      const worlds: World[] = [];
      if (crowd) {
        // Each sees only the nearest: who is chosen may have no link with the leader yet.
        for (let i = 0; i < 9; i++) {
          const w = await join({ things: { ghost }, sight: 25, grain: 10 });
          w.move({ at: [i * 10, 0] });
          worlds.push(w);
        }
      } else {
        worlds.push(await join({ room: { create: { type: 'party', visibility: 'private' } } }));
        for (let i = 0; i < 5; i++) worlds.push(await join({ room: { join: worlds[0]!.room!.code } }));
      }
      await play(worlds, 1500);
      const out = new Set<string>();
      const things = worlds.map((w) => w.shared<Clock, never>('clock', {
        ...(crowd ? { crowd: true } : {}), spawn: () => ({ t: 0 }), step: (_, __, ___, ctx) => ({ t: ctx.tick }), size: 3, keep: (p) => !out.has(p),
      }));
      await play(worlds, 4000);
      const last = things.map((x) => ({ n: x.tick, at: Date.now() }));
      let back = 0, stopped = 0, wrong = 0, ins = 0, outs = 0;
      const was = things.map((x, i) => x.members.includes(worlds[i]!.me));
      const watch = async (ms: number) => {
        const end = Date.now() + ms;
        while (Date.now() < end) {
          for (const w of worlds) w.frame();
          for (const [i, x] of things.entries()) {
            const n = x.tick, l = last[i]!;
            if (n < l.n) back++;
            if (x.state.t !== n) wrong++;
            if (n !== l.n) last[i] = { n, at: Date.now() };
            else if (Date.now() - l.at > 600) stopped++;
            const m = x.members.includes(worlds[i]!.me);
            if (m && !was[i]) ins++;
            if (!m && was[i]) outs++;
            was[i] = m;
          }
          await wait(10);
        }
      };
      // One of its members after another may keep it no longer (killed, and back elsewhere), and may again later.
      for (let k = 0; k < 6; k++) {
        const members = things.find((x, i) => x.leader === worlds[i]!.me)?.members ?? things[0]!.members;
        out.clear();
        out.add(members[k % 2 ? 1 : 2] ?? members[0]!);
        await watch(1500);
      }
      const what = `crowd ${crowd}, ${ins} in, ${outs} out`;
      expect(ins, what).toBeGreaterThan(1);
      expect(outs, what).toBeGreaterThan(1);
      expect({ back, stopped, wrong }, what).toEqual({ back: 0, stopped: 0, wrong: 0 });
      for (const w of worlds) await w.leave();
    }
  }, 60_000);

  it('a player taken out of the committee that is never told (what its members say does not reach it) goes on with what the crowd shows it, and never stops', async () => {
    type Clock = { t: number };
    const { bus, join } = setup(undefined, 40);
    const worlds: World[] = [];
    for (let i = 0; i < 9; i++) {
      const w = await join({ things: { ghost }, sight: 25, grain: 10 });
      w.move({ at: [i * 10, 0] });
      worlds.push(w);
    }
    await play(worlds, 1500);
    const out = new Set<string>();
    const things = worlds.map((w) => w.shared<Clock, never>('clock', { crowd: true, spawn: () => ({ t: 0 }), step: (_, __, ___, ctx) => ({ t: ctx.tick }), size: 3, keep: (p) => !out.has(p) }));
    await play(worlds, 4000);
    const li = things.findIndex((x, i) => x.leader === worlds[i]!.me);
    const who = things[li]!.members[2]!, x = things[worlds.findIndex((w) => w.me === who)]!;
    expect(x.members).toContain(who);
    // Nothing of the committees' reaches it any more (only what comes down the trees), and it is taken out.
    bus.lost = (_from, to, kind) => to === who && kind === 'm2p.cm';
    out.add(who);
    let last = { n: x.tick, at: Date.now() }, longest = 0, back = 0;
    const end = Date.now() + 14_000;
    while (Date.now() < end) {
      for (const w of worlds) w.frame();
      const n = x.tick;
      if (n < last.n) back++;
      if (n !== last.n) {
        longest = Math.max(longest, Date.now() - last.at);
        last = { n, at: Date.now() };
      } else longest = Math.max(longest, Date.now() - last.at);
      await wait(10);
    }
    expect({ longest: longest < 700, back }, `${longest} ms`).toEqual({ longest: true, back: 0 });
    expect(x.members).not.toContain(who);
    expect(x.leader).toBe(things[li]!.leader);
    for (const w of worlds) await w.leave();
  }, 40_000);

  it("its leader is the member nearest the others on the Netmap (one far hands the lead over), and one that claims a place nearer than its round trips is never handed it", async () => {
    const clock = { t: Date.now() };
    const { bus, join } = setup(clock);
    const a = await join({ room: { create: { type: 'party', visibility: 'private' } } });
    const worlds = [a];
    for (let i = 0; i < 4; i++) worlds.push(await join({ room: { join: a.room!.code } }));
    // The committee as every screen works it out (rendezvous hashing): the first leads at first.
    const score = (id: string) => -Math.log((fnv1a(`dragon@${a.room!.id}/1|${id}`) + 0.5) / 4294967296);
    const [first, second, third, ...rest] = worlds.map((w) => w.me).sort((x, y) => score(x) - score(y));
    // The first is far, the second far too but says it is the nearest of all, the rest near.
    bus.places.set(first!, { x: 0, y: 0, h: 600 });
    bus.places.set(second!, { x: 0, y: 0, h: 900 });
    bus.claims.set(second!, { x: 0, y: 0, h: 0.1 });
    for (const [i, id] of [third!, ...rest].entries()) bus.places.set(id, { x: 0, y: 0, h: 5 + 5 * i });
    await fast(worlds, clock, 600);
    const things = worlds.map((w) => w.shared<Dragon, { damage: number }>('dragon', dragon));
    const leaders: string[] = [];
    for (let i = 0; i < 50; i++) {
      await fast(worlds, clock, 500);
      for (const x of things) x.act('hit', { damage: 1 });
      const l = things[0]!.leader;
      if (l && l !== leaders[leaders.length - 1]) leaders.push(l);
    }
    await fast(worlds, clock, 2000);
    // The far one led first, then handed the lead to the near one (never to the one that lied).
    expect(leaders).toEqual([first, third]);
    for (const x of things) expect(x.state.hits).toBe(5 * 50);
    for (const w of worlds) await w.leave();
  }, 60_000);

  it('a thing nobody owns (the weather): every screen works out the same state from the hub\'s time, with no message, told once a tick', async () => {
    const clock = { t: 1_000_000 };
    const { bus, join } = setup(clock);
    const a = await join({ room: { create: { type: 'party', visibility: 'private' } } });
    const b = await join({ room: { join: a.room!.code } });
    await fast([a, b], clock, 600);
    type Weather = { sky: 'clear' | 'rain'; wind: number };
    const at = (tick: number, ctx: { random(): number }): Weather => ({ sky: Math.floor(tick / 30) % 2 ? 'rain' : 'clear', wind: Math.round(ctx.random() * 100) });
    const sent = [...bus.sent.values()].reduce((x, y) => x + y, 0);
    const skies = [a, b].map((w) => w.ambient<Weather>('weather', { at }));
    const told: number[] = [];
    skies[0]!.onState((_, tick) => told.push(tick));
    for (let i = 0; i < 10; i++) {
      await fast([a, b], clock, 1000);
      expect(skies[0]!.state).toEqual(skies[1]!.state);
      expect(skies[0]!.tick).toBe(Math.floor(clock.t / 1000));
    }
    // Once a tick: the one it was at, then each of the ten after.
    expect(told.length).toBe(11);
    expect(new Set(told).size).toBe(11);
    // No message for it (the room's own messages aside).
    expect([...bus.sent.entries()].filter(([k]) => k.includes('amb')).length).toBe(0);
    expect(sent).toBeGreaterThan(0);
    expect(() => a.shared('weather2', { importance: 'ambient', spawn: () => 0, step: (x: number) => x })).toThrow(/world.ambient/);
    for (const w of [a, b]) await w.leave();
  }, 30_000);

  it('a door nobody touches is quiet: its committee sends a tick now and then, the others get its state once a second, and the first use after it shows on every screen at once', async () => {
    type Door = { open: boolean; uses: number };
    const { bus, join } = setup();
    const a = await join({ room: { create: { type: 'party', visibility: 'private' } } });
    const worlds = [a];
    for (let i = 0; i < 5; i++) worlds.push(await join({ room: { join: a.room!.code } }));
    await play(worlds, 600);
    const doors = worlds.map((w) => w.shared<Door, null>('door', { spawn: () => ({ open: false, uses: 0 }), step: (d, acts) => (acts.length ? { open: !d.open, uses: d.uses + acts.length } : d), size: 3 }));
    await play(worlds, 3000);
    const count = () => (bus.sent.get('m2p.sh') ?? 0) + (bus.sent.get('m2p.cm') ?? 0);
    const from = count();
    await play(worlds, 3000);
    // Ten ticks a second would be about 100 messages a second here (each tick to two members and
    // back, and the state to three players); quiet, a few.
    const perSecond = (count() - from) / 3;
    if (process.env.QUIET_SHOW) console.log(`door: ${perSecond.toFixed(1)} messages a second`);
    expect(perSecond).toBeLessThanOrEqual(15);
    doors[4]!.act('use', null);
    await play(worlds, 400);
    for (const d of doors) expect(d.state).toEqual({ open: true, uses: 1 });
    for (const w of worlds) await w.leave();
  }, 30_000);

  it('a chest picked: once the tick is confirmed, the committee signs the item and the quest step for whoever picked it and the hub keeps each once, its leader leaving right after too', async () => {
    type Chest = { owner: string };
    const { join } = setup();
    const a = await join({ account: true, room: { create: { type: 'party', visibility: 'private' } } });
    const worlds = [a];
    for (let i = 0; i < 4; i++) worlds.push(await join({ account: true, room: { join: a.room!.code } }));
    await play(worlds, 600);
    const chests = worlds.map((w) => w.shared<Chest, null>('chest', {
      importance: 'high',
      spawn: () => ({ owner: '' }),
      step: (c, acts) => (c.owner || !acts.length ? c : { owner: acts[0]!.by }),
      // The chest, a step of the quest that asked for it, and what is never signed (taking the player's gold).
      gives: (before, after) => (!before.owner && after.owner ? [
        { id: 'fight-1/chest-1', player: after.owner, items: [{ kind: 'loot.chest' }] },
        { id: 'fight-1/quest', player: after.owner, kind: 'quest', data: { quest: 'treasure', step: 1 } },
        { id: 'fight-1/take', player: after.owner, kind: 'consume', data: { remove: { gold: 1 } } },
      ] : []),
    }));
    await play(worlds, 3000);
    const leader = worlds.find((w, i) => chests[i]!.leader === w.me)!;
    const picker = worlds.find((w, i) => !chests[i]!.members.includes(w.me))!;
    chests[worlds.indexOf(picker)]!.act('pick', null);
    await play(worlds, 300);
    // Its leader leaves at once: whoever leads next sends it (the hub keeps it once).
    await leader.leave();
    const left = worlds.filter((w) => w !== leader);
    await play(left, 4000);
    for (const [i, w] of worlds.entries()) if (w !== leader) expect(chests[i]!.state.owner).toBe(picker.me);
    const mine = await picker.hub.assets();
    expect(mine.items.map((x) => x.kind)).toEqual(['loot.chest']);
    // The quest's step in its ledger, once; nothing taken (each is sent on its own: whichever got there first).
    expect((await picker.hub.ledger()).entries.map((x) => [x.receipt.kind, x.receipt.data]).sort(([x], [y]) => (String(x) < String(y) ? -1 : 1))).toEqual([['grant', { items: [{ kind: 'loot.chest' }] }], ['quest', { quest: 'treasure', step: 1 }]]);
    // Nobody else got anything.
    for (const w of left) if (w !== picker) expect((await w.hub.assets()).items).toEqual([]);
    for (const w of left) await w.leave();
  }, 30_000);

  it('sleep and wake (`sleep`): in the open world, a boss killed stays dead when everyone leaves, and those who come later find it as it was, for the time it slept; a committee of one keeps nothing', async () => {
    type Boss = { hp: number; slept: number };
    const { join } = setup();
    const spec = (w: World) => w.shared<Boss, number>('boss', {
      importance: 'high',
      spawn: () => ({ hp: 100, slept: 0 }),
      step: (b, acts) => ({ ...b, hp: Math.max(0, b.hp - acts.reduce((n, x) => n + x.data, 0)) }),
      sleep: { wake: (b, ms) => ({ ...b, slept: b.slept + ms }) },
    });
    const near = async (n: number) => {
      const ws: World[] = [];
      for (let i = 0; i < n; i++) {
        const w = await join({ account: true, things: { ghost }, sight: 300, grain: 10 });
        w.move({ at: [i * 10, 0] });
        ws.push(w);
      }
      await play(ws, 2500);
      return ws;
    };
    const first = await near(4);
    const bosses = first.map(spec);
    // (A newcomer to the open world waits 4 s to see who is near before it may start a committee.)
    await play(first, 5000);
    bosses[1]!.act('hit', 60);
    await play(first, 500);
    bosses[2]!.act('hit', 60);
    // They stop: it is kept.
    await play(first, 4000);
    for (const b of bosses) expect(b.state.hp).toBe(0);
    for (const w of first) await w.leave();
    // Later, others come (at once): it is still dead, and knows how long it slept.
    const later = await near(3);
    const again = later.map(spec);
    await play(later, 6000);
    for (const b of again) {
      expect(b.state.hp).toBe(0);
      expect(b.state.slept).toBeGreaterThan(0);
    }
    for (const w of later) await w.leave();
    // A player alone: what it does is not kept (no two accounts to sign it); the next finds it as it was kept before.
    const [alone] = await near(1);
    const b = spec(alone!);
    await play([alone!], 6000);
    b.act('hit', -50);
    await play([alone!], 4000);
    expect(b.state.hp).toBe(50);
    await alone!.leave();
    const [next] = await near(1);
    const nb = spec(next!);
    await play([next!], 6000);
    expect(nb.state.hp).toBe(0);
    await next!.leave();
  }, 90_000);

  it('sleep and wake: what time does to a thing asleep is the game\'s (`wake`): a wounded boss heals as it would have, loot left too long is gone, and what another version of the game kept is not woken; in a room, nothing sleeps', async () => {
    type Troll = { hp: number; loot: string | null };
    const { join } = setup();
    const spec = (w: World, version = 1) => w.shared<Troll, number>('troll', {
      importance: 'high', tickMs: 100,
      spawn: () => ({ hp: 100, loot: 'axe' }),
      // Hits hurt it; with none, it heals 1 a second (the same as `wake` gives for the time asleep).
      step: (t, acts, _near, ctx) => {
        const dmg = acts.reduce((n, x) => n + x.data, 0);
        const hp = Math.max(0, t.hp - dmg);
        return { ...t, hp: !dmg && hp > 0 && hp < 100 && ctx.tick % 10 === 0 ? hp + 1 : hp };
      },
      sleep: { version, wake: (t, ms) => ({ hp: t.hp > 0 ? Math.min(100, t.hp + Math.floor(ms / 1000)) : 0, loot: ms > 2000 ? null : t.loot }) },
    });
    const near = async (n: number) => {
      const ws: World[] = [];
      for (let i = 0; i < n; i++) {
        const w = await join({ account: true, things: { ghost }, sight: 300, grain: 10 });
        w.move({ at: [i * 10, 0] });
        ws.push(w);
      }
      await play(ws, 2500);
      return ws;
    };
    const first = await near(4);
    const trolls = first.map((w) => spec(w));
    await play(first, 5000);
    trolls[1]!.act('hit', 60);
    await play(first, 6000);
    const left = trolls[0]!.state.hp;
    expect(left).toBeGreaterThanOrEqual(44);
    for (const w of first) await w.leave();
    const leftAt = Date.now();
    await wait(2500);
    // Those who come later: healed for the time it slept (as if they had stayed), the loot gone.
    const later = await near(3);
    const woken = later.map((w) => spec(w));
    await play(later, 6000);
    const healed = Math.floor((Date.now() - leftAt) / 1000);
    for (const t of woken) {
      expect(t.state).toEqual(woken[0]!.state);
      expect(t.state.loot).toBeNull();
      expect(t.state.hp).toBeGreaterThanOrEqual(left + healed - 3);
      expect(t.state.hp).toBeLessThanOrEqual(left + healed + 2);
    }
    for (const w of later) await w.leave();
    // A newer game, whose troll holds something else (`version` 2): not woken from what the old one kept.
    const newer = await near(2);
    const fresh = newer.map((w) => spec(w, 2));
    await play(newer, 6000);
    for (const t of fresh) expect(t.state).toEqual({ hp: 100, loot: 'axe' });
    for (const w of newer) await w.leave();
    // In a room (an instance: its things end with it), the troll is as spawned, whatever the open world kept.
    const r = [await join({ account: true, room: { create: { type: 'party', visibility: 'private' } } })];
    r.push(await join({ account: true, room: { join: r[0]!.room!.code } }));
    await play(r, 600);
    const inRoom = r.map((w) => spec(w));
    await play(r, 3000);
    for (const t of inRoom) expect(t.state).toEqual({ hp: 100, loot: 'axe' });
    for (const w of r) await w.leave();
  }, 90_000);

  it('sleep and wake, the hub slow to answer: the boss killed is not brought back by a hit made meanwhile, nor written over on the hub; the same with a crowd', async () => {
    type Boss = { hp: number };
    for (const crowd of [false, true]) {
      const { join } = setup();
      const spec = (w: World) => w.shared<Boss, number>('boss', {
        importance: 'high', ...(crowd ? { crowd: true } : {}),
        spawn: () => ({ hp: 100 }),
        step: (b, acts) => ({ hp: Math.max(0, b.hp - acts.reduce((n, x) => n + x.data, 0)) }),
        sleep: {},
      });
      type Hub = { sharedGet(space: string, key: string): Promise<{ version: number; data: { s: Boss } | null }> };
      const hubOf = (w: World) => (w as unknown as { hub: Hub }).hub;
      const near = async (n: number, slowMs: number) => {
        const ws: World[] = [];
        for (let i = 0; i < n; i++) {
          const w = await join({ account: true, things: { ghost }, sight: 300, grain: 10 });
          const hub = hubOf(w), get = hub.sharedGet.bind(hub);
          if (slowMs) hub.sharedGet = async (space, key) => {
            await wait(slowMs);
            return get(space, key);
          };
          w.move({ at: [i * 10, 0] });
          ws.push(w);
        }
        await play(ws, 2500);
        return ws;
      };
      const key = (w: World) => (w as unknown as { sharedThings: Map<string, { sleep: { key: string } }> }).sharedThings.values().next().value!.sleep.key;
      const first = await near(3, 0);
      const bosses = first.map(spec);
      await play(first, 5000);
      bosses[1]!.act('hit', 200);
      await play(first, 6000);
      for (const b of bosses) expect(b.state.hp, `crowd ${crowd}`).toBe(0);
      const at = key(first[0]!);
      expect((await hubOf(first[0]!).sharedGet('sleep', at)).data?.s, `crowd ${crowd}`).toEqual({ hp: 0 });
      for (const w of first) await w.leave();
      // Those who come next hear from the hub after 4 s: until then the boss is as spawned, and says it may not be so.
      const later = await near(3, 4000);
      const again = later.map(spec);
      // (Its committee asks as soon as it starts; the hub's answer is here 4 s after.)
      let spawned = false;
      for (let i = 0; i < 30 && !spawned; i++) {
        await play(later, 100);
        spawned = again.some((b) => b.leader !== null && b.state.hp > 0 && b.provisional);
      }
      expect(spawned, `crowd ${crowd}`).toBe(true);
      again[2]!.act('hit', 1);
      await play(later, 9000);
      for (const b of again) {
        expect(b.state.hp, `crowd ${crowd}`).toBe(0);
        expect(b.provisional, `crowd ${crowd}`).toBe(false);
      }
      expect((await hubOf(later[0]!).sharedGet('sleep', at)).data?.s, `crowd ${crowd}`).toEqual({ hp: 0 });
      for (const w of later) await w.leave();
    }
  }, 120_000);

  it('two versions of the game in one open world (a page open since yesterday): each keeps its own shared things by its own rules, nobody is found at fault, each is told of the other, and a chest gives once', async () => {
    const { join } = setup();
    const at = (version: string) => ({ things: { ghost }, sight: 300, grain: 10, account: true, game: { id: 'race', version } });
    const told: string[] = [], reports: string[] = [];
    const ws: World[] = [];
    for (let i = 0; i < 8; i++) {
      const v = i % 2 ? '2' : '1', w = await join(at(v));
      w.move({ at: [i * 10, 0] });
      w.on('version', (p, x) => told.push(`${v}>${ws.findIndex((y) => y.me === p) % 2 ? '2' : '1'}:${x}`));
      const hub = w.session.hub!, report = hub.report.bind(hub);
      hub.report = (...x) => (reports.push(x.join(' ')), report(...x));
      ws.push(w);
    }
    await play(ws, 1500);
    // The new version's boss takes two for each hit, and its chest gives as the old one's.
    type Boss = { hits: number; open: boolean };
    const bosses = ws.map((w, i) => w.shared<Boss, number>('boss', {
      size: 3, spawn: () => ({ hits: 0, open: false }),
      step: (b, acts) => ({ hits: b.hits + acts.length * (i % 2 ? 2 : 1), open: b.open || acts.some((a) => a.name === 'open') }),
      gives: (was, is) => (is.open && !was.open ? [{ id: 'chest', player: ws[0]!.session.account!.id, add: { gold: 10 } }] : []),
    }));
    await play(ws, 5500);
    for (const b of bosses) b.act('hit', 1);
    await play(ws, 1500);
    expect(bosses.map((b) => b.state.hits)).toEqual([4, 8, 4, 8, 4, 8, 4, 8]);
    for (const v of [0, 1]) expect(new Set(bosses.filter((_, i) => i % 2 === v).map((b) => b.leader)).size).toBe(1);
    expect(new Set(told)).toEqual(new Set(['1>2:2', '2>1:1']));
    expect(told.length).toBeLessThanOrEqual(8 * 4);
    bosses[0]!.act('open', 1);
    bosses[1]!.act('open', 1);
    await play(ws, 3000);
    expect(reports).toEqual([]);
    expect((await ws[0]!.session.hub!.assets()).balances.gold).toBe(10);
    for (const w of ws) await w.leave();
  }, 60_000);

  it('a player the staff bans is out of everything in seconds: whoever comes next tells the others; the thing it led goes on; its game says why, and it may appeal; and back once lifted', async () => {
    const { join, admin, fetch } = setup();
    const ws: World[] = [];
    for (let i = 0; i < 5; i++) {
      const w = await join({ things: { ghost }, sight: 300, grain: 10, account: true });
      w.move({ at: [i * 10, 0] });
      ws.push(w);
    }
    await play(ws, 1000);
    const spec = { size: 3, spawn: () => ({ hits: 0 }), step: (b: { hits: number }, acts: readonly unknown[]) => ({ hits: b.hits + acts.length }) };
    const boards = ws.map((w) => w.shared<{ hits: number }, number>('board', spec));
    await play(ws, 3000);
    const at = ws.findIndex((w) => w.me === boards[0]!.leader), out = ws[at]!, rest = ws.filter((w) => w !== out);
    boards[at]!.act('hit', 1);
    await play(ws, 500);
    const told: unknown[] = [], gone: string[] = [], id = out.session.account!.id;
    out.on('banned', (until) => told.push(until));
    for (const w of rest) w.on('leave', (p) => p === out.me && gone.push(w.me));
    const { verdict } = await admin.adminVerdict(ADMIN, { account: id, kind: 'abuse', reason: 'Insults', until: 0 });
    // Nobody asks the hub now; the next to come does, and tells those it links with.
    const late = await join({ things: { ghost }, sight: 300, grain: 10, account: true });
    late.move({ at: [60, 0] });
    await play([...ws, late], 4000);
    expect([told, gone.sort()]).toEqual([[0], rest.map((w) => w.me).sort()]);
    for (const w of [...rest, late]) expect(w.players).not.toContain(out.me);
    for (const [i, b] of boards.entries()) if (i !== at) b.act('hit', 1);
    boards[at]!.act('hit', 1); // seen by nobody
    await play([...ws, late], 2500);
    for (const [i, b] of boards.entries()) if (i !== at) expect([b.leader === out.me, b.state.hits]).toEqual([false, 5]);
    // The page opened again: it is told, not let in as somebody else; it reads why, and appeals.
    const store = new Map<string, string>(), kv = { get: (k: string) => store.get(k) ?? null, set: (k: string, v: string) => void store.set(k, v), remove: (k: string) => void store.delete(k) };
    const key = await out.session.deviceKey();
    store.set('m2p.token', out.session.hub!.token!).set('m2p.account', id).set(`m2p.device.${id}`, JSON.stringify(key));
    const again = await Mesh2Play.create({ hubUrl: 'http://hub.test', fetch, store: kv, namespace: 'm2p' });
    expect([again.account, again.banned]).toEqual([null, id]);
    await expect(joinWorld({ hub: again, game: { id: 'test', version: '1' }, things: {}, run: false })).rejects.toMatchObject({ code: 'banned', more: { account: id } });
    expect((await again.verdicts()).map((v) => [v.reason, v.until])).toEqual([['Insults', 0]]);
    expect((await again.verdicts({ verdict: verdict!.id, text: 'Not me' }))[0]!.appeal!.text).toBe('Not me');
    await admin.adminAppeal(ADMIN, verdict!.id, false, 'Sorry');
    const last = await join({ things: { ghost }, sight: 300, grain: 10, account: true });
    last.move({ at: [70, 0] });
    // (At once, as a rule; one that had not heard yet when it greeted the others greets them again in 3 s.)
    for (let k = 0; k < 100 && (told.length < 2 || !rest.every((w) => w.players.includes(out.me))); k++) await play([...ws, late, last], 100);
    expect(told).toEqual([0, null]);
    for (const w of rest) expect(w.players).toContain(out.me);
    for (const w of [...ws, late, last]) await w.leave();
  }, 60_000);

  it('players that all start a thing a crowd follows at once (several committees at first, which meet in the same second): each follows the one that goes on, and everything done is on every screen', async () => {
    type Board = { by: Record<string, number> };
    await Promise.all(Array.from({ length: 5 }, async () => {
      const { join } = setup(undefined, 40);
      const ws: World[] = [];
      for (let i = 0; i < 9; i++) {
        const w = await join({ things: { ghost }, sight: 25, grain: 10 });
        w.move({ at: [i * 10, 0] });
        ws.push(w);
      }
      await play(ws, 1500);
      const boards = ws.map((w) => w.shared<Board, number>('board', {
        crowd: true, size: 3, spawn: () => ({ by: {} }),
        step: (b, acts) => acts.reduce((x, a) => ({ by: { ...x.by, [a.by]: (x.by[a.by] ?? 0) + a.data } }), b),
      }));
      await play(ws, 2500);
      for (let k = 0; k < 20 && new Set(boards.map((b) => b.leader)).size > 1; k++) await play(ws, 250);
      expect(new Set(boards.map((b) => b.leader)).size, 'one leader').toBe(1);
      for (const b of boards) b.act('do', 1);
      await play(ws, 2500);
      const all = { by: Object.fromEntries(ws.map((w) => [w.me, 1])) };
      for (const b of boards) expect(b.state).toEqual(all);
      for (const w of ws) await w.leave();
    }));
  }, 60_000);

  it('two committees that started apart in the open world (two groups far from each other) meet, in the same term: everyone follows the one that goes on, and no screen stops', async () => {
    type Mill = { turns: number };
    for (const at of [0, 0, 100, 700, 700, 3000]) {
      const clock = { t: Date.now() };
      const { join } = setup(clock);
      const ws: World[] = [];
      for (let i = 0; i < 8; i++) {
        const w = await join({ account: true, things: { ghost }, sight: 300, grain: 10 });
        w.move({ at: [i * 10 + (i % 2) * 5000, 0] });
        ws.push(w);
      }
      await fast(ws, clock, 3000);
      const mills: ReturnType<typeof mill>[] = [];
      const mill = (w: World) => w.shared<Mill, number>('mill', { spawn: () => ({ turns: 0 }), step: (m) => ({ turns: m.turns + 1 }) });
      // (Those of one side come a while later than the other's: which of the two goes on, and whose ticks are ahead, changes.)
      for (const i of [0, 1]) {
        for (const [x, w] of ws.entries()) if (x % 2 === i) mills[x] = mill(w);
        await fast(ws, clock, i ? 8000 : at);
      }
      expect(new Set(mills.map((m) => m.leader)).size).toBe(2);
      const last = ws.map(() => clock.t), stop = ws.map(() => 0);
      mills.forEach((m, i) => m.onState(() => {
        stop[i] = Math.max(stop[i]!, clock.t - last[i]!);
        last[i] = clock.t;
      }));
      // Those of one side walk to the other.
      for (const [i, w] of ws.entries()) if (i % 2) w.move({ at: [i * 10, 0] });
      await fast(ws, clock, 20_000);
      last.forEach((t, i) => (stop[i] = Math.max(stop[i]!, clock.t - t)));
      expect(new Set(mills.map((m) => m.leader)).size, 'one leader').toBe(1);
      expect(Math.max(...stop), `stopped: ${stop.join()}`).toBeLessThan(700);
      const turns = mills.map((m) => m.state.turns);
      expect(Math.max(...turns) - Math.min(...turns), `turns: ${turns.join()}`).toBeLessThan(15);
      for (const w of ws) await w.leave();
    }
  }, 90_000);

  it('sleep and wake: a thing somebody comes back to is kept again after a week, though nobody does anything to it; what a newer game kept is not written over by an older one', async () => {
    type Door = { open: boolean };
    const clock = { t: Date.now() };
    const { join } = setup(clock);
    const spec = (w: World, version = 1) => w.shared<Door, boolean>('door', {
      spawn: () => ({ open: false }), step: (d, acts) => (acts.length ? { open: acts[acts.length - 1]!.data } : d), sleep: { version },
    });
    type Hub = { sharedGet(space: string, key: string): Promise<{ version: number; data: { s: Door; sv: number; at: number } | null }> };
    const kept = (w: World) => {
      const x = w as unknown as { hub: Hub; sharedThings: Map<string, { sleep: { key: string } }> };
      return x.hub.sharedGet('sleep', x.sharedThings.values().next().value!.sleep.key);
    };
    const near = async (version: number) => {
      const ws: World[] = [];
      for (let i = 0; i < 3; i++) {
        const w = await join({ account: true, things: { ghost }, sight: 300, grain: 10 });
        w.move({ at: [i * 10, 0] });
        ws.push(w);
      }
      await fast(ws, clock, 2500);
      const doors = ws.map((w) => spec(w, version));
      await fast(ws, clock, 9000);
      return { ws, doors };
    };
    const leave = async (ws: World[]) => {
      for (const w of ws) await w.leave();
    };
    const first = await near(1);
    first.doors[0]!.act('set', true);
    await fast(first.ws, clock, 8000);
    const was = await kept(first.ws[0]!);
    expect(was).toMatchObject({ version: 1, data: { s: { open: true } } });
    await leave(first.ws);
    // Two days later: looked at, not written again. Nine days later: kept again, as it is.
    clock.t += 2 * 86_400_000;
    const soon = await near(1);
    expect(soon.doors.map((d) => d.state.open)).toEqual([true, true, true]);
    expect((await kept(soon.ws[0]!)).version).toBe(1);
    await leave(soon.ws);
    clock.t += 7 * 86_400_000;
    const later = await near(1);
    expect(later.doors.map((d) => d.state.open)).toEqual([true, true, true]);
    // (Woken five seconds in, and kept once two of them met and it was quiet for two more.)
    let now = await kept(later.ws[0]!);
    for (let k = 0; k < 10 && now.version < 2; k++) {
      await fast(later.ws, clock, 3000);
      now = await kept(later.ws[0]!);
    }
    expect(now).toMatchObject({ version: 2, data: { s: { open: true } } });
    expect(clock.t - now.data!.at).toBeLessThan(60_000);
    await leave(later.ws);
    // Another week: the only one that read the hub cannot write there, and goes; whoever leads next, which was
    // given the thing already awake, keeps it again all the same.
    clock.t += 9 * 86_400_000;
    const ws: World[] = [];
    for (let i = 0; i < 4; i++) {
      const w = await join({ account: true, things: { ghost }, sight: 300, grain: 10 });
      w.move({ at: [i * 10, 0] });
      ws.push(w);
    }
    await fast(ws, clock, 2500);
    type Shared = { sharedGet(...x: unknown[]): Promise<unknown>; sharedPut(...x: unknown[]): Promise<unknown> };
    const gets = ws.map((w) => {
      const hub = (w as unknown as { hub: Shared }).hub, get = hub.sharedGet.bind(hub);
      hub.sharedPut = async () => Promise.reject(new Error('the hub does not answer'));
      hub.sharedGet = async () => Promise.reject(new Error('the hub does not answer'));
      return () => void (hub.sharedGet = get);
    });
    const doors = ws.map((w) => spec(w));
    // Whoever leads (another may, while the hub answers nobody) is the only one that can read it.
    const read = new Set<number>();
    for (let k = 0; k < 14 && !doors.every((d) => d.state.open); k++) {
      await fast(ws, clock, 5000);
      const li = doors.findIndex((d, x) => d.leader === ws[x]!.me);
      if (li < 0 || read.has(li)) continue;
      read.add(li);
      gets[li]!();
    }
    expect(doors.map((d) => d.state.open)).toEqual([true, true, true, true]);
    const rest = ws.filter((_, x) => !read.has(x));
    expect(rest.length).toBeGreaterThan(1);
    for (const [x, w] of ws.entries()) if (!read.has(x)) {
      gets[x]!();
      delete (w as unknown as { hub: { sharedPut?: unknown } }).hub.sharedPut;
    }
    for (const x of read) await ws[x]!.leave();
    await fast(rest, clock, 70_000);
    expect(await kept(rest[0]!)).toMatchObject({ version: 3, data: { s: { open: true } } });
    await leave(rest);
    // A newer game keeps another thing there (`version` 2); then players of the older one come: theirs is as spawned, and not kept.
    const newer = await near(2);
    newer.doors[0]!.act('set', true);
    await fast(newer.ws, clock, 8000);
    expect(await kept(newer.ws[0]!)).toMatchObject({ version: 4, data: { sv: 2 } });
    await leave(newer.ws);
    const older = await near(1);
    expect(older.doors[0]!.state.open).toBe(false);
    older.doors[0]!.act('set', true);
    await fast(older.ws, clock, 8000);
    expect(older.doors[0]!.state.open).toBe(true);
    expect(await kept(older.ws[0]!)).toMatchObject({ version: 4, data: { sv: 2 } });
    await leave(older.ws);
  }, 90_000);

  it('a shared thing is of its place: the open world\'s boss is not the one of a room, whatever is done to it there, and back in the world it is as those who stayed left it', async () => {
    type Boss = { hp: number; at: string };
    for (const crowd of [false, true]) {
      const { join } = setup();
      const seen: string[] = [];
      const spec = (w: World) => {
        const b = w.shared<Boss, number>('boss', {
          importance: 'high', ...(crowd ? { crowd: true } : {}),
          spawn: (id) => ({ hp: 100, at: id }),
          step: (x, acts) => ({ ...x, hp: Math.max(0, x.hp - acts.reduce((n, a) => n + a.data, 0)) }),
        });
        return b;
      };
      const ws: World[] = [];
      for (let i = 0; i < 4; i++) {
        const w = await join({ account: true, things: { ghost }, sight: 300, grain: 10 });
        w.move({ at: [i * 10, 0] });
        ws.push(w);
      }
      await play(ws, 2500);
      const bs = ws.map(spec);
      bs[0]!.onState((s) => void seen.push(`${ws[0]!.room ? 'room' : 'world'} ${s.hp}`));
      await play(ws, 5000);
      bs[0]!.act('hit', 40);
      await play(ws, 1500);
      expect(bs.map((b) => b.state.hp), `crowd ${crowd}`).toEqual([60, 60, 60, 60]);
      // Two go into a room (a dungeon): its boss is another one, new; they kill it.
      const room = await ws[0]!.rooms.create({ type: 'party', visibility: 'private' });
      await ws[1]!.rooms.join(room.code);
      await play(ws, 4000);
      expect(bs.map((b) => b.state), `crowd ${crowd}`).toEqual([100, 100, 60, 60].map((hp) => ({ hp, at: 'boss' })));
      bs[0]!.act('hit', 100);
      await play(ws, 1500);
      expect(bs.map((b) => b.state.hp), `crowd ${crowd}`).toEqual([0, 0, 60, 60]);
      // The others go on with theirs meanwhile.
      bs[2]!.act('hit', 10);
      await play(ws, 1500);
      expect(bs.map((b) => b.state.hp), `crowd ${crowd}`).toEqual([0, 0, 50, 50]);
      await ws[0]!.room!.leave();
      await ws[1]!.room!.leave();
      await play(ws, 9000);
      expect(bs.map((b) => b.state.hp), `crowd ${crowd}`).toEqual([50, 50, 50, 50]);
      // The handles the game had follow it from place to place (its `onState` too).
      expect(seen, `crowd ${crowd}`).toContain('room 0');
      expect(seen[seen.length - 1], `crowd ${crowd}`).toBe('world 50');
      for (const w of ws) await w.leave();
    }
  }, 120_000);

  it('players of a room leave at once, or their network goes: the thing goes on for the one that stays, as it was; what it gave as a player left is still signed and sent', async () => {
    type Boss = { hp: number; by: string };
    const { join } = setup();
    const spec = (w: World) => w.shared<Boss, number>('boss', {
      importance: 'high',
      spawn: () => ({ hp: 100, by: '' }),
      step: (x, acts) => acts.reduce((b, a) => ({ hp: Math.max(0, b.hp - a.data), by: b.hp > 0 && b.hp - a.data <= 0 ? a.by : b.by }), x),
      gives: (a, b) => (a.hp > 0 && b.hp === 0 ? [{ id: 'kill', player: b.by, add: { gold: 5 } }] : []),
    });
    const ws = [await join({ account: true, room: { create: { type: 'party', visibility: 'private' } } })];
    for (let i = 0; i < 3; i++) ws.push(await join({ account: true, room: { join: ws[0]!.room!.code } }));
    await play(ws, 600);
    const bs = ws.map(spec);
    await play(ws, 3000);
    bs[3]!.act('hit', 30);
    await play(ws, 800);
    // Two of the keepers go together (they say so): the others go on within a moment.
    const [l, sub] = bs[0]!.members as string[];
    const stay = ws.filter((w) => w.me !== l && w.me !== sub);
    for (const w of ws) if (!stay.includes(w)) void w.room!.leave();
    await play(ws, 1500);
    const left = stay.map((w) => bs[ws.indexOf(w)]!);
    left[0]!.act('hit', 30);
    await play(stay, 1000);
    for (const b of left) expect(b.state.hp).toBe(40);
    for (const w of ws) await w.leave();
    // Another room: the boss is killed, and the one that killed it and its leader leave in the same moment: the loot is still signed, and sent.
    const four = [await join({ account: true, room: { create: { type: 'party', visibility: 'private' } } })];
    for (let i = 0; i < 4; i++) four.push(await join({ account: true, room: { join: four[0]!.room!.code } }));
    await play(four, 600);
    const cs = four.map(spec);
    await play(four, 3000);
    const lead = cs[0]!.leader!;
    const killer = four.find((w) => !cs[0]!.members.includes(w.me))!;
    cs[four.indexOf(killer)]!.act('hit', 100);
    for (let i = 0; i < 60 && cs[four.indexOf(killer)]!.state.hp > 0; i++) await play(four, 20);
    expect(cs[four.indexOf(killer)]!.state).toEqual({ hp: 0, by: killer.me });
    void killer.room!.leave();
    void four.find((w) => w.me === lead)!.room!.leave();
    await play(four, 8000);
    const hub = (killer as unknown as { hub: { assets(): Promise<{ balances: Record<string, number> }> } }).hub;
    expect((await hub.assets()).balances.gold).toBe(5);
    for (const w of four) await w.leave();
  }, 60_000);

  it('a world boss followed by a crowd (`crowd`) gives what it gives, the same as a thing in a room: the hub keeps it once', async () => {
    type Boss = { hp: number; by: string };
    const { join } = setup();
    const a = await join({ account: true, room: { create: { type: 'party', visibility: 'private' } } });
    const worlds = [a];
    for (let i = 0; i < 4; i++) worlds.push(await join({ account: true, room: { join: a.room!.code } }));
    await play(worlds, 600);
    const bosses = worlds.map((w) => w.shared<Boss, null>('boss', {
      importance: 'high',
      crowd: true,
      spawn: () => ({ hp: 1, by: '' }),
      step: (b, acts) => (b.hp > 0 && acts.length ? { hp: 0, by: acts[0]!.by } : b),
      gives: (before, after) => (before.hp > 0 && after.hp <= 0 ? [{ id: 'world-boss-1/kill', player: after.by, items: [{ kind: 'loot.crown' }] }] : []),
    }));
    await play(worlds, 4000);
    const killer = worlds.find((w, i) => !bosses[i]!.members.includes(w.me))!;
    bosses[worlds.indexOf(killer)]!.act('hit', null);
    await play(worlds, 4000);
    for (const b of bosses) expect(b.state).toEqual({ hp: 0, by: killer.me });
    expect((await killer.hub.assets()).items.map((x) => x.kind)).toEqual(['loot.crown']);
    for (const w of worlds) await w.leave();
  }, 30_000);

  it('attempts: a chest picked by two at once, a member and a player outside the committee: one is told confirmed, the other conflict, as the chest says on every screen', async () => {
    type Chest = { owner: string };
    const { join } = setup();
    const a = await join({ room: { create: { type: 'party', visibility: 'private' } } });
    const worlds = [a];
    for (let i = 0; i < 4; i++) worlds.push(await join({ room: { join: a.room!.code } }));
    await play(worlds, 600);
    const chests = worlds.map((w) => w.shared<Chest, null>('chest', {
      importance: 'high',
      spawn: () => ({ owner: '' }),
      step: (c, acts, _near, ctx) => acts.reduce((x, k) => (x.owner ? (ctx.refuse(k), x) : { owner: k.by }), c),
    }));
    await play(worlds, 3000);
    const inside = worlds.findIndex((w, i) => chests[i]!.members.includes(w.me) && chests[i]!.leader !== w.me);
    const outside = worlds.findIndex((w, i) => !chests[i]!.members.includes(w.me));
    const got: Record<string, string> = {};
    void chests[inside]!.attempt('pick', null).outcome.then((o) => (got[worlds[inside]!.me] = o));
    void chests[outside]!.attempt('pick', null).outcome.then((o) => (got[worlds[outside]!.me] = o));
    await play(worlds, 2000);
    const owner = chests[0]!.state.owner;
    expect(Object.keys(got).length).toBe(2);
    expect(got[owner]).toBe('confirmed');
    expect(Object.entries(got).filter(([p]) => p !== owner).map(([, o]) => o)).toEqual(['conflict']);
    for (const c of chests) expect(c.state.owner).toBe(owner);
    for (const w of worlds) await w.leave();
  }, 30_000);

  it('a player outside the committee follows only a leader its mandates show: one that just says it leads (a higher term) is not shown', async () => {
    type Boss = { hp: number };
    const { join } = setup();
    const a = await join({ room: { create: { type: 'party', visibility: 'private' } } });
    const worlds = [a];
    for (let i = 0; i < 5; i++) worlds.push(await join({ room: { join: a.room!.code } }));
    await play(worlds, 600);
    const bosses = worlds.map((w) => w.shared<Boss, number>('boss', { importance: 'high', spawn: () => ({ hp: 1000 }), step: (b, acts) => ({ hp: b.hp - acts.reduce((n, x) => n + x.data, 0) }) }));
    await play(worlds, 3000);
    const outside = worlds.filter((w, i) => !bosses[i]!.members.includes(w.me));
    const [cheat, victim] = [outside[0]!, outside[1]!];
    bosses[0]!.act('hit', 7);
    await play(worlds, 1000);
    // The cheat says it leads a later term, with a boss nearly dead.
    const send = (cheat as unknown as { links: { send: (p: string, m: unknown, o: unknown) => boolean } }).links;
    for (let i = 0; i < 20; i++) {
      send.send(victim.me, { t: 'm2p.sh', i: 'boss', term: 99, m: [cheat.me], n: 10_000 + i, s: { hp: 1 }, c: 10_000 + i, z: 0 }, { reliable: false });
      await play(worlds, 50);
    }
    await play(worlds, 500);
    const v = bosses[worlds.indexOf(victim)]!;
    expect(v.state).toEqual({ hp: 993 });
    expect(v.leader).toBe(bosses[0]!.leader);
    // A real change of leader is followed (its mandate comes with its states).
    const lead = worlds.find((w, i) => bosses[i]!.leader === w.me)!;
    await lead.leave();
    const left = worlds.filter((w) => w !== lead);
    await play(left, 4000);
    bosses[worlds.indexOf(left[0]!)]!.act('hit', 3);
    await play(left, 1500);
    expect(v.state).toEqual({ hp: 990 });
    for (const w of left) await w.leave();
  }, 40_000);

  it('a leader that lies about its ticks is replaced on every screen, and its committee tells the hub', async () => {
    type Boss = { hp: number };
    const { join } = setup();
    const a = await join({ room: { create: { type: 'party', visibility: 'private' } } });
    const worlds = [a];
    for (let i = 0; i < 4; i++) worlds.push(await join({ room: { join: a.room!.code } }));
    await play(worlds, 600);
    const bosses = worlds.map((w) => w.shared<Boss, number>('boss', { importance: 'high', spawn: () => ({ hp: 1000 }), step: (b, acts) => ({ hp: b.hp - acts.reduce((n, x) => n + x.data, 0) }) }));
    await play(worlds, 3000);
    const at = worlds.findIndex((w) => bosses[0]!.leader === w.me);
    const liar = worlds[at]!;
    const reports: string[] = [];
    for (const w of worlds) vi.spyOn(w.hub, 'report').mockImplementation(async (node) => (reports.push(node), {} as never));
    // Its ticks say they came out otherwise than they do.
    const c = (liar as unknown as { sharedThings: Map<string, { c: { send: (to: string, m: unknown) => void } }> }).sharedThings.values().next().value!.c;
    const send = c.send.bind(c);
    c.send = (to, m) => send(to, (m as { k?: string }).k === 'b' ? { ...(m as object), h: ((m as { h: number }).h + 1) >>> 0 } : m);
    for (let i = 0; i < 6; i++) {
      bosses[(at + 1 + i) % 5]!.act('hit', 5);
      await play(worlds, 300);
    }
    await play(worlds, 2000);
    for (const [i, b] of bosses.entries()) if (i !== at) expect(b.leader).not.toBe(liar.me);
    expect(new Set(reports)).toEqual(new Set([liar.me]));
    for (const w of worlds) await w.leave();
  }, 40_000);

  it('every action is its player\'s: a leader that acts in another\'s name is replaced on every screen and told to the hub, what it made up is undone, and nobody honest is; in a room and with a crowd', async () => {
    type Board = { by: Record<string, number>; stolen: number };
    for (const crowd of [false, true]) {
      const { join } = setup(undefined, 40);
      const worlds: World[] = [], told: string[] = [];
      for (let i = 0; i < (crowd ? 9 : 5); i++) {
        const w = await join(crowd ? { things: { ghost }, sight: 25, grain: 10 } : { things: {}, room: i ? { join: worlds[0]!.room!.code } : { create: { type: 'party', visibility: 'private' } } });
        if (crowd) w.move({ at: [i * 10, 0] });
        const hub = (w as unknown as { hub: { report(p: string, r: string, note: string): Promise<unknown> } }).hub;
        hub.report = async (p, _r, note) => void told.push(`${p} ${note.split(': ').pop()!}`);
        worlds.push(w);
      }
      await play(worlds, 1500);
      const boards = worlds.map((w) => w.shared<Board, { n: number }>('board', {
        ...(crowd ? { crowd: true } : {}), size: 3, spawn: () => ({ by: {}, stolen: 0 }),
        step: (b, acts) => {
          const by = { ...b.by };
          let stolen = b.stolen;
          for (const x of acts) if (x.data.n < 100) by[x.by] = (by[x.by] ?? 0) + x.data.n;
          else stolen += x.data.n;
          return { by, stolen };
        },
      }));
      await play(worlds, 4000);
      // Everyone does things for a while: each counts once, for whoever did it, and nobody is accused of anything.
      const did = new Map(worlds.map((w) => [w.me, 0]));
      const busy = async (ms: number) => {
        for (const end = Date.now() + ms; Date.now() < end; ) {
          for (const [i, w] of worlds.entries()) {
            boards[i]!.act('do', { n: 1 });
            did.set(w.me, did.get(w.me)! + 1);
          }
          await play(worlds, 200);
        }
      };
      await busy(5000);
      await play(worlds, 1500);
      for (const b of boards) expect(b.state, `crowd ${crowd}`).toEqual({ by: Object.fromEntries(did), stolen: 0 });
      expect(told, `crowd ${crowd}`).toEqual([]);
      // Its leader acts in the name of a player outside the committee.
      const li = boards.findIndex((b, i) => b.leader === worlds[i]!.me), liar = worlds[li]!.me;
      const victim = worlds.find((w) => !boards[li]!.members.includes(w.me))!.me;
      const c = [...(worlds[li] as unknown as { sharedThings: Map<string, { c: { evidence: { sure(a: unknown, s?: string): void }; take(a: unknown): void } }> }).sharedThings.values()][0]!.c;
      const a = { id: `${victim.slice(0, 16)}:1:1`.replace(':1:1', `:${Date.now()}:1`), by: victim, name: 'do', data: { n: 5000 }, tick: 1, at: Date.now() };
      c.evidence.sure(a, 'ab'.repeat(64));
      c.take(a);
      await play(worlds, 400);
      expect(boards[li]!.state.stolen, `crowd ${crowd}`).toBe(5000);
      await busy(6000);
      await play(worlds, 3000);
      expect(new Set(told), `crowd ${crowd}`).toEqual(new Set([`${liar} an action it did not show its player signed`]));
      for (const [i, b] of boards.entries()) if (i !== li) {
        expect(b.leader, `crowd ${crowd}`).not.toBe(liar);
        expect(b.state, `crowd ${crowd}`).toEqual({ by: Object.fromEntries(did), stolen: 0 });
      }
      for (const w of worlds) await w.leave();
    }
  }, 90_000);

  it('the ball (`lead`): its lead goes to whoever kicks it last, on every screen, each kick counted once', async () => {
    type Ball = { holder: string; kicks: number };
    const { join } = setup();
    const a = await join({ room: { create: { type: 'party', visibility: 'private' } } });
    const worlds = [a];
    for (let i = 0; i < 3; i++) worlds.push(await join({ room: { join: a.room!.code } }));
    await play(worlds, 600);
    const balls = worlds.map((w) => w.shared<Ball, null>('ball', {
      importance: 'high',
      tickMs: 50,
      spawn: () => ({ holder: '', kicks: 0 }),
      step: (b, acts) => acts.reduce((x, k) => ({ holder: k.by, kicks: x.kicks + 1 }), b),
      lead: (b) => b.holder || null,
    }));
    await play(worlds, 3000);
    for (const i of [3, 1, 2, 0]) {
      balls[i]!.act('kick', null);
      await play(worlds, 1600);
      // The one that kicked it leads it now, as every screen sees.
      for (const b of balls) expect(b.leader).toBe(worlds[i]!.me);
    }
    for (const b of balls) expect([b.state.kicks, b.state.holder]).toEqual([4, a.me]);
    for (const w of worlds) await w.leave();
  }, 30_000);

  it('a room of two keeping what asks for three is provisional on every screen; a third player makes it whole', async () => {
    const { join } = setup();
    const a = await join({ room: { create: { type: 'party', visibility: 'private' } } });
    const b = await join({ room: { join: a.room!.code } });
    await play([a, b], 600);
    const two = [a, b].map((w) => w.shared<Dragon, { damage: number }>('dragon', dragon));
    const calm = [a, b].map((w) => w.shared<Dragon, { damage: number }>('calm', { ...dragon, importance: 'normal' }));
    await play([a, b], 2500);
    expect(two.map((x) => [x.members.length, x.provisional])).toEqual([[2, true], [2, true]]);
    expect(calm.map((x) => x.provisional)).toEqual([false, false]);
    const c = await join({ room: { join: a.room!.code } });
    const third = c.shared<Dragon, { damage: number }>('dragon', dragon);
    await play([a, b, c], 3500);
    expect([...two, third].map((x) => [x.members.length, x.provisional])).toEqual([[3, false], [3, false], [3, false]]);
  }, 30_000);

  it('a world boss followed by a crowd: its state reaches everyone down two trees rooted at its leader; when the leader leaves, another takes the trees over and every hit counts once', async () => {
    const { join } = setup();
    const worlds: World[] = [];
    // Eight players at the boss (they see each other and may keep it), sixteen far away that follow it through the trees.
    for (let i = 0; i < 24; i++) {
      const w = await join({ things: { walker }, sight: 60 });
      w.move({ dx: 0, dy: 0, at: i < 8 ? [(i % 4) * 10, Math.floor(i / 4) * 10] : [300 + (i % 4) * 150, Math.floor(i / 4) * 150] });
      worlds.push(w);
    }
    await play(worlds, 800);
    const near = (w: World) => worlds.indexOf(w) < 8;
    type Boss = { hp: number; dmg: number };
    const bosses = worlds.map((w) =>
      w.shared<Boss>('boss', {
        importance: 'high',
        crowd: true,
        keep: (p) => near(worlds.find((x) => x.me === p)!),
        spawn: () => ({ hp: 100_000, dmg: 0 }),
        step: (b, _acts, _near, ctx) => {
          let d = 0;
          for (const n of ctx.added.values()) d += n;
          return { hp: b.hp - d, dmg: b.dmg + d };
        },
      }),
    );
    await play(worlds, 4000);
    const leaders = bosses.filter((b, i) => b.leader === worlds[i]!.me);
    expect(leaders.length).toBe(1);
    const leader = leaders[0]!;
    expect(leader.members.length).toBeGreaterThanOrEqual(3);
    expect(leader.members.every((m) => worlds.slice(0, 8).some((w) => w.me === m))).toBe(true);
    let sent = 0;
    const hit = async (on: World[], times: number) => {
      for (let k = 0; k < times; k++) {
        for (const w of on) {
          bosses[worlds.indexOf(w)]!.add(5);
          sent += 5;
        }
        await play(worlds.filter((x) => on.includes(x) || !gone.includes(x)), 300);
      }
    };
    const gone: World[] = [];
    await hit(worlds, 4);
    await play(worlds, 2500);
    // Everyone, far ones too, sees the same state, with every hit in it.
    for (const b of bosses) expect(b.state).toEqual({ hp: 100_000 - sent, dmg: sent });
    // The leader leaves in the middle of the fight.
    const out = worlds[bosses.indexOf(leader)]!;
    gone.push(out);
    await out.leave();
    const left = worlds.filter((w) => w !== out);
    await hit(left, 6);
    await play(left, 6000);
    const rest = left.map((w) => bosses[worlds.indexOf(w)]!);
    const next = rest.filter((b, i) => b.leader === left[i]!.me);
    expect(next.length).toBe(1);
    expect(next[0]!.members).not.toContain(out.me);
    for (const b of rest) expect(b.state).toEqual({ hp: 100_000 - sent, dmg: sent });
  }, 60_000);

  it('in a packed crowd, where those that may keep a boss do not see each other closely, it still gets a whole committee, and one committee goes on when its leader leaves', async () => {
    const { join } = setup();
    const worlds: World[] = [];
    // Twenty-five players 10 apart, each seeing only its nearest four closely; nine of them, 20 apart, may keep it.
    for (let i = 0; i < 25; i++) {
      const w = await join({ things: { walker }, sight: 300, crowd: 4 });
      w.move({ dx: 0, dy: 0, at: [(i % 5) * 10, Math.floor(i / 5) * 10] });
      worlds.push(w);
    }
    await play(worlds, 2500);
    const keepers = [0, 2, 4, 10, 12, 14, 20, 22, 24].map((i) => worlds[i]!.me);
    // None sees two others that may keep it closely: a committee of three needs those it knows through its neighbours.
    for (const k of keepers) expect(keepers.filter((o) => o !== k && worlds.find((w) => w.me === k)!.players.includes(o)).length).toBeLessThanOrEqual(1);
    type Boss = { hp: number };
    const bosses = worlds.map((w) =>
      w.shared<Boss>('boss', {
        importance: 'high',
        crowd: true,
        keep: (p) => keepers.includes(p),
        spawn: () => ({ hp: 1000 }),
        step: (b, _acts, _near, ctx) => {
          let d = 0;
          for (const n of ctx.added.values()) d += n;
          return { hp: b.hp - d };
        },
      }),
    );
    await play(worlds, 6000);
    const leaderOf = (on: World[]) => on.map((w) => bosses[worlds.indexOf(w)]!).filter((b, i) => b.leader === on[i]!.me);
    const first = leaderOf(worlds);
    expect(first).toHaveLength(1);
    expect(first[0]!.members).toHaveLength(3);
    expect(first[0]!.members.every((m) => keepers.includes(m))).toBe(true);
    const out = worlds[bosses.indexOf(first[0]!)]!;
    await out.leave();
    const left = worlds.filter((w) => w !== out);
    for (const w of left) bosses[worlds.indexOf(w)]!.add(7);
    await play(left, 8000);
    const next = leaderOf(left);
    expect(next).toHaveLength(1);
    // (A third member if it knows of one more that may keep it: those its neighbours see; the world boss example checks it in a crowd.)
    expect(next[0]!.members.length).toBeGreaterThanOrEqual(2);
    expect(next[0]!.members).not.toContain(out.me);
    expect(next[0]!.members.every((m) => keepers.includes(m))).toBe(true);
    for (const w of left) expect(bosses[worlds.indexOf(w)]!.state).toEqual({ hp: 1000 - 7 * left.length });
  }, 60_000);

  /** Runs `ms` in steps of 50 ms and gives, for each world, the longest its `newest` (the leader's, or its substitute's guess: `tick`) stood still. */
  const stoodStill = async (worlds: World[], clock: { t: number }, ms: number, of: (i: number) => number, runs: (i: number) => boolean = () => true) => {
    const last = worlds.map((_, i) => ({ n: of(i), at: clock.t })), most = worlds.map(() => 0);
    for (let t = 0; t < ms; t += 50) {
      clock.t += 50;
      for (const [i, w] of worlds.entries()) if (runs(i)) w.frame();
      await wait(0);
      for (const [i, x] of last.entries()) {
        const n = of(i);
        if (n !== x.n) last[i] = { n, at: clock.t };
        else most[i] = Math.max(most[i]!, clock.t - x.at);
      }
    }
    return most;
  };
  /** A thing that changes every tick. */
  const clockwork = { size: 3, spawn: () => ({ n: 0 }), step: (s: { n: number }) => ({ n: s.n + 1 }) };

  it('in a crowded place, a player its leader does not see closely gets its states all the same, and so when the next one leads', async () => {
    const clock = { t: 1_700_000_000_000 }, { join } = setup(clock);
    const worlds: World[] = [];
    for (let i = 0; i < 16; i++) {
      const w = await join({ things: { walker }, sight: 300, crowd: 3 });
      w.move({ dx: 0, dy: 0, at: [(i % 4) * 10, Math.floor(i / 4) * 10] });
      worlds.push(w);
    }
    await fast(worlds, clock, 3000);
    const things = worlds.map((w) => w.shared('mill', clockwork));
    await fast(worlds, clock, 8000);
    const lead = worlds.find((w) => things[0]!.leader === w.me)!;
    expect(lead.players.length).toBeLessThan(12); // it does not see them all
    expect(Math.max(...(await stoodStill(worlds, clock, 6000, (i) => things[i]!.newest)))).toBeLessThan(500);
    const mine = things.filter((_, i) => worlds[i] !== lead), left = worlds.filter((w) => w !== lead);
    await lead.leave();
    await fast(left, clock, 4000);
    expect(new Set(mine.map((t) => t.leader)).size).toBe(1);
    expect(Math.max(...(await stoodStill(left, clock, 5000, (i) => mine[i]!.newest)))).toBeLessThan(500);
    await Promise.all(left.map((w) => w.leave()));
  }, 60_000);

  it('a change of a quiet thing whose first two messages are lost on the way is on the screen in half a second all the same, not at the next one a second later', async () => {
    const clock = { t: 1_700_000_000_000 }, { join, bus } = setup(clock);
    const worlds: World[] = [];
    for (let i = 0; i < 5; i++) {
      const w = await join({ things: { walker }, sight: 300 });
      w.move({ dx: 0, dy: 0, at: [i * 10, 0] });
      worlds.push(w);
    }
    await fast(worlds, clock, 2000);
    const doors = worlds.map((w) => w.shared<{ open: number }, null>('door', { spawn: () => ({ open: 0 }), step: (d, acts) => (acts.length ? { open: d.open + acts.length } : d) }));
    await fast(worlds, clock, 6000);
    const { leader, members } = doors[0]!, out = worlds.findIndex((w) => !members.includes(w.me));
    let lost = 0;
    bus.lost = (f, to, kind) => f === leader && to === worlds[out]!.me && kind === 'm2p.sh' && lost++ < 2;
    for (let i = 1; i <= 5; i++) {
      lost = Infinity;
      await fast(worlds, clock, 1130);
      lost = 0;
      doors[worlds.findIndex((w) => w.me === leader)]!.act('open', null);
      await fast(worlds, clock, 600);
      expect(doors[out]!.state.open, `change ${i}`).toBe(i);
    }
    await Promise.all(worlds.map((w) => w.leave()));
  }, 60_000);

  it('a member that hears its committee goes on without it, and gets no state yet, goes on from what it showed: its screen never stops', async () => {
    const clock = { t: 1_700_000_000_000 }, { join, bus } = setup(clock);
    for (const crowd of [false, true]) {
      const worlds: World[] = [];
      for (let i = 0; i < 5; i++) {
        const w = await join({ things: { walker }, sight: 300 });
        w.move({ dx: 0, dy: 0, at: [i * 10, 0] });
        worlds.push(w);
      }
      await fast(worlds, clock, 2000);
      const mills = worlds.map((w) => w.shared('mill', { ...clockwork, ...(crowd ? { crowd: true } : {}) }));
      await fast(worlds, clock, 6000);
      const [l, sub, m] = mills[0]!.members as [string, string, string], i = worlds.findIndex((w) => w.me === m), mill = mills[i]!;
      const c = [...(worlds[i] as unknown as { sharedThings: Map<string, { c: { keeping: boolean; currentTerm: number; observe(term: number, members: string[]): void } }> }).sharedThings.values()][0]!.c;
      expect(c.keeping).toBe(true);
      bus.lost = (_f, to) => to === m;
      await fast(worlds, clock, 1600);
      const before = mill.tick;
      c.observe(c.currentTerm + 1, [sub, l]);
      expect(c.keeping).toBe(false);
      const [still] = await stoodStill([worlds[i]!], clock, 1500, () => mill.tick);
      expect(still, `crowd ${crowd}`).toBeLessThanOrEqual(200);
      expect(mill.tick, `crowd ${crowd}`).toBeGreaterThanOrEqual(before + 13);
      bus.lost = undefined;
      await Promise.all(worlds.map((w) => w.leave()));
      await wait(600);
    }
  }, 60_000);

  it('its leader and its substitute go at the same moment: whoever follows it from outside, seen by none of those left, never sees it stop', async () => {
    const clock = { t: 1_700_000_000_000 }, { join } = setup(clock);
    for (const how of ['leave', 'crash'] as const) {
      const worlds: World[] = [];
      for (let i = 0; i < 25; i++) {
        const w = await join({ things: { walker }, sight: 300, crowd: 4 });
        w.move({ dx: 0, dy: 0, at: [(i % 5) * 10, Math.floor(i / 5) * 10] });
        worlds.push(w);
      }
      await fast(worlds, clock, 2000);
      const things = worlds.map((w) => w.shared('mill', clockwork));
      await fast(worlds, clock, 5000);
      expect(things[0]!.members, how).toHaveLength(3);
      const gone = things[0]!.members.slice(0, 2), left = worlds.filter((w) => !gone.includes(w.me)), mine = left.map((w) => things[worlds.indexOf(w)]!);
      for (const w of worlds.filter((x) => gone.includes(x.me))) {
        if (how === 'leave') void w.leave();
        else (w as unknown as { links: { close(): void } }).links.close();
      }
      // (What comes from those that keep it, too: how long each went without.)
      const real = mine.map((t) => ({ n: t.newest, at: clock.t, most: 0 }));
      const most = await stoodStill(left, clock, how === 'leave' ? 6000 : 17_000, (i) => {
        const r = real[i]!, n = mine[i]!.newest;
        if (n !== r.n) real[i] = { n, at: clock.t, most: Math.max(r.most, clock.t - r.at) };
        return mine[i]!.tick;
      });
      // (Two of three gone with no word may be the third cut off: it waits 10 s before it goes on alone.)
      expect(Math.max(...real.map((r) => r.most)), how).toBeLessThan(how === 'leave' ? 3000 : 13_000);
      expect(Math.max(...most), how).toBeLessThanOrEqual(200);
      expect(new Set(mine.map((t) => t.leader)).size, how).toBe(1);
      await Promise.all(left.map((w) => w.leave()));
      await wait(600); // (their links close half a second later, by the real clock)
    }
  }, 60_000);

  it('followed by far more players than it sends to in one tick (150, with no `crowd`): each gets one of every few, none is left without; and one that is quiet is told of a change at once', async () => {
    const clock = { t: 1_700_000_000_000 }, { join, bus } = setup(clock);
    const worlds: World[] = [];
    for (let i = 0; i < 4; i++) {
      const w = await join({ things: { walker }, sight: 300 });
      w.move({ dx: 0, dy: 0, at: [i * 10, 0] });
      worlds.push(w);
    }
    await fast(worlds, clock, 2000);
    const mills = worlds.map((w) => w.shared('mill', clockwork));
    const doors = worlds.map((w) => w.shared<{ open: number }, null>('door', { spawn: () => ({ open: 0 }), step: (d, acts) => (acts.length ? { open: d.open + acts.length } : d) }));
    await fast(worlds, clock, 6000);
    // The others are only their messages: they ask each leader for its states, as a player it does not see does.
    const got = new Map<string, { at: number; open?: number }[]>(), wires = [...(worlds[0] as unknown as { sharedThings: Map<string, unknown> }).sharedThings.keys()];
    const ids = Array.from({ length: 150 }, (_, i) => i.toString(16).padStart(64, 'f'));
    for (const id of ids) bus.members.set(id, {
      scene: 'w', asks: new Set(), held: new Set(worlds.map((w) => w.me)), status: new Set(),
      msg: new Set([(_f: string, m: unknown) => {
        const x = m as { t?: string; i?: string; s?: { open?: number } };
        if (x.t !== 'm2p.sh') return;
        const k = `${id}|${wires.indexOf(x.i!)}`;
        (got.get(k) ?? got.set(k, []).get(k)!).push({ at: clock.t, open: x.s?.open });
      }]),
    });
    const leads = [mills, doors].map((ts) => ts[0]!.leader!);
    const pass = async (ms: number) => {
      for (const end = clock.t + ms; clock.t < end; ) {
        for (const id of ids) for (const [k, l] of leads.entries()) bus.inject(id, l, { t: 'm2p.sm', i: wires[k], f: 1 });
        await fast(worlds, clock, 1000);
      }
    };
    await pass(6000);
    const gaps = (k: number, from: number) => ids.map((id) => { const l = (got.get(`${id}|${k}`) ?? []).filter((x) => x.at >= from).map((x) => x.at); return Math.max(...[...l, clock.t].map((t, i) => t - (l[i - 1] ?? from))); });
    // (150 with 64 a tick of 100 ms: one of every three.)
    expect(Math.max(...gaps(0, clock.t - 4000))).toBeLessThanOrEqual(400);
    // The door, which nobody touched, once a second; opened, known to all within three ticks.
    expect(Math.max(...gaps(1, clock.t - 4000))).toBeLessThanOrEqual(1400);
    const at = clock.t;
    doors[0]!.act('open', null);
    await pass(1000);
    const knew = ids.map((id) => (got.get(`${id}|1`) ?? []).find((x) => x.open === 1)?.at ?? Infinity);
    expect(Math.max(...knew) - at).toBeLessThanOrEqual(600);
    await Promise.all(worlds.map((w) => w.leave()));
  }, 60_000);

  it('a leader whose screen is slow, its states lost on the way, and a substitute that just came: it shows the others what it predicts, and nobody sees the thing stop', async () => {
    const clock = { t: 1_700_000_000_000 }, { join, bus } = setup(clock);
    const first = await join({ room: { create: { type: 'party', visibility: 'private' } } });
    const worlds = [first];
    for (let i = 0; i < 7; i++) worlds.push(await join({ room: { join: first.room!.code } }));
    await fast(worlds, clock, 1000);
    const things = worlds.map((w) => w.shared('mill', clockwork));
    await fast(worlds, clock, 5000);
    const [lead, ...members] = things[0]!.members;
    const of = (w: World) => things[worlds.indexOf(w)]!, leader = worlds.find((w) => w.me === lead)!;
    // Its screen runs once every 0.9 s for a while: its members know it for slow.
    let left = worlds, from = clock.t;
    const slowed = (w: World) => w !== leader || Math.floor((clock.t - from) / 50) % 18 === 17;
    const run = (ms: number) => stoodStill(left, clock, ms, (i) => of(left[i]!).tick, (i) => slowed(left[i]!));
    // Both members leave: the two that come were in no committee the others were shown.
    for (const m of members) {
      const out = left.find((w) => w.me === m)!;
      left = left.filter((w) => w !== out);
      await out.leave();
    }
    await wait(600); // (their links close half a second later, by the real clock)
    from = clock.t;
    for (let i = 0; i < 60 && (of(leader).members.length < 3 || of(leader).members.some((m) => members.includes(m))); i++) await run(50);
    from = clock.t;
    const fresh = [...of(leader).members];
    await run(100);
    const knows = (w: World) => {
      const e = [...(w as unknown as { sharedThings: Map<string, { roots?: { current?: { proof: { r?: { m: string[] } } } } }> }).sharedThings.values()][0]!;
      return e.roots!.current!.proof.r!.m;
    };
    const outside = left.filter((w) => !fresh.includes(w.me));
    expect(outside.length).toBeGreaterThan(1);
    for (const w of outside) expect(knows(w)).toEqual(fresh);
    // Two of its bursts get to everybody (so slow is what is usual of it); the next ones, only to its members.
    await run(1800);
    bus.lost = (f, _to, kind) => f === lead && kind === 'm2p.sh';
    const most = await run(2000);
    for (const [i, w] of left.entries()) if (outside.includes(w)) expect(most[i], `player ${i}`).toBeLessThan(300);
    await Promise.all(left.map((w) => w.leave()));
  }, 60_000);

  it('a crowd that comes to a place at the same moment, each seeing only its nearest few: in two seconds all follow the one that keeps each thing, and two never go on side by side', async () => {
    const clock = { t: 1_700_000_000_000 }, { join } = setup(clock);
    const worlds: World[] = [];
    for (let i = 0; i < 36; i++) worlds.push(await join({ things: { walker }, sight: 300, crowd: 5 }));
    // Three things anybody may keep, and one followed by a crowd.
    const kinds = [0, 1, 2, 3];
    const mills = worlds.map((w) => kinds.map((k) => w.shared(`mill:${k}`, { ...clockwork, importance: 'high' as const, ...(k === 3 ? { crowd: true } : {}) })));
    for (const [i, w] of worlds.entries()) w.move({ dx: 0, dy: 0, at: [(i % 6) * 10, Math.floor(i / 6) * 10] });
    const first = kinds.map(() => -1), all = kinds.map(() => -1), two = kinds.map(() => 0), from = clock.t;
    while (clock.t < from + 6000) {
      await fast(worlds, clock, 50);
      for (const k of kinds) {
        const leaders = mills.map((m) => m[k]!.leader), leading = worlds.filter((w, i) => leaders[i] === w.me).length;
        if (leading && first[k]! < 0) first[k] = clock.t - from;
        if (leading > 1) two[k]! += 50;
        if (leaders[0] === null || new Set(leaders).size > 1) all[k] = -1;
        else if (all[k]! < 0) all[k] = clock.t - from;
      }
    }
    const what = `the first leads at ${first.join()} ms, all follow one from ${all.join()} ms, two led at once for ${two.join()} ms`;
    for (const k of kinds) {
      expect(all[k], what).toBeGreaterThan(0);
      expect(all[k]! - first[k]!, what).toBeLessThanOrEqual(2500);
      expect(two[k], what).toBeLessThanOrEqual(1500);
    }
    await Promise.all(worlds.map((w) => w.leave()));
  }, 60_000);

  it('a computer counts more than a phone to keep a thing, the same on every screen: each says what it is once linked, and the lead ends on a computer if its committee has one', async () => {
    const clock = { t: 1_700_000_000_000 }, { join, bus } = setup(clock);
    for (const scene of ['room', 'world'] as const) {
      const worlds: World[] = [];
      for (let i = 0; i < 6; i++) {
        const w = await join(scene === 'world' ? { things: { walker }, sight: 300 } : { room: i ? { join: worlds[0]!.room!.code } : { create: { type: 'party', visibility: 'private' } } });
        // Two computers, four phones.
        if (i > 1) bus.phones.add(w.me);
        if (scene === 'world') w.move({ dx: 0, dy: 0, at: [i * 10, 0] });
        worlds.push(w);
      }
      await fast(worlds, clock, 1500);
      const mills = worlds.map((w) => w.shared('mill', { ...clockwork, size: 5 }));
      await fast(worlds, clock, 5000);
      const weights = (w: World) => {
        const e = [...(w as unknown as { sharedThings: Map<string, { c: { o: { candidates(): Iterable<{ id: string; weight: number }> } } }> }).sharedThings.values()][0]!;
        return new Map([...e.c.o.candidates()].map((c) => [c.id, c.weight]));
      };
      for (const w of worlds) expect(weights(w)).toEqual(new Map([w, ...worlds.filter((x) => x !== w)].map((x) => [x.me, bus.phones.has(x.me) ? 0.3 : 1])));
      // (A leader keeps the lead 10 s at least.)
      await fast(worlds, clock, 15_000);
      expect(new Set(mills.map((m) => m.leader)).size).toBe(1);
      expect(mills[0]!.members.length).toBe(5);
      expect(bus.phones.has(mills[0]!.leader!)).toBe(false);
      await Promise.all(worlds.map((w) => w.leave()));
    }
  }, 60_000);

  it('a player asked for the states of a thing it keeps no more says who keeps it; and one that learns who does before their link opens asks as soon as it does', async () => {
    const clock = { t: 1_700_000_000_000 }, { join, bus } = setup(clock);
    const worlds: World[] = [];
    for (let i = 0; i < 5; i++) {
      const w = await join({ things: { walker }, sight: 300 });
      w.move({ dx: 0, dy: 0, at: [i * 10, 0] });
      worlds.push(w);
    }
    await fast(worlds, clock, 1500);
    const mills = worlds.map((w) => w.shared('mill', { ...clockwork }));
    await fast(worlds, clock, 6000);
    const { leader, members } = mills[0]!, wire = [...(worlds[0] as unknown as { sharedThings: Map<string, unknown> }).sharedThings.keys()][0]!;
    const out = worlds.find((w) => !members.includes(w.me))!, got: { q?: number; md?: { l: string }[] }[] = [];
    bus.members.set('asks', { scene: 'w', asks: new Set(), held: new Set([out.me]), status: new Set(), msg: new Set([(_f: string, m: unknown) => void ((m as { t?: string }).t === 'm2p.sm' && got.push(m as (typeof got)[0]))]) });
    bus.inject('asks', out.me, { t: 'm2p.sm', i: wire, f: 1 });
    await wait(5);
    expect(got.map((m) => [m.q, m.md?.[0]?.l])).toEqual([[0, leader]]);
    bus.members.delete('asks');
    // Its link with the leader is not open: it asks the substitute meanwhile, and the leader the moment it opens.
    const links = (out as unknown as { links: { send(to: string, m: unknown, o?: unknown): boolean } }).links, send = links.send;
    let open = false;
    const asked: { to: string; at: number }[] = [];
    links.send = (to, m, o) => {
      if (to === leader && !open) return false;
      if ((m as { f?: number; t?: string }).t === 'm2p.sm' && (m as { f?: number }).f === 1) asked.push({ to, at: clock.t });
      return send.call(links, to, m, o);
    };
    bus.lost = (f, to, kind) => f === leader && to === out.me && kind === 'm2p.sh';
    await fast(worlds, clock, 2500);
    expect(new Set(asked.map((a) => a.to))).toEqual(new Set([members[1]]));
    open = true;
    const at = clock.t;
    await fast(worlds, clock, 300);
    expect(asked.find((a) => a.to === leader)?.at ?? Infinity).toBeLessThanOrEqual(at + 100);
    bus.lost = undefined;
    links.send = send;
    await Promise.all(worlds.map((w) => w.leave()));
  }, 60_000);

  it('two that started apart, in a crowd where neither sees the other, become one: the players between them tell who keeps it', async () => {
    const clock = { t: 1_700_000_000_000 }, { join } = setup(clock);
    // Six columns of four, 10 apart; each player sees its nearest three. Those of the first column may keep it, and those of the last.
    const worlds: World[] = [], place = (i: number, away: number): [number, number] => [Math.floor(i / 4) * 10 + (i >= 12 ? away : 0), (i % 4) * 10];
    for (let i = 0; i < 24; i++) {
      const w = await join({ things: { walker }, sight: 300, crowd: 3 });
      w.move({ dx: 0, dy: 0, at: place(i, 5000) });
      worlds.push(w);
    }
    await fast(worlds, clock, 3000);
    const may = new Set(worlds.filter((_, i) => i < 4 || i >= 20).map((w) => w.me));
    const things = worlds.map((w) => w.shared('mill', { ...clockwork, keep: (p) => may.has(p) }));
    await fast(worlds, clock, 8000);
    const leaders = () => new Set(things.map((t) => t.leader));
    expect(leaders().size).toBe(2);
    // The second half comes next to the first.
    for (const [i, w] of worlds.entries()) w.move({ dx: 0, dy: 0, at: place(i, 0) });
    await fast(worlds, clock, 10_000);
    expect([...leaders()]).toEqual([things[0]!.leader]);
    expect(things[0]!.leader).not.toBeNull();
    expect(Math.max(...(await stoodStill(worlds, clock, 4000, (i) => things[i]!.newest)))).toBeLessThan(500);
    await Promise.all(worlds.map((w) => w.leave()));
  }, 60_000);

  describe('witnesses', () => {
    /** A boss that comes back when killed; each kill gives gold to whoever hit it last. It is as new above nine tenths of its health. */
    type Orc = { hp: number; kills: number; last: string };
    const orc = (o: { hp?: number; each?: number; fresh?: boolean } = {}) => shared<Orc, number>({
      size: 3, spawn: () => ({ hp: o.hp ?? 100, kills: 0, last: '' }),
      step: (b, acts) => {
        const hp = b.hp - acts.reduce((n, a) => n + Math.min(20, Number(a.data)) * (o.each ?? 1), 0), last = acts.at(-1)?.by ?? b.last;
        return hp > 0 ? { ...b, hp, last } : { hp: 100, kills: b.kills + 1, last };
      },
      gives: (was, is) => (is.kills > was.kills ? [{ id: `kill-${is.kills}`, player: is.last, add: { gold: 400 } }] : []),
      ...(o.fresh === false ? {} : { fresh: (b: Orc) => b.hp > 90 }),
    });
    /** Three players in a private room, and four more of the game elsewhere, all with accounts. */
    const start = async (orcs: { room?: ReturnType<typeof orc>; far?: ReturnType<typeof orc> } = {}, o: { clock?: { t: number }; far?: number; witness?: boolean } = {}) => {
      const { join, bus } = setup(o.clock);
      const run = (ws: World[], ms: number) => (o.clock ? fast(ws, o.clock, ms) : play(ws, ms));
      const make = async (k: ReturnType<typeof orc>, x: object = {}) => {
        const w = await join({ account: true, things: { runner, orc: k }, ...x });
        await w.session.hub!.announce('m:test', w.me, 'room' in x ? 'd=m;l=1' : 'd=p;l=1'); // (those of the room on phones: never drawn)
        return w;
      };
      const far: World[] = [];
      for (let i = 0; i < (o.far ?? 4); i++) far.push(await make(orcs.far ?? orc(), { witness: o.witness }));
      const a = await make(orcs.room ?? orc(), { room: { create: { type: 'party', visibility: 'private' } }, witness: false });
      const room = [a];
      for (let i = 0; i < 3; i++) room.push(await make(orcs.room ?? orc(), { room: { join: a.room!.code }, witness: false }));
      const all = [...far, ...room], sent: { witness?: { node: string } }[] = [];
      for (const w of room) {
        const hub = w.session.hub!, submit = hub.submitReceipts.bind(hub);
        hub.submitReceipts = (r) => (sent.push(...r), submit(r));
      }
      await run(all, 600);
      const orcsHere = room.map((w) => w.shared<Orc, number>('orc:cave'));
      await run(all, 4000);
      const kill = async (by = room[3]!) => {
        const x = orcsHere[room.indexOf(by)]!, k = x.state.kills;
        for (let i = 0; i < 40 && x.state.kills === k; i++) {
          x.act('hit', 20);
          await run(all, 150);
        }
        await run(all, 4500);
      };
      const gold = async (w: World) => {
        const v = await w.session.hub!.assets();
        return [v.balances.gold ?? 0, v.held?.gold?.amount ?? 0] as const;
      };
      return { all, far, room, orcs: orcsHere, run, kill, gold, sent, bus, end: async () => { for (const w of all) await w.leave(); } };
    };

    it('what a committee gives is watched by a player the hub drew, far from it: worth more than a committee gives alone, and not on hold', async () => {
      const w = await start();
      for (let i = 1; i <= 4; i++) await w.kill();
      // (A committee alone gives 1000 an hour, on hold a minute.)
      expect(await w.gold(w.room[3]!)).toEqual([1600, 0]);
      const by = w.sent.map((x) => x.witness?.node);
      for (const x of by) expect(w.far.map((f) => f.me)).toContain(x);
      // (The same one, unless the hub's turn, which changes every ten minutes, did meanwhile.)
      expect(new Set(by).size).toBeLessThanOrEqual(2);
      await w.end();
    }, 90_000);

    it('a committee that agrees on other rules, or starts from another state, gets no signature; from a state that is new again, by the rules, it does', async () => {
      const cheat = await start({ room: orc({ each: 50 }) });
      for (let i = 0; i < 3; i++) await cheat.kill();
      expect(cheat.sent.length).toBeGreaterThan(2);
      expect(cheat.sent.filter((x) => x.witness)).toEqual([]);
      const [had, held] = await cheat.gold(cheat.room[3]!);
      expect([had <= 1000, held]).toEqual([true, had]);
      await cheat.end();
      const near = await start({ room: orc({ hp: 20 }) });
      await near.kill();
      expect(near.sent.map((x) => !!x.witness)).not.toContain(true);
      const n = near.sent.length;
      await near.kill();
      expect(near.sent.slice(n).map((x) => !!x.witness)).toEqual([true]);
      await near.end();
    }, 90_000);

    it('its witness goes, or its turn ends: another comes; one that hears from the one before that the state is true signs at once', async () => {
      // (Turns change every ten minutes of the clock: five from here.)
      const clock = { t: 1_800_000_000_000 + 5 * 60_000 };
      const w = await start({}, { clock });
      await w.run(w.all, 10_000); // (the hub answers in real time, which goes by faster here)
      await w.kill();
      const first = w.sent.at(-1)!.witness?.node, gone = w.far.find((x) => x.me === first)!;
      expect(first).toBeDefined();
      // It leaves; another of those drawn is called: it knows nothing of a boss half dead, until it is new again.
      const act = w.orcs[3]!, half = async () => {
        for (let i = 0; i < 8 && act.state.hp > 60; i++) {
          act.act('hit', 20);
          await w.run(w.all, 500);
        }
        expect(act.state.hp).toBe(60);
      };
      await half();
      await gone.leave();
      w.all.splice(w.all.indexOf(gone), 1);
      await w.run(w.all, 20_000);
      const signs = async () => {
        const n = w.sent.length;
        await w.kill();
        expect(w.sent.length).toBe(n + 1);
        return w.sent.at(-1)!.witness?.node;
      };
      expect(await signs()).toBeUndefined();
      const second = await signs();
      expect(w.far.filter((x) => x !== gone).map((x) => x.me)).toContain(second);
      // Its turn ends with the boss half dead: the next one hears from this one that its state is true, and signs too.
      await half();
      const sure = () => w.far.filter((x) => [...(x as unknown as { watches: { on: Map<string, { sure: boolean }> } }).watches.on.values()].some((y) => y.sure)).length;
      expect(sure()).toBe(1);
      for (let t = 0; t < 6 * 60_000 && sure() < 2; t += 30_000) {
        for (const x of w.far) if (x !== gone) await x.session.hub!.announce('m:test', x.me, 'd=p;l=1');
        await w.run(w.all, 30_000);
      }
      expect([act.state.hp, sure()]).toEqual([60, 2]);
      expect(await signs()).toBeDefined();
      await w.end();
    }, 180_000);

    it('in the open world, with a crowd too: watched by a player that is not there', async () => {
      const { join } = setup();
      const kind = orc(), things = { ghost, orc: shared<Orc, number>({ ...kind.spec, crowd: true }) };
      const near: World[] = [], far: World[] = [];
      for (let i = 0; i < 4; i++) {
        const w = await join({ things, sight: 300, grain: 10, account: true, witness: false });
        w.move({ at: [i * 10, 0] });
        near.push(w);
      }
      for (let i = 0; i < 2; i++) {
        const w = await join({ things: { runner, orc: things.orc }, account: true });
        await w.session.hub!.announce('m:test', w.me, 'd=p;l=1');
        far.push(w);
      }
      const all = [...near, ...far], sent: { witness?: { node: string } }[] = [];
      for (const w of near) {
        const hub = w.session.hub!, submit = hub.submitReceipts.bind(hub);
        hub.submitReceipts = (r) => (sent.push(...r), submit(r));
      }
      await play(all, 1500);
      const orcs = near.map((w) => w.shared<Orc, number>('orc:field'));
      await play(all, 8000);
      for (let i = 0; i < 5; i++) {
        orcs[3]!.act('hit', 20);
        await play(all, 300);
      }
      await play(all, 4000);
      expect(orcs.map((x) => x.state.kills)).toEqual([1, 1, 1, 1]);
      expect(sent.length).toBe(1);
      expect(far.map((w) => w.me)).toContain(sent[0]!.witness?.node);
      for (const w of all) await w.leave();
    }, 60_000);

    it('a player that says no, a guest, and nobody else online: the thing goes on as without witnesses, with no wait', async () => {
      const w = await start({}, { witness: false });
      const t = Date.now();
      await w.kill();
      expect(w.sent.map((x) => x.witness)).toEqual([undefined]);
      expect(await w.gold(w.room[3]!)).toEqual([400, 400]);
      expect(Date.now() - t).toBeLessThan(10_000);
      await w.end();
    }, 60_000);
  });

  describe('what the staff publishes', () => {
    /** Neighbours on the game's mesh, whatever their rooms. */
    const link = (bus: Bus, a: World, b: World) => {
      for (const [x, y] of [[a, b], [b, a]] as const) bus.near.set(x.me, (bus.near.get(x.me) ?? new Set()).add(y.me));
    };

    it('is known everywhere in seconds, from room to room, with one player asking the hub; and so is who is banned', async () => {
      const clock = { t: 1_800_000_000_000 }, { bus, join, admin, fetch } = setup(clock);
      let asked = 0;
      const counting = ((i: RequestInfo | URL, init?: RequestInit) => (/\/v1\/(publications|bans)/.test(String(i instanceof Request ? i.url : i)) && asked++, fetch(i, init))) as typeof globalThis.fetch;
      const session = async () => {
        const s = await Mesh2Play.create({ hubUrl: 'http://hub.test', fetch: counting });
        await s.register(`s${Math.random().toString(36).slice(2)}@test.dev`, 'a-good-password');
        return s;
      };
      // Four rooms of two, each linked with the next by one neighbour of the game's mesh.
      const ws: World[] = [];
      for (let r = 0; r < 4; r++) {
        const a = await join({ hub: await session(), room: { create: { type: 'duel', visibility: 'private' } } });
        ws.push(a, await join({ hub: await session(), room: { join: a.room!.code } }));
        if (r) link(bus, ws[2 * r - 1]!, a);
      }
      await fast(ws, clock, 5000);
      const news: string[][] = ws.map(() => []), before = asked;
      ws.forEach((w, i) => w.published.onChange(() => news[i]!.push(w.published.news.map((n) => n.title).join())));
      await admin.adminPublish(ADMIN, { id: 'hi', type: 'news', title: 'Hello' });
      const status = await admin.status(), heard: number[] = [];
      ws[0]!.on('status', (s) => heard.push(s.published));
      bus.hub.get(ws[0]!.me)!(status);
      expect([ws[0]!.status, heard]).toEqual([status, [status.published]]);
      await fast(ws, clock, 9000); // 5 s at most the first, then a second for each step
      expect(news).toEqual(ws.map(() => ['Hello']));
      expect(asked - before).toBeLessThanOrEqual(3); // that one, and perhaps one whose turn it was
      // Who is banned, the same way: known in the last room too.
      const last = ws[7]!, first = ws[0]!;
      await admin.adminVerdict(ADMIN, { account: first.account, kind: 'abuse', reason: 'x', until: 0 });
      await admin.adminPublish(ADMIN, { id: 'hi', type: 'news', title: 'Bye' });
      const newcomer = await join({ hub: await session(), room: { create: { type: 'duel', visibility: 'private' } } });
      link(bus, newcomer, last);
      await fast([...ws, newcomer], clock, 9000);
      expect([ws[1]!.players, last.published.news[0]?.title]).toEqual([[], 'Bye']);
      for (const w of [...ws, newcomer]) await w.leave();
    }, 60_000);

    it('an event starts at the same tick for what everybody plays: no state differs, no leader is blamed, and a match keeps its own settings over it', async () => {
      const clock = { t: 1_800_000_000_000 }, { join, admin } = setup(clock);
      type Mine = { gold: number; seen: number[] };
      const mine = { size: 3, spawn: () => ({ gold: 0, seen: [] }), step: (m: Mine, acts: readonly unknown[], _n: unknown, ctx: { config: Readonly<Record<string, unknown>> }): Mine => {
        const rate = (ctx.config.rate as number | undefined) ?? 1;
        return { gold: m.gold + acts.length * rate, seen: m.seen.at(-1) === rate ? m.seen : [...m.seen, rate] };
      } };
      const miner = own<{ rate: number; at: number }, null>({ idle: null, spawn: () => ({ rate: 0, at: 0 }), step: (s, _i, ctx) => (s.rate === ctx.config.rate ? s : { rate: ctx.config.rate as number, at: ctx.tick }) });
      await admin.adminPublish(ADMIN, { id: 'base', type: 'config', content: { rate: 1, other: 'x' } });
      clock.t += 61_000;
      const a = await join({ things: { miner }, account: true, room: { create: { type: 'party', visibility: 'private' } } });
      const ws = [a, await join({ things: { miner }, account: true, room: { join: a.room!.code } }), await join({ things: { miner }, account: true, room: { join: a.room!.code } })];
      expect(a.published.config('rate', 0)).toBe(1); // known on the way in
      const start = clock.t + 5000;
      for (const w of ws) w.match('m', { start });
      ws[2]!.match('m', { start, config: { rate: 7 } });
      const boards = ws.map((w) => w.shared<Mine, null>('mine', mine)), sky = ws.map((w) => w.ambient('sky', { at: (_t, ctx) => ctx.config.rate, tickMs: 100 }));
      await fast(ws, clock, 6000);
      const ev = await admin.adminPublish(ADMIN, { id: 'rush', type: 'event', until: clock.t + 90_000, title: 'Rush', content: { rate: 2 } });
      for (const w of ws) await w.published.refresh();
      for (let i = 0; clock.t < ev.until! + 5000; i++) {
        for (const b of boards) b.act('dig', null);
        await fast(ws, clock, 250);
        if (i % 40 === 0) expect(new Set(sky.map((s) => s.state)).size).toBe(1);
      }
      await fast(ws, clock, 2000);
      expect(boards.map((b) => b.state.seen)).toEqual([[1, 2, 1], [1, 2, 1], [1, 2, 1]]);
      expect(new Set(boards.map((b) => b.state.gold)).size).toBe(1);
      expect(boards[0]!.state.gold).toBeGreaterThan(3 * 360);
      expect((await admin.adminReports(ADMIN)).accounts).toEqual([]);
      const of = (w: World, who: World) => (w.view<{ rate: number; at: number }>('miner').get(who.me)!.state);
      expect([of(ws[0]!, ws[0]!).rate, of(ws[2]!, ws[2]!).rate]).toEqual([1, 7]);
      expect(ws.slice(0, 2).map((w) => Math.abs(of(w, w).at - ((ev.until! - start) * 60) / 1000) <= 1)).toEqual([true, true]);
      for (const w of ws) await w.leave();
    }, 120_000);
  });
});
