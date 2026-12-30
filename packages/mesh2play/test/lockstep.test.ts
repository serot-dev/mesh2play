// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { lockstep, type Lockstep, type World } from 'mesh2play';
import { play, setup } from './players';

/** Fighters that move and hit: deterministic, whole numbers. */
class Arena {
  state: { t: number; x: Record<string, number> } = { t: 0, x: {} };
  snapshots = 0;
  snapshot() {
    this.snapshots++;
    return structuredClone(this.state);
  }
  restore(s: unknown) {
    this.state = structuredClone(s) as Arena['state'];
  }
  step(inputs: Readonly<Record<string, number>>) {
    for (const [p, dx] of Object.entries(inputs)) this.state.x[p] = (this.state.x[p] ?? 0) + dx * ((this.state.t % 5) + 1);
    this.state.t++;
  }
}

/** `n` players in a room, their messages taking `delayMs`. */
async function room(n: number, delayMs: number) {
  const { join } = setup(undefined, delayMs);
  const first = await join({ room: { create: { type: 'party', visibility: 'private' } } });
  const worlds: World[] = [first];
  for (let i = 1; i < n; i++) worlds.push(await join({ room: { join: first.room!.code } }));
  await play(worlds, 300);
  return worlds;
}

/** What two screens have for the newest tick both are sure of (none for a moment while one of them corrects itself). */
async function sure(worlds: World[], a: Lockstep<number>, b: Lockstep<number>): Promise<[unknown, unknown]> {
  for (let i = 0; i < 100; i++) {
    const t = Math.min(...[a, b].flatMap((m) => [m.play.session.confirmedTick, m.tick - 1]));
    const [x, y] = [a, b].map((m) => m.play.session.settledState(t));
    if (x !== undefined && y !== undefined) return [x, y];
    await play(worlds, 20);
  }
  throw new Error('no tick both screens are sure of');
}

describe('lockstep: a match every screen runs whole', () => {
  it('rollback: starts at the same moment, nobody waits, and every screen has the same; who leaves is out of it at the same tick', async () => {
    const worlds = await room(3, 80); // (longer than a busy machine is late: a change of input always comes after its tick)
    const players = worlds.map((w) => w.me), start = worlds[0]!.now() + 300;
    const sims = worlds.map(() => new Arena());
    let now = 0;
    const matches = worlds.map((w, i) => lockstep<number>(w, { match: 'm1', players, start, sim: sims[i]!, emptyInput: 0, input: () => ((now + i) % 3) - 1, isInput: (v): v is number => v === 0 || v === 1 || v === -1 }));
    expect(matches.map((m) => m.tick)).toEqual([0, 0, 0]);
    const each = setInterval(() => now++, 90);
    await play(worlds, 2300);
    const ticks = matches.map((m) => m.tick);
    // Two seconds at 60 a second, on every screen, a few ticks apart at most.
    expect(Math.min(...ticks)).toBeGreaterThan(105);
    expect(Math.max(...ticks) - Math.min(...ticks)).toBeLessThan(8);
    expect(matches.reduce((n, m) => n + m.play.stats.rollbacks, 0)).toBeGreaterThan(0);
    await worlds[2]!.room!.leave();
    expect(worlds[2]!.channel).toBeNull();
    const at = matches[2]!.tick;
    await play(worlds, 2500);
    expect(matches[2]!.tick).toBe(at); // stopped with its room
    const [a, b] = matches as [Lockstep<number>, Lockstep<number>, Lockstep<number>];
    expect([...a.play.dropped.keys()]).toEqual([players[2]]);
    expect([...a.play.dropped]).toEqual([...b.play.dropped]);
    while (Math.min(a.tick, b.tick) <= at + 60) await play(worlds, 100); // they go on without it (a busy machine takes longer)
    const [x, y] = await sure(worlds, a, b);
    expect(x).toEqual(y);
    clearInterval(each);
    a.leave();
    b.leave();
    await Promise.all(worlds.map((w) => w.leave()));
  }, 30_000);

  it('orders only (`maxPrediction: 0`): no snapshot but those the desync checks need, no rollback, the same on every screen', async () => {
    const worlds = await room(2, 25);
    const players = worlds.map((w) => w.me), start = worlds[0]!.now() + 200;
    const sims = worlds.map(() => new Arena());
    const desyncs: number[] = [];
    let orders = 0;
    const matches = worlds.map((w, i) => lockstep<number>(w, { match: 'rts', players, start, sim: sims[i]!, emptyInput: 0, input: () => (++orders % 7 === 0 ? 1 : 0), tickMs: 50, inputDelay: 2, maxPrediction: 0, checkEvery: 10, onDesync: (t) => void desyncs.push(t) }));
    await play(worlds, 3200);
    for (const [i, m] of matches.entries()) {
      expect(m.tick).toBeGreaterThan(52); // 20 a second: it never waited long
      expect(m.play.stats.rollbacks).toBe(0);
      expect(sims[i]!.snapshots).toBeLessThanOrEqual(Math.ceil(m.tick / 10) + 1);
      m.leave();
    }
    expect(desyncs).toEqual([]);
    expect(sims[0]!.state.x[players[0]!]).toBeGreaterThan(0);
    const [x, y] = sims.map((s) => s.state).sort((p, q) => p.t - q.t);
    expect(y!.t - x!.t).toBeLessThanOrEqual(2);
    await Promise.all(worlds.map((w) => w.leave()));
  }, 30_000);

  it('a screen that stops for a moment runs what it missed, without the others waiting', async () => {
    const worlds = await room(2, 5);
    const players = worlds.map((w) => w.me);
    let at = worlds[0]!.now(); // each screen's own time to run
    const clocks = [0, 0], sims = worlds.map(() => new Arena());
    // (Their clock is the test's: 16 ms a turn.)
    const matches = worlds.map((w, i) => lockstep<number>(new Proxy(w, { get: (t, k) => (k === 'now' ? () => at + clocks[i]! : Reflect.get(t, k, t)) }), { match: 'h', players, start: at, sim: sims[i]!, emptyInput: 0, input: () => 1, run: false }));
    const turn = async (n: number, who: number[]) => {
      for (let i = 0; i < n; i++) {
        at += 1000 / 60;
        for (const w of who) matches[w]!.frame();
        await play(worlds, 6);
      }
    };
    await turn(30, [0, 1]);
    const before = matches[0]!.tick;
    await turn(9, [0]); // the second one's page is busy for 150 ms
    expect(matches[0]!.tick).toBeGreaterThanOrEqual(before + 8);
    expect(matches[0]!.play.stats.stalls).toBe(0);
    await turn(6, [0, 1]);
    expect(Math.abs(matches[0]!.tick - matches[1]!.tick)).toBeLessThanOrEqual(1);
    expect(matches[0]!.alpha).toBeGreaterThanOrEqual(0);
    expect(matches[0]!.alpha).toBeLessThanOrEqual(1);
    for (const m of matches) m.leave();
    await Promise.all(worlds.map((w) => w.leave()));
  }, 30_000);

  it('out of a room, it says so', async () => {
    const { join } = setup();
    const w = await join();
    expect(() => lockstep(w, { match: 'm', players: [w.me], sim: new Arena(), emptyInput: 0, input: () => 0 })).toThrow('lockstep: enter a room first');
    await w.leave();
  });
});
