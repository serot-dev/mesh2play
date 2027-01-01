// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { createHub } from '@mesh2play/hub/server';
import { Mesh2Play, joinWorld, own, shared, type World } from 'mesh2play';
import { Bus, ghost, play, runner, setup, shots, wait, walker, type Runner, type Walker, type Ghost } from './players';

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
    await expect(joinWorld({ hub: session, app: { id: 'test', version: '1' }, things: { runner }, connect: new Bus().connect, run: false })).rejects.toMatchObject({ code: 'hub_outdated', status: 404 });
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

  it('a spectator does nothing to the others nor to what they share, by an area either', async () => {
    const target = own<{ hp: number }, number>({ idle: 0, spawn: () => ({ hp: 10 }), step: (s) => s, position: () => ({ x: 0, y: 0 }), affect: (s) => ({ hp: s.hp - 1 }) });
    const things = { target, chest: shared<{ n: number }, null>({ spawn: () => ({ n: 0 }), step: (s, acts) => ({ n: s.n + acts.length }) }) };
    const { join } = setup();
    const a = await join({ things, room: { create: { type: 'duel' } } });
    const b = await join({ things, room: { join: a.room!.code } });
    const s = await join({ things, room: { join: a.room!.code, as: 'spectator' } });
    const all = [a, b, s], chests = all.map((w) => w.shared<{ n: number }, null>('chest'));
    await play(all, 1500);
    s.affect(a.me, 'hit', null, 'target');
    s.affectArea({ x: 0, y: 0 }, 5, 'blast', null);
    expect(chests[2]!.act('open', null)).toBe('');
    await expect(chests[2]!.attempt('open', null).outcome).resolves.toBe('undone');
    chests[1]!.act('open', null);
    b.affect(a.me, 'hit', null, 'target');
    await play(all, 800);
    expect(a.view<{ hp: number }>('target').get(a.me)!.state).toEqual({ hp: 9 });
    expect(b.view<{ hp: number }>('target').get(b.me)!.state).toEqual({ hp: 10 });
    expect(chests.map((c) => c.state.n)).toEqual([1, 1, 1]);
    expect(chests[0]!.members).not.toContain(s.me);
  });

  it('a room that cannot be entered leaves nothing behind: no place kept in it, no links open', async () => {
    const { bus, join } = setup();
    const a = await join({ room: { create: { type: 'duel' } } });
    const failing: typeof bus.connect = async (o) => {
      const l = await bus.connect(o);
      return Object.create(l, { enter: { value: async (s: unknown) => { if (s) throw new Error('no way in'); } } }) as typeof l;
    };
    await expect(join({ connect: failing, room: { join: a.room!.code } })).rejects.toThrow('no way in');
    await expect(join({ room: { join: 'ZZZZZZ' } })).rejects.toMatchObject({ status: 404 });
    await wait(600);
    expect([...bus.members.keys()]).toEqual([a.me]);
    const b = await join({ room: { join: a.room!.code } }); // its place is free
    expect(b.room!.players.length).toBe(2);
  });

  it('stops waiting for a place: once it has it, `cancel` does not take it out', async () => {
    const { join } = setup();
    const a = await join({ room: { create: { type: 'duel' } } });
    const b = await join({ room: { join: a.room!.code } });
    const c = await join();
    const w = (await c.rooms.join(a.room!.code)) as { ready: Promise<unknown>; cancel(): void };
    await b.room!.leave();
    await w.ready;
    w.cancel();
    await wait(50);
    await a.room!.lock(false); // (the hub's view of the room now)
    expect(a.room!.players).toEqual([a.me, c.me]);
  }, 10_000);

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

  it('has one of each shared thing, though its players do not see each other', async () => {
    const { join } = setup();
    // Four players, 1,000 apart, who see 120: a big map with few people in it.
    const first = await join({ things: { walker }, sight: 120, room: { create: { type: 'royale', visibility: 'private' } } });
    const worlds = [first];
    for (let i = 1; i < 4; i++) worlds.push(await join({ things: { walker }, sight: 120, room: { join: first.room!.code } }));
    worlds.forEach((w, i) => w.move({ dx: 0, dy: 0, at: [i * 1000, 0] }));
    const doors = worlds.map((w) => w.shared<{ by: string[] }>('door', { spawn: () => ({ by: [] }), step: (d, acts) => (acts.length ? { by: [...d.by, ...acts.map((a) => a.by)] } : d) }));
    await play(worlds, 6000);
    for (const w of worlds) expect(w.players).toEqual([]);
    expect(new Set(doors.map((d) => d.leader)).size).toBe(1);
    // What each one does to it, all see.
    doors.forEach((d) => d.act('open', null));
    await play(worlds, 2500);
    for (const d of doors) expect([...d.state.by].sort()).toEqual(worlds.map((w) => w.me).sort());
    // Whoever leads it goes: another goes on with it, as it was.
    const gone = worlds.findIndex((w) => w.me === doors[0]!.leader), rest = worlds.filter((_, i) => i !== gone), left = doors.filter((_, i) => i !== gone);
    await worlds[gone]!.leave();
    await play(rest, 8000);
    expect(new Set(left.map((d) => d.leader)).size).toBe(1);
    expect(rest.map((w) => w.me)).toContain(left[0]!.leader);
    for (const d of left) expect(d.state.by).toHaveLength(4);
  }, 40_000);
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
