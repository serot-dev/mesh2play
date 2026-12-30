// Mesh2Play — developed by Serot.Dev — MIT License
/** A shared thing: versions, bans, committees that meet, attempts, and leaders that lie. */
import { describe, expect, it, vi } from 'vitest';
import { Mesh2Play, joinWorld, type World } from 'mesh2play';
import { ADMIN, fast, ghost, play, setup } from './players';

describe('joinWorld: a shared thing, who may and who lies', () => {
  it('two versions of the game in one open world (a page open since yesterday): each keeps its own shared things by its own rules, nobody is found at fault, each is told of the other, and a chest gives once', async () => {
    const { join } = setup();
    const at = (version: string) => ({ things: { ghost }, sight: 300, grain: 10, account: true, app: { id: 'race', version } });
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
    await expect(joinWorld({ hub: again, app: { id: 'test', version: '1' }, things: {}, run: false })).rejects.toMatchObject({ code: 'banned', more: { account: id } });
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
});
