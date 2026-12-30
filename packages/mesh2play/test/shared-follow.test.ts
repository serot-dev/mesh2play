// Mesh2Play — developed by Serot.Dev — MIT License
/** A shared thing and those that follow it: the lead that moves, crowds, trees and losses. */
import { describe, expect, it } from 'vitest';
import { Mesh2Play, own, shared, type World } from 'mesh2play';
import { ADMIN, type Bus, dragon, fast, ghost, play, runner, setup, wait, walker, type Dragon } from './players';

describe('joinWorld: a shared thing followed by many', () => {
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
