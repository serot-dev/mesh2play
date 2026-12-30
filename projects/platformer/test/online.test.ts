// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { BODIES } from '../src/rules/bodies';
import { ContactMemo, contacts, ending, isRace, placeOf, readReport, reportOf } from '../src/rules/online';
import { RaceSim, soloStart, standings, type RaceSetup, type RaceState } from '../src/rules/race';
import { CASTLE } from '../src/tracks/castle';
import { MOUNTAIN } from '../src/tracks/mountain';
import { SPRINT } from '../src/tracks/sprint';
import { Track } from '../src/rules/track';
import { OnlineRace } from '../src/app/online-race';
import { Net, race, room, type Player } from './online-net';

/** Every screen saw the race end, with the same places and times. */
function same(races: readonly OnlineRace[]): string[] {
  for (const r of races) expect(r.state!.phase).toBe('done');
  const order = standings(races[0]!.known!);
  for (const r of races) expect(standings(r.known!)).toEqual(order);
  for (const id of order) expect(new Set(races.map((r) => r.known!.runners[id]!.finish)).size, id).toBe(1);
  return order;
}

describe('a race from another screen', () => {
  const setup: RaceSetup = { track: CASTLE, players: [{ id: 'a', body: 'tall' }, { id: 'b', body: 'short' }], seed: 5 };
  const track = new Track(CASTLE);
  /** A race under way, with this changed in it. */
  const changed = (change: (s: Partial<RaceState>, r: Record<string, unknown>) => void): unknown => {
    const sim = new RaceSim(setup);
    sim.state = soloStart(setup, 'a');
    for (let i = 0; i < 240; i++) sim.step({ a: 2 });
    change(sim.state, sim.state.runners.a as unknown as Record<string, unknown>);
    return sim.state;
  };

  it('as the rules leave it, it is taken', () => {
    expect(isRace(soloStart(setup, 'a'), track)).toBe(true);
    expect(isRace(changed(() => {}), track)).toBe(true);
  });

  it('anything in it that would stop this screen is refused: missing, out of the circuit, or without end', () => {
    const bad: Parameters<typeof changed>[0][] = [
      (_, r) => (r.x = 1e300), // (counting its tiles would never end)
      (_, r) => delete r.vy,
      (_, r) => (r.gate = 99),
      (_, r) => (r.on = 99),
      (_, r) => (r.items = ['coins', 'nothing']),
      (_, r) => (r.taken = null),
      (s) => (s.mines = [null as never]),
      (s) => (s.mines = [{ x: 0, y: 0, owner: 'a', armed: 0, away: false, on: 99, dx: 0, falling: false, vy: 0 }]),
      (s) => (s.blasts = [{ x: 0, y: Number.NaN, at: 0 }]),
      (s) => (s.loose = Array.from({ length: 1000 }, () => ({ x: 0, y: 0, vx: 0, vy: 0, from: 'a', at: 0 }))),
      (s) => (s.comets = [{ owner: 'b', target: 7 as never, hit: 9 }]),
      (s) => delete s.casts,
      (s) => (s.boxes = []),
      (s) => (s.order = ['toString']),
    ];
    for (const change of bad) expect(isRace(changed(change), track), String(change)).toBe(false);
  });
});

describe('the race online: nobody waits for anybody', () => {
  it('four screens and a bot, 100 ± 50 ms and 10 % loss: everyone ends the race with the same results', async () => {
    const net = new Net({ delay: 100, jitter: 50, loss: 0.1 });
    const players = await room(net, 4);
    // What a runner is told to do is in whole numbers, as the rules take it: never from a place
    // drawn between two (a push or a swap would be lost).
    const odd: unknown[] = [];
    for (const p of players) p.world.on('affected', (a) => {
      if (Object.values((a.data ?? {}) as object).some((v) => typeof v === 'number' && !Number.isInteger(v))) odd.push([a.name, a.data]);
    });
    const { races, ticks } = await race(net, players, { bots: 1, seconds: 90 });
    expect(odd).toEqual([]);
    for (const r of races) expect(r.state!.phase).toBe('done');
    // The results come from what each runner's own screen sent: the same places and times everywhere.
    const order = standings(races[0]!.known!);
    expect(order).toHaveLength(5);
    for (const r of races) expect(standings(r.known!)).toEqual(order);
    for (const id of order) {
      const finishes = new Set(races.map((r) => r.known!.runners[id]!.finish));
      expect(finishes.size, id).toBe(1);
      // Every person finishes; the bot may still be running when the last person finishes (the race
      // waits for no bot), stopped where it is on every screen alike.
      if (!id.startsWith('bot-')) expect([...finishes][0], id).toBeGreaterThan(0);
    }
    // Every screen ran every tick on time (never held back by anyone): one tick each 16.7 ms.
    for (const tk of ticks) for (let i = 1; i < tk.length; i++) expect(tk[i]! - tk[i - 1]!).toBeLessThanOrEqual(2);
    for (const p of players) expect(p.world.net().waits).toBe(0);
  }, 120_000);

  it('a runner hit just before the line on its own screen: every screen shows the same results the moment the race ends there', async () => {
    const net = new Net({ delay: 250, jitter: 100, loss: 0.1 });
    const players = await room(net, 3);
    const gates = new Track(SPRINT).gates;
    const line = gates[gates.length - 1]!.x;
    const hit = new Set<number>();
    // What each screen shows as results: taken once, when the race ends on it (as the game does).
    const shown = new Map<number, string[]>();
    const { races } = await race(net, players, {
      seconds: 120,
      each: (_t, rs) =>
        rs.forEach((r, i) => {
          // A fireball reaches each runner a few steps before the line (more than the fastest runs in
          // a frame of two ticks), on its own screen only: the others learn of it a quarter of a
          // second later.
          const w = players[i]!.world;
          const mine = w.view<RaceState>('runner').get(w.me)?.state;
          const me = mine?.runners[w.me];
          if (me && !hit.has(i) && me.finish < 0 && me.x + BODIES[me.body].w / 2 >= line - 80) {
            hit.add(i);
            w.affect(w.me, 'hit', { kind: 'fireball', vx: -6 }, 'runner');
          }
          const s = r.known;
          if (!shown.has(i) && r.state?.phase === 'done' && s) shown.set(i, standings(s).map((id) => `${id}:${s.runners[id]!.finish}`));
        }),
    });
    expect(hit.size).toBe(3);
    for (const r of races) expect(r.state!.phase).toBe('done');
    expect(shown.size).toBe(3);
    for (const i of [1, 2]) expect(shown.get(i)).toEqual(shown.get(0));
  }, 120_000);

  it('a screen cut off for 5 seconds: the others never stop, its runner stands still there, then it is back', async () => {
    const net = new Net({ delay: 60, jitter: 20, loss: 0 });
    const players = await room(net, 3);
    const cutId = players[2]!.world.me;
    let echoed = false, backAt = -1;
    const stood: number[] = [];
    const { races, ticks } = await race(net, players, {
      seconds: 90,
      each: (t) => {
        if (t >= 6000 && t < 11_000) net.cut.add(cutId);
        else net.cut.delete(cutId);
        const seen = players[0]!.world.view<RaceState>('runner').get(cutId);
        if (t > 7000 && t < 11_000 && seen?.echo) echoed = true;
        if (t > 8500 && t < 11_000) stood.push(seen!.state.runners[cutId]!.x);
        if (t > 11_000 && backAt < 0 && seen && !seen.echo) backAt = t;
      },
    });
    expect(echoed).toBe(true);
    expect(new Set(stood).size).toBe(1); // nobody drives it
    expect(backAt).toBeGreaterThan(11_000);
    expect(backAt).toBeLessThan(12_500);
    // The others' ticks went on at the clock's pace all along, cut or not.
    for (const tk of ticks.slice(0, 2)) for (let i = 1; i < tk.length; i++) expect(tk[i]! - tk[i - 1]!).toBeLessThanOrEqual(2);
    same(races);
  }, 120_000);

  it('a player who leaves is out of every screen at once, and the race ends without waiting for it', async () => {
    const net = new Net({ delay: 40, jitter: 10, loss: 0 });
    const players = await room(net, 3);
    const leaver = players[2]!.world.me;
    let left = false;
    const { races } = await race(net, players.slice(0, 3), {
      seconds: 90,
      each: (t, rs) => {
        if (!left && t > 5000) {
          left = true;
          rs[2]!.leave();
        }
      },
    });
    for (const r of races.slice(0, 2)) {
      expect(r.state!.phase).toBe('done');
      expect(r.known!.runners[leaver]!.gone).toBe(true);
      expect(r.known!.runners[leaver]!.finish).toBe(-1);
    }
    expect(standings(races[0]!.known!)).toEqual(standings(races[1]!.known!));
  }, 120_000);
});

describe('a player who is not there for a while', () => {
  const at = (p: Player, id: string) => {
    const v = p.world.view<RaceState>('runner').get(id);
    return v && { ...v, x: v.exact.runners[id]!.x };
  };

  it('a phone locked for 8 seconds: its runner stands still on every screen, and goes on from there', async () => {
    const net = new Net({ delay: 60, jitter: 20, loss: 0.05 });
    const players = await room(net, 3);
    const id = players[1]!.world.me;
    const stood: number[] = [];
    let left = 0, back = 0;
    const { races } = await race(net, players, {
      seconds: 90,
      gaze: (i, t) => (i === 1 && t >= 6000 && t < 14_000 ? 'asleep' : 'here'),
      each: (t, rs) => {
        if (t <= 6000) left = at(players[1]!, id)!.x;
        const seen = at(players[0]!, id);
        if (t > 6200 && t < 14_000) expect(rs[0]!.absent().get(id)).toBe('away');
        if (t > 7500 && t < 14_000) stood.push(seen!.x);
        if (t > 14_000 && !back) back = at(players[1]!, id)!.x;
        if (t > 14_500) expect(rs[0]!.absent().get(id)).not.toBe('away');
      },
    });
    expect(new Set(stood).size).toBe(1);
    expect(Math.abs(stood[0]! - left)).toBeLessThan(400); // it braked (or fell), and no more
    expect(Math.abs(back - stood[0]!)).toBeLessThan(60); // where it was here is where it is
    expect(same(races)).toContain(id);
    expect(races[1]!.known!.runners[id]!.finish).toBeGreaterThan(0);
  }, 120_000);

  it('locked while it slides on ice, or where the enemies of a circuit go by: what the others saw is what happened to it', async () => {
    for (const [track, from] of [[MOUNTAIN, 3300], [CASTLE, 1950]] as const) {
      const net = new Net({ delay: 60, jitter: 20, loss: 0 });
      const players = await room(net, 2), id = players[1]!.world.me;
      let locked = Infinity, left = 0, there = 0, back = NaN;
      await race(net, players, {
        track,
        seconds: 25,
        gaze: (i, t) => (i === 1 && t > locked && t < locked + 8000 ? 'asleep' : 'here'),
        each: (t) => {
          const own = at(players[1]!, id);
          if (!own || !Number.isNaN(back)) return;
          if (locked === Infinity) {
            left = own.x;
            if (left > from) locked = t;
          } else if (t < locked + 8000) there = at(players[0]!, id)!.x;
          else back = own.x;
        },
      });
      if (track === MOUNTAIN) expect(there - left).toBeGreaterThan(60); // it went on, more than the least a step back would show below
      expect(Math.abs(back - there), track.id).toBeLessThan(60);
    }
  }, 120_000);

  it('a page in the background keeps the race: the bots it runs go on, and its runner waits with no buttons', async () => {
    const net = new Net({ delay: 60, jitter: 20, loss: 0 });
    const players = await room(net, 2);
    const id = players[0]!.world.me, far: number[] = [];
    const { races } = await race(net, players, {
      bots: 1,
      seconds: 90,
      gaze: (i, t) => (i === 0 && t >= 6000 && t < 16_000 ? 'background' : 'here'),
      each: (t, rs) => {
        if (t > 6500 && t < 16_000 && Math.floor(t / 16) % 60 === 0) far.push(rs[1]!.state!.runners['bot-1']!.x);
        if (t > 7500 && t < 16_000) expect(at(players[1]!, id)!.input).toBe(0);
      },
    });
    expect(far.length).toBeGreaterThan(8);
    expect(far.filter((x, i) => i > 0 && x !== far[i - 1]).length).toBeGreaterThan(0.7 * far.length);
    same(races);
  }, 120_000);

  it('nobody pushes a runner whose player is not there, not even on its own screen', async () => {
    const net = new Net({ delay: 60, jitter: 20, loss: 0 });
    const players = await room(net, 4), stood = new Set<number>();
    let front = -1, through = 0;
    await race(net, players, {
      seconds: 14,
      slowed: 1,
      // In the background just before the lights go green: the first of the grid, with all the others about to run over it.
      gaze: (i) => (i === front ? 'background' : 'here'),
      each: (t) => {
        if (t < 2000) return;
        const x = (i: number, on = i) => at(players[on]!, players[i]!.world.me)!.x;
        if (front < 0) front = [0, 1, 2, 3].reduce((a, b) => (x(b) > x(a) ? b : a));
        if (t < 2500) return;
        stood.add(x(front));
        for (const i of [0, 1, 2, 3]) if (i !== front && Math.abs(x(i) - x(front)) < 40) through++;
      },
    });
    expect(through).toBeGreaterThan(0);
    expect(stood.size).toBe(1);
  }, 120_000);

  it('the race ends while a phone sleeps, and the others go on to another: it is told how it ended', async () => {
    const net = new Net({ delay: 60, jitter: 20, loss: 0 });
    const players = await room(net, 3);
    const id = players[2]!.world.me;
    let next = false, truth: RaceState | null = null;
    const { races } = await race(net, players, {
      seconds: 200,
      gaze: (i, t) => (i === 2 && t >= 6000 && !next ? 'off' : 'here'),
      each: (_t, rs, { setup }) => {
        if (next || !rs.slice(0, 2).every((r) => r.state?.phase === 'done')) return;
        next = true;
        truth = structuredClone(rs[0]!.known!);
        // The others start the next race: nothing of the one before comes from them any more.
        for (const i of [0, 1]) {
          rs[i]!.dispose();
          const m = { ...setup, players: setup.players.slice(0, 2) };
          rs[i] = new OnlineRace({ world: players[i]!.world, holder: players[i]!.holder, match: 'm2', setup: m, start: net.t + 300, runs: true, bots: [] });
        }
      },
    });
    expect(next).toBe(true);
    const known = races[2]!.known!;
    expect(races[2]!.lost).toBe(false);
    expect(standings(known)).toEqual(standings(truth!));
    expect(standings(known)[2]).toBe(id); // not the winner of a race it did not see
    expect(known.runners[id]!.finish).toBe(-1);
    for (const p of standings(known)) expect(known.runners[p]!.finish).toBe(truth!.runners[p]!.finish);
  }, 120_000);

  it('a phone that wakes to an empty room has no result: nobody is left to say how it ended', async () => {
    const net = new Net({ delay: 60, jitter: 20, loss: 0 });
    const players = await room(net, 2);
    let gone = false;
    const { races } = await race(net, players, {
      seconds: 120,
      gaze: (i, t) => (i === 0 && t >= 6000 && t < 60_000 ? 'off' : 'here'),
      each: (t) => {
        if (gone || t < 40_000) return;
        gone = true;
        players[1]!.close();
      },
    });
    expect(races[0]!.lost).toBe(true);
    expect(races[0]!.state!.phase).toBe('done');
  }, 120_000);

  it('but one whose rival leaves, or is not there any more, has won: it was there all the time', async () => {
    for (const how of ['leaves', 'sleeps'] as const) {
      const net = new Net({ delay: 60, jitter: 20, loss: 0 });
      const players = await room(net, 2);
      const me = players[0]!.world.me;
      let gone = false;
      const { races } = await race(net, players, {
        seconds: 120,
        gaze: (i, t) => (how === 'sleeps' && i === 1 && t >= 6000 ? 'asleep' : 'here'),
        each: (t, rs) => {
          if (how === 'leaves' && t > 6000 && !gone) {
            gone = true;
            rs[1]!.leave();
            rs.pop();
          }
          if (how === 'sleeps' && rs[0]!.state?.phase === 'done') rs.length = 1;
        },
      });
      expect(races[0]!.lost).toBe(false);
      expect(races[0]!.state!.phase).toBe('done');
      expect(standings(races[0]!.known!)[0]).toBe(me);
      expect(races[0]!.known!.runners[me]!.finish).toBeGreaterThan(0);
    }
  }, 120_000);

  it('with no signal, a runner that reaches the line after the race ended did not finish it, there nor here', async () => {
    const net = new Net({ delay: 60, jitter: 20, loss: 0 });
    const players = await room(net, 3);
    const id = players[2]!.world.me;
    let over = 0, there: number | undefined, back = 0;
    const { races } = await race(net, players, {
      seconds: 240,
      after: 3000,
      each: (t, rs) => {
        if (t < 16_000 || back) return;
        net.cut.add(id);
        if (!over) rs[2]!.auto = () => 0; // (it waits, to be late)
        if (!over && rs.slice(0, 2).every((r) => r.state?.phase === 'done')) {
          over = t;
          rs[2]!.auto = OnlineRace.prototype.auto;
        }
        there = players[2]!.world.view<RaceState>('runner').get(id)!.last.runners[id]!.finish;
        if (there < 0) return;
        back = t;
        net.cut.delete(id);
      },
    });
    expect(over).toBeGreaterThan(0);
    expect(there!).toBeGreaterThan(races[0]!.known!.end); // on its own screen it did reach it
    expect(standings(races[0]!.known!)[2]).toBe(id);
    expect(races[0]!.known!.runners[id]!.finish).toBe(-1);
    expect(races[2]!.lost).toBe(false);
    same(races);
  }, 120_000);

  it('a player who closes the game and comes back goes on with the race where its runner was', async () => {
    const net = new Net({ delay: 60, jitter: 20, loss: 0 });
    const players = await room(net, 3);
    const id = players[1]!.world.me;
    let step = 0, left = 0;
    const { races } = await race(net, players, {
      seconds: 120,
      gaze: () => 'here',
      each: async (t, rs, { setup, start }) => {
        if (step === 0 && t > 6000) {
          step = 1;
          left = at(players[1]!, id)!.x;
          players[1]!.close();
          rs[1]!.dispose();
          rs[1] = { frame: () => null, input: () => {}, auto: () => 0, state: null } as unknown as OnlineRace;
        }
        if (step === 1 && t > 6500) {
          expect(at(players[0]!, id)).toBeUndefined();
          expect(rs[0]!.state!.runners[id]!.gone).toBe(true); // out of the picture while it is away
        }
        if (step === 1 && t > 12_000) {
          step = 2;
          players[1] = await players[1]!.open();
          expect(players[1]!.world.me).toBe(id);
        }
        if (step === 2 && players[1]!.world.players.length === 2) {
          step = 3;
          expect(rs[0]!.runnerFor(players[2]!.world.me)).not.toBeNull();
          const back = structuredClone(rs[2]!.runnerFor(id)!);
          expect(Math.abs(back.runners[id]!.x - left)).toBeLessThan(200);
          rs[1] = new OnlineRace({ world: players[1]!.world, holder: players[1]!.holder, match: 'm1', setup, start, runs: true, bots: [], back });
          rs[1]!.frame();
          expect(Math.abs(at(players[1]!, id)!.x - left)).toBeLessThan(200);
        }
      },
    });
    expect(step).toBe(3);
    const order = same(races);
    expect(order).toHaveLength(3);
    expect(races[0]!.known!.runners[id]!.gone ?? false).toBe(false);
    expect(races[0]!.known!.runners[id]!.finish).toBeGreaterThan(0);
    expect([races[1]!.partly, races[1]!.ranked]).toEqual([true, null]);
  }, 120_000);

  it('the bots go on when the screen that ran them is locked, closed or cut off: another takes them over, one screen each', async () => {
    for (const how of ['locked', 'closed'] as const) {
      const net = new Net({ delay: 60, jitter: 20, loss: 0 });
      const players = await room(net, 3);
      const host = players[0]!.world.me;
      const taken: number[] = [];
      let closed = false, moved = 0, frames = 0, was = { owner: host, x: 0, y: 0 };
      const { races } = await race(net, players, {
        bots: 2,
        seconds: 90,
        gaze: (i, t) => (how === 'locked' && i === 0 && t >= 6000 && t < 20_000 ? 'asleep' : 'here'),
        each: (t, rs) => {
          if (how === 'closed' && t > 6000 && !closed) {
            closed = true;
            players[0]!.close();
            rs[0]!.dispose();
            rs.shift();
            players.shift();
          }
          const p = players.at(-1)!, bots = [...p.world.view<RaceState>('runner').values()].filter((v) => v.name);
          if (t > 11_000 && t < 20_000) {
            expect(bots.filter((v) => v.owner !== host).map((v) => v.name).sort()).toEqual(['bot-1', 'bot-2']);
            expect(new Set(bots.filter((v) => v.owner !== host).map((v) => v.owner)).size).toBe(1);
          }
          if (t > 22_000 && rs.at(-1)!.state!.phase === 'race') expect(bots.map((v) => v.name).sort()).toEqual(['bot-1', 'bot-2']);
          if (t < 6000 || t > 20_000) return;
          const bot = rs.at(-1)!.state!.runners['bot-1']!;
          const { owner } = bots.find((v) => v.name === 'bot-1' && v.owner !== host) ?? { owner: host };
          if (owner !== was.owner) taken.push(Math.abs(bot.x - was.x));
          frames++;
          if (bot.x !== was.x || bot.y !== was.y || bot.stun || bot.respawn) moved++;
          was = { owner, x: bot.x, y: bot.y };
        },
      });
      // It went on from where it was, and never stopped.
      expect(taken).toHaveLength(1);
      expect(taken[0]!).toBeLessThan(150);
      expect(moved / frames).toBeGreaterThan(0.8);
      same(races);
    }
  }, 240_000);
});

describe('what runners do to each other online', () => {
  const setup: RaceSetup = { track: SPRINT, players: [{ id: 'a', body: 'short' }, { id: 'b', body: 'heavy' }], seed: 1 };
  const sim = new RaceSim(setup);
  /** A runner's race well into the race, with its runner at `x`. */
  const at = (id: string, x: number): RaceState => {
    const s = soloStart(setup, id);
    s.tick = 400;
    s.phase = 'race';
    Object.assign(s.runners[id]!, { x, y: s.runners[id]!.y });
    return s;
  };
  const apply = (s: RaceState, name: string, data: unknown, by: string, self: boolean) => {
    sim.restore(s);
    sim.apply(name, data, by, self);
    return sim.state;
  };
  const seen = (s: RaceState) => ({ thing: s.order[0]!, owner: s.order[0]!, name: '', state: s });

  it('a fireball reaching a runner: its screen applies the hit, and the fireball goes for everyone', () => {
    const a = at('a', 1000);
    const b = at('b', 1400);
    const r = a.runners.a!;
    b.fireballs.push({ n: 3, x: r.x + 10, y: r.y + 10, vx: -16, vy: 0, owner: 'b', life: 100 });
    const memo = new ContactMemo();
    const out = contacts({ ...seen(a) }, [seen(b)], ['b', 'a'], memo);
    expect(out).toEqual([
      { self: true, player: 'a', thing: '', action: 'hit', data: { kind: 'fireball', vx: -6 } },
      { self: false, player: 'b', thing: '', action: 'gone', data: { what: 'fireball', n: 3 } },
    ]);
    expect(contacts(seen(a), [seen(b)], ['b', 'a'], memo)).toEqual([]); // once
    expect(apply(a, 'hit', { kind: 'fireball', vx: -6 }, 'a', true).runners.a!.stun).toBeGreaterThan(0);
    expect(apply(a, 'hit', { kind: 'fireball', vx: -6 }, 'b', false).runners.a!.stun).toBe(0); // only its own screen decides a hit
    expect(apply(b, 'gone', { what: 'fireball', n: 3 }, 'a', false).fireballs).toHaveLength(0);
  });

  it('a dropped coin goes to the first who asks its owner, and is counted once', () => {
    const a = at('a', 1000);
    let b = at('b', 1600);
    b.loose.push({ n: 5, x: a.runners.a!.x + 20, y: a.runners.a!.y + 20, vx: 0, vy: 0, from: 'b', at: 380 });
    const memo = new ContactMemo();
    expect(contacts(seen(a), [seen(b)], ['b', 'a'], memo)).toContainEqual({ self: false, player: 'b', thing: '', action: 'take', data: { n: 5, to: 'a' } });
    b = apply(b, 'take', { n: 5, to: 'a' }, 'a', false);
    expect(b.loose).toHaveLength(0);
    const again = apply(b, 'take', { n: 5, to: 'c' }, 'c', false); // someone else, a moment later: nothing left
    expect(again.gave).toEqual([{ n: 5, to: 'a', tick: 400 }]);
    const credit = contacts(seen(a), [seen(b)], ['b', 'a'], memo);
    expect(credit).toContainEqual({ self: true, player: 'a', thing: '', action: 'coin', data: {} });
    expect(contacts(seen(a), [seen(b)], ['b', 'a'], memo).filter((c) => c.action === 'coin')).toEqual([]);
    expect(apply(a, 'coin', {}, 'a', true).runners.a!.coins).toBe(1);
    expect(apply(a, 'coin', {}, 'b', false).runners.a!.coins).toBe(0); // nobody else gives coins
  });

  it('two pressed together push each other for a moment, then go through each other until they have been apart', () => {
    const memo = new ContactMemo();
    const pushed = (tick: number, gap: number) => {
      const a = at('a', 1000), b = at('b', 1000 + gap);
      a.tick = b.tick = tick;
      b.runners.b!.y = a.runners.a!.y + BODIES.short.h - BODIES.heavy.h;
      return contacts(seen(a), [seen(b)], ['b', 'a'], memo).some((c) => c.action === 'push');
    };
    const ticks = (from: number, to: number, gap: number) => Array.from({ length: to - from }, (_, k) => pushed(from + k, gap));
    expect(ticks(400, 440, 20)).not.toContain(false);
    expect(ticks(441, 700, 20)).not.toContain(true); // nobody blocks the way for ever
    expect(ticks(700, 720, 300)).not.toContain(true); // apart
    expect(pushed(721, 20)).toBe(false); // not for long enough
    expect(ticks(722, 760, 300)).not.toContain(true);
    expect(pushed(761, 20)).toBe(true);
  });

  it('a swap used while standing on somebody: only the swap, not a jump to where that head was', () => {
    const a = at('a', 1000), b = at('b', 1010), c = at('b', 3000);
    c.order = ['c'];
    c.runners = { c: { ...c.runners.b!, body: 'short' } };
    a.runners.a!.y = b.runners.b!.y - BODIES.short.h + 5;
    expect(contacts(seen(a), [seen(b), seen(c)], ['c', 'a', 'b'], new ContactMemo())).toEqual([{ self: true, player: 'a', thing: '', action: 'push', data: { y: b.runners.b!.y - BODIES.short.h } }]);
    a.casts = [{ n: 1, item: 'swap', tick: 399 }];
    const out = contacts(seen(a), [seen(b), seen(c)], ['c', 'a', 'b'], new ContactMemo());
    expect(out.map((x) => [x.player, x.action])).toEqual([['a', 'swap'], ['c', 'swap']]);
    // The same if the swap is another's, and comes in the tick of the push: a push moves a runner a little, or nothing.
    const { x, y } = apply(a, 'swap', out[0]!.data, 'a', true).runners.a!;
    expect(x).toBeGreaterThan(2900);
    for (const far of [{ y: y - 500 }, { y: y + 500 }, { dx: 150 }]) {
      const s = structuredClone(sim.state), r = apply(s, 'push', far, 'a', true).runners.a!;
      expect([r.x, r.y], JSON.stringify(far)).toEqual([x, y]);
    }
    const thrown = apply(at('a', 1000), 'hit', { kind: 'mine', vx: 40, vy: -40 }, 'a', true).runners.a!;
    expect([thrown.stun > 0, thrown.vx, thrown.vy]).toEqual([true, 0, 0]);
  });

  it('nobody bumps into an Echo, stands on it or swaps with it; nor into its runner when it is back in the same place, until they part', () => {
    const memo = new ContactMemo();
    const meet = (tick: number, gap: number, echo: boolean) => {
      const a = at('a', 1000), b = at('b', 1000 + gap);
      a.tick = b.tick = tick;
      b.runners.b!.y = a.runners.a!.y + BODIES.short.h - BODIES.heavy.h;
      return contacts(seen(a), [{ ...seen(b), echo }], ['b', 'a'], memo).length;
    };
    for (let t = 400; t < 500; t++) expect(meet(t, 20, true)).toBe(0);
    for (let t = 500; t < 600; t++) expect(meet(t, 20, false)).toBe(0);
    for (let t = 600; t < 640; t++) expect(meet(t, 300, false)).toBe(0);
    expect(meet(640, 20, false)).toBe(1);
    const a = at('a', 1000), b = at('b', 1010), c = at('b', 3000);
    a.runners.a!.y = b.runners.b!.y - BODIES.short.h + 5;
    expect(contacts(seen(a), [{ ...seen(b), echo: true }], ['b', 'a'], new ContactMemo())).toEqual([]);
    // The swap is with the nearest ahead that is there; with nobody, nothing.
    a.casts = [{ n: 1, item: 'swap', tick: 399 }];
    c.order = ['c'];
    c.runners = { c: c.runners.b! };
    const swap = (cThere: boolean) => contacts(seen(a), [{ ...seen(b), echo: true }, { ...seen(c), echo: !cThere }], ['c', 'b', 'a'], new ContactMemo()).map((x) => x.player);
    expect([swap(true), swap(false)]).toEqual([['a', 'c'], []]);
  });

  it('a runner that begins to run here (a bot taken over, a player who is back) does nothing again of what it did before', () => {
    const a = at('a', 1000), b = at('b', 3000);
    a.casts = [{ n: 1, item: 'bolt', tick: 390 }];
    b.gave = [{ n: 5, to: 'a', tick: 390 }];
    expect(contacts(seen(a), [seen(b)], ['b', 'a'], new ContactMemo()).map((c) => c.action)).toEqual(['bolt', 'coin']);
    expect(contacts(seen(a), [seen(b)], ['b', 'a'], new ContactMemo(400))).toEqual([]);
  });

  it('who leaves without finishing is last; who leaves after the line keeps its place, and the last call it started', () => {
    const of = (gone: Record<string, boolean>, finish: Record<string, number>) => {
      const s = new RaceSim({ ...setup, players: ['a', 'b', 'c'].map((id) => ({ id, body: 'short' as const })) }).state;
      s.order.forEach((id, i) => Object.assign(s.runners[id]!, { x: 3000 - 1000 * i, gone: !!gone[id], finish: finish[id] ?? -1 }));
      return s;
    };
    expect(standings(of({}, {}))).toEqual(['a', 'b', 'c']);
    expect(standings(of({ a: true }, {}))).toEqual(['b', 'c', 'a']);
    const s = of({ c: true }, { c: 500 }), none = new Set<string>();
    expect(standings(s)).toEqual(['c', 'a', 'b']);
    expect(placeOf(s, 'a')).toEqual({ place: 2, racers: 3 });
    expect(ending(s, none, none, none, 600).firstFinish).toBe(500);
  });

  it('a report of the race that is not one of this race is not read', () => {
    const s = new RaceSim(setup).state, good = reportOf(s, -1);
    expect(readReport(JSON.parse(JSON.stringify(good)), setup, 100)).toEqual(good);
    const [a, b] = good.runners;
    for (const bad of [null, {}, { ...good, end: 1e9 }, { ...good, end: 1.5 }, { end: -1, runners: [a] }, { end: -1, runners: [a, a] }, { end: -1, runners: [a, { ...b, id: 'x' }] }, { end: -1, runners: [a, { ...b, finish: 1e9 }] }, { end: -1, runners: [a, { ...b, x: '3' }] }, { end: -1, runners: [a, { ...b, coins: -1 }] }, { end: -1, runners: [a, null] }])
      expect(readReport(bad, setup, 100), JSON.stringify(bad)).toBeNull();
  });

  it('items that need the others are aimed by whoever used them; pushes move the lighter runner more', () => {
    const a = at('a', 1000);
    const b = at('b', 3000);
    a.casts = [{ n: 1, item: 'bolt', tick: 399 }, { n: 2, item: 'comet', tick: 399 }];
    const out = contacts(seen(a), [seen(b)], ['b', 'a'], new ContactMemo());
    expect(out).toContainEqual({ self: false, player: 'b', thing: '', action: 'bolt', data: {} });
    expect(out).toContainEqual({ self: false, player: 'b', thing: '', action: 'comet', data: { at: 399 + 120 } });
    expect(apply(b, 'bolt', {}, 'a', false).runners.b!.slowUntil).toBeGreaterThan(400);
    // Side by side, overlapping: the short one (a) is pushed further than the heavy one (b) would be.
    const near = at('b', a.runners.a!.x + 20);
    near.runners.b!.y = a.runners.a!.y + BODIES.short.h - BODIES.heavy.h; // feet on the same ground
    const pa = contacts(seen(a), [seen(near)], ['b', 'a'], new ContactMemo()).find((c) => c.action === 'push');
    const pb = contacts(seen(near), [seen(a)], ['b', 'a'], new ContactMemo()).find((c) => c.action === 'push');
    expect(Math.abs(pa!.data.dx as number)).toBeGreaterThan(Math.abs(pb!.data.dx as number));
  });
});
