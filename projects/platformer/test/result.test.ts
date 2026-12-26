// Mesh2Play — developed by Serot.Dev — MIT License
// The rankings: a race's times and its winner, confirmed by the others and signed by them.
import { describe, expect, it, vi } from 'vitest';
import { own } from 'mesh2play';
import { TRACKS } from '../src/tracks';
import { autopilot } from '../src/rules/autopilot';
import { runnerKind } from '../src/rules/online';
import { RaceSim, soloStart, standings, withPlace, type RaceSetup, type RaceState } from '../src/rules/race';
import { TIME_BOARD, WINS_BOARD } from '../src/rules/result';
import { RunCheck, RunRecorder, Sightings, readLog, type RunLog } from '../src/rules/run';
import type { OnlineRace } from '../src/app/online-race';
import { Net, race, room, type Player } from './online-net';

const track = TRACKS[0]!;
/** What each screen found of the others' runs. */
const checksOf = (r: OnlineRace) => new Map([...(r as unknown as { checks: Map<string, RunCheck> }).checks].map(([who, c]) => [who, c.result]));
/** Those that finished: an automatic runner may still be on its way when the last call runs out. */
const finishers = (r: OnlineRace) => Object.entries(r.known!.runners).filter(([id, x]) => /^[0-9a-f]{64}$/.test(id) && x.finish >= 0).map(([id]) => id);
const board = async (p: Player, id: string) => (await p.game.hub!.leaderboard(id)).entries;

describe('the rankings', () => {
  it('four people and two bots on a bad network: every screen confirms every run, and the hub has their times and the winner', async () => {
    const net = new Net({ delay: 100, jitter: 50, loss: 0.1 });
    const players = await room(net, 4, { accounts: true });
    const { races } = await race(net, players, { track, bots: 2, seconds: 300, after: 12_000 });
    const known = races[0]!.known!, ids = finishers(races[0]!), start = known.start;
    expect(ids.length).toBeGreaterThan(1);
    for (const [i, r] of races.entries()) for (const id of ids) if (id !== players[i]!.world.me)
      expect(checksOf(r).get(id), `${i} of ${id.slice(0, 4)}`).toEqual({ time: known.runners[id]!.finish - start });
    for (const [i, r] of races.entries()) expect(r.ranked).toBe(ids.includes(players[i]!.world.me) || null);
    expect((await board(players[0]!, TIME_BOARD + track.id)).map((e) => e.score)).toEqual(ids.map((id) => known.runners[id]!.finish - start).sort((a, b) => a - b));
    const first = players.find((p) => p.world.me === standings(known)[0]);
    expect(await board(players[0]!, WINS_BOARD)).toEqual(first ? [{ player: first.game.account!.id, score: 1 }] : []);
  }, 240_000);

  it('a phone locked for a while, with the bots on it, and a page in the background: their runs and the others\' are confirmed all the same', async () => {
    const net = new Net({ delay: 60, jitter: 20, loss: 0.02 });
    const players = await room(net, 5, { accounts: true });
    const { races } = await race(net, players, {
      track, bots: 2, seconds: 400, after: 12_000,
      gaze: (i, t) => (i === 0 && t > 20_000 && t < 28_000 ? 'asleep' : i === 1 && t > 30_000 && t < 38_000 ? 'background' : 'here'),
    });
    const known = races[2]!.known!, ids = finishers(races[2]!);
    expect(ids.length).toBeGreaterThan(2);
    // (Those two did not see all of it, so they may not vouch for the others.)
    for (const r of races.slice(2)) for (const id of ids) if (id !== r.me) expect(checksOf(r).get(id), id.slice(0, 4)).toEqual({ time: known.runners[id]!.finish - known.start });
    for (const r of races) expect(r.ranked).toBe(ids.includes(r.me) || null);
  }, 240_000);

  it('one only waits in the room and one leaves the race but not the room: the three who finish are in the rankings', async () => {
    const net = new Net({ delay: 60, jitter: 20, loss: 0.02 });
    const players = await room(net, 5, { accounts: true });
    let left = false;
    const { races } = await race(net, players, {
      track, racers: 4, seconds: 300, after: 12_000,
      each: (t, rs) => {
        if (left || t < 20_000) return;
        left = true;
        rs[3]!.leave();
      },
    });
    const ids = finishers(races[0]!);
    expect(ids.length).toBeGreaterThan(1);
    const times = await board(players[0]!, TIME_BOARD + track.id);
    expect(times.map((e) => e.player).sort()).toEqual(players.filter((p) => ids.includes(p.world.me)).map((p) => p.game.account!.id).sort());
    expect(await board(players[0]!, WINS_BOARD)).toHaveLength(1);
  }, 240_000);

  it("a modified game that runs faster wins the race, but nobody confirms it: neither its time nor its win is on the hub, and the others' times are", async () => {
    const net = new Net({ delay: 60, jitter: 20, loss: 0.02 });
    const players = await room(net, 4, {
      accounts: true,
      things: (i, holder) => {
        const honest = runnerKind(() => holder.setup);
        if (i !== 3) return honest;
        const step = honest.spec.step;
        return own<RaceState, number>({ ...honest.spec, step: (s, input, ctx) => {
          const out = step(s, input, ctx), r = out.runners[out.order[0]!]!;
          if (out.phase === 'race' && ctx.tick % 20 === 0 && r.vx > 5) r.x += 20;
          return out;
        } });
      },
    });
    const cheat = players[3]!, { races } = await race(net, players, { track, seconds: 300, after: 12_000 });
    for (const r of races.slice(0, 3)) {
      expect(checksOf(r).get(cheat.world.me)).toEqual({ no: expect.stringContaining('elsewhere') });
    }
    const honest = finishers(races[0]!).filter((id) => id !== cheat.world.me);
    expect(honest.length).toBeGreaterThan(0);
    expect(races[3]!.ranked).toBe(false);
    const times = await board(players[0]!, TIME_BOARD + track.id);
    expect(times).toHaveLength(honest.length);
    expect(times.some((e) => e.player === cheat.game.account!.id)).toBe(false);
    expect((await board(players[0]!, WINS_BOARD)).some((e) => e.player === cheat.game.account!.id)).toBe(false);
  }, 240_000);

  it('one who says a time alone puts nothing on the hub; with two people, or for a guest, nothing is asked of it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const net = new Net({ delay: 30, jitter: 5, loss: 0 });
    const players = await room(net, 3, { accounts: true });
    for (const p of players) p.holder.raced = () => true;
    const said = players.map((p) => p.world.shared('result:made-up'));
    const claim = { who: players[0]!.world.me, track: track.id, time: 60 };
    said[1]!.act('saw', claim);
    said[1]!.act('saw', claim);
    said[0]!.act('saw', claim); // its own word counts for nothing
    for (const bad of [null, { who: 'x', track: track.id }, { ...claim, track: 'nowhere' }, { ...claim, time: -1 }, { ...claim, time: 1.5 }]) for (const s of said) s.act('saw', bad);
    for (let k = 0; k < 400; k++) {
      net.t += 16;
      net.deliver();
      for (const p of players) p.world.frame();
      if (k % 5 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    expect(said[2]!.state).toEqual({ said: { [JSON.stringify([claim.who, track.id, 60])]: [players[1]!.world.me] } });
    expect(await board(players[0]!, TIME_BOARD + track.id)).toEqual([]);

    const two = new Net({ delay: 30, jitter: 5, loss: 0 }), pair = await room(two, 2, { accounts: true });
    const { races } = await race(two, pair, { track, bots: 2, seconds: 300, after: 6000 });
    for (const r of races) expect(r.ranked).toBe(null);
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('hub did not take'))).toEqual([]);
    warn.mockRestore();
  }, 240_000);
});

describe('a run, run again', () => {
  const setup: RaceSetup = { track, players: [{ id: 'a', body: 'short' }, { id: 'b', body: 'tall' }, { id: 'c', body: 'heavy' }], seed: 5 };
  interface Twist {
    /** After each tick, at the runner's own screen. */
    after?: (s: RaceState) => void;
    /** Something that its game does to it before a tick. */
    act?: (s: RaceState) => [string, unknown] | undefined;
    place?: number;
    /** Ticks its device sleeps: run with nothing pressed when it wakes. */
    asleep?: [number, number];
    /** …or it says that they never ran, to stop where it is while a danger passes. */
    stopped?: boolean;
    /** How much later than it finished the others hear of it. */
    late?: number;
    from?: number;
  }
  /** A runner's race on its own screen, and what another screen saw of it, and of `b`, which goes along. */
  const run = (o: Twist = {}): { log: RunLog; seen: Sightings; time: number } => {
    const sim = new RaceSim({ ...setup, bots: [] }), rec = new RunRecorder(), seen = new Sightings();
    sim.state = soloStart(setup, 'a');
    for (let t = 1; t < 20_000; t++) {
      sim.state.tick = t - 1;
      if (o.asleep && t > o.asleep[0] && t <= o.asleep[1]) {
        if (!o.stopped) sim.step({ a: 0 });
        continue;
      }
      const a = o.act?.(sim.state);
      if (a) {
        sim.apply(a[0], a[1], 'a', true);
        rec.act(t, a[0], a[1], true);
      }
      const input = withPlace(autopilot(sim, 'a'), o.place ?? 1, 3);
      sim.step({ a: input });
      o.after?.(sim.state);
      rec.tick(t, input);
      const r = sim.state.runners.a!, done = r.finish >= 0;
      if ((t % 9 === 0 || done) && t >= (o.from ?? 0)) seen.see('a', t, sim.state, t + (done ? (o.late ?? 10) : 10));
      // `b` runs a little behind it all along, but never where it could push it.
      if (t % 9 === 0) seen.see('b', t, { ...sim.state, runners: { b: { ...r, x: Math.max(0, r.x - 2500), finish: -1 } } }, t + 10);
      if (done) return { log: readLog(JSON.parse(JSON.stringify(rec.log)))!, seen, time: r.finish - sim.state.start };
    }
    throw new Error('it never finished');
  };
  const check = (r: ReturnType<typeof run>, log = r.log) => new RunCheck(setup, 'a', log, r.seen).run(() => true);

  it('an honest one gives its time, a little at a time too; a device that slept pays for it', () => {
    const r = run();
    expect(check(r)).toEqual({ time: r.time });
    const c = new RunCheck(setup, 'a', r.log, r.seen);
    let turns = 0;
    while (!c.result) {
      let left = 1;
      c.run(() => left-- > 0);
      turns++;
    }
    expect(c.result).toEqual({ time: r.time });
    expect(turns).toBeGreaterThan(50);
    const slept = run({ asleep: [900, 1500] });
    expect(slept.log.inputs).toEqual(expect.arrayContaining([901, 0, 1501]));
    expect(check(slept)).toEqual({ time: slept.time });
    expect(slept.time).toBeGreaterThan(r.time + 400);
    expect(check(run({ asleep: [900, 1500], stopped: true }))).toEqual({ no: expect.stringContaining('elsewhere') });
  });

  it('anything a modified game could say is not confirmed', () => {
    const no = (why: string) => ({ no: expect.stringContaining(why) });
    // Faster than its body, its log as if it were not.
    expect(check(run({ after: (s) => s.tick % 60 === 0 && (s.runners.a!.x += 30) }))).toEqual(no('elsewhere'));
    // Pushed on by nobody; swapped to where nobody is.
    expect(check(run({ act: (s) => (s.phase === 'race' && s.tick % 60 === 0 ? ['push', { dx: 60, dvx: 5 }] : undefined) }))).toEqual(no('push'));
    const swap = (s: RaceState) => ({ x: s.runners.a!.x + 5000, y: s.runners.a!.y, vx: 5, vy: 0, gate: s.runners.a!.gate, on: -1, launch: 0, coyote: 0, ground: false, bounce: false });
    expect(check(run({ act: (s) => (s.tick === 600 ? ['swap', swap(s)] : undefined) }))).toEqual(no('swap'));
    // Always the last, it says, for the best of the boxes.
    expect(check(run({ place: 3 }))).toEqual(no('not in that place'));
    // Its finish heard of long after, or the run not seen from the start: it could have been worked out.
    expect(check(run({ late: 600 }))).toEqual(no('late'));
    expect(check(run({ from: 1000 }))).toEqual(no('not seen from the start'));
    // Another log than what was seen.
    const r = run(), other = run({ asleep: [900, 960] });
    expect(check(r, other.log)).toEqual(no('at tick 9'));
    expect(check(r, { ...r.log, inputs: r.log.inputs.slice(0, 20) })).toEqual({ no: expect.any(String) });
    expect(check(r, { inputs: [], acts: [] })).toEqual({ no: expect.any(String) });
  });

  it('a swap with one that falls down a pit, much lower than where it was seen, could be; with one much higher, not', () => {
    const swap = (dy: number) => {
      const r = run({ act: (s) => (s.tick === 900 ? ['swap', { x: s.runners.a!.x + 50, y: s.runners.a!.y + dy, vx: 5, vy: 0, gate: s.runners.a!.gate, on: -1, launch: 0, coyote: 0, ground: false, bounce: false }] : undefined) });
      const at = r.seen.list('a').find((s) => s.t >= 890)!, there = soloStart(setup, 'c');
      Object.assign(there.runners.c!, { x: at.x, y: at.y });
      r.seen.see('c', 890, there, 900);
      return [check(r), r.time] as const;
    };
    const [down, time] = swap(1500);
    expect(down).toEqual({ time });
    expect(swap(-1500)[0]).toEqual({ no: 'swap from nobody at tick 901' });
  });

  it('beside a runner whose signal dropped, by where its Echo was here; and to say it is ahead of its place is no gain', () => {
    const push = (s: RaceState): [string, unknown] | undefined => (s.tick === 900 ? ['push', { dx: 5, dvx: 1 }] : undefined);
    const r = run({ act: push });
    expect(check(r)).toEqual({ no: 'push from nobody at tick 901' });
    const near = r.seen.list('a').find((s) => s.t >= 900)!, there = soloStart(setup, 'c');
    r.seen.see('c', 1, there, 10);
    expect(check(r)).toEqual({ no: 'push from nobody at tick 901' });
    Object.assign(there.runners.c!, { x: near.x + 100, y: near.y });
    r.seen.guess('c', 905, there);
    expect(check(r)).toEqual({ time: r.time });
    // Last of three because of two that were ahead of it with no signal.
    const last = run({ place: 3 });
    expect(check(last)).toEqual({ no: expect.stringContaining('not in that place') });
    last.seen.see('c', 1, there, 10);
    there.runners.c!.gate = 99;
    for (let t = 30; t < 20_000; t += 30) last.seen.guess('c', t, there);
    expect(check(last)).toEqual({ time: last.time });
  });

  it('what is no log is not read', () => {
    const { log } = run({ asleep: [900, 960] });
    expect(readLog(log)).toEqual(log);
    for (const bad of [
      null, 3, 'x', {}, { ...log, inputs: [1] }, { ...log, inputs: [5, 1, 4, 1] }, { ...log, inputs: [1, 0xf0] }, { ...log, inputs: [0, 1] }, { ...log, inputs: [1, 1.5] },
      { ...log, inputs: [1e9, 1] }, { ...log, acts: [[-1, 2, 3]] }, { ...log, acts: [[0, 2, 3]] }, { ...log, acts: [[1, 'push', {}]] },
      { ...log, acts: [[1, 2, NaN]] }, { ...log, acts: [[1, 2, 3, 4]] }, { ...log, acts: [[1e9, 2, 3]] }, { ...log, acts: Array.from({ length: 20_001 }, () => [1, 0, 0]) },
    ]) expect(readLog(bad), JSON.stringify(bad)?.slice(0, 80)).toBe(null);
  });
});
