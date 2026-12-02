import { describe, expect, it } from 'vitest';
import { hashState } from '@mesh2play/core';
import { BODIES, BODY_IDS } from '../src/rules/bodies';
import {
  ACTION,
  AFTER_FIRST,
  COUNTDOWN,
  HZ,
  JUMP,
  LEFT,
  RIGHT,
  RaceSim,
  isInput,
  raceTime,
  standings,
  type RaceSetup,
} from '../src/rules/race';
import { autopilot } from '../src/rules/autopilot';
import { TILE, TrackSketch, type TrackData } from '../src/rules/track';
import { ATHLETICS } from '../src/tracks/athletics';

/** A flat test strip with markers, plus whatever a test draws on it. */
function strip(draw: (s: TrackSketch) => void = () => {}): TrackData {
  const s = new TrackSketch(80, 12).fill(0, 10, 79, 11, '#');
  s.put(4, 9, 'S');
  s.put(70, 9, 'F');
  draw(s);
  return { id: 'strip', name: { en: 'Strip', es: 'Tira' }, rows: s.rows() };
}
const race = (track: TrackData, players: RaceSetup['players']) => {
  const sim = new RaceSim({ track, players });
  while (sim.state.phase === 'countdown') sim.step({});
  return sim;
};
const run = (sim: RaceSim, ticks: number, input: (id: string) => number) => {
  for (let i = 0; i < ticks; i++) sim.step(Object.fromEntries(sim.state.order.map((id) => [id, input(id)])));
};

describe('bodies', () => {
  it('every body adds up to 12: different, never better', () => {
    for (const id of BODY_IDS) {
      const s = BODIES[id].stats;
      expect(s.speed + s.jump + s.weight + s.agility).toBe(12);
    }
  });

  it('the short body fits through a one-tile gap; the tall and heavy ones do not', () => {
    const tunnel = strip((s) => s.fill(20, 2, 30, 8, '#')); // a block resting one tile above the floor
    for (const id of BODY_IDS) {
      const sim = race(tunnel, [{ id: 'p', body: id }]);
      run(sim, 300, () => RIGHT);
      const passed = sim.state.runners.p!.x > 31 * TILE;
      expect(passed, id).toBe(id === 'short');
    }
  });

  it('only the tall body jumps four tiles up from the floor', () => {
    const ledge = strip((s) => s.fill(10, 6, 12, 6, '='));
    for (const id of BODY_IDS) {
      const sim = race(ledge, [{ id: 'p', body: id }]);
      sim.state.runners.p!.x = 10 * TILE + 10; // under the platform
      run(sim, 1, () => JUMP);
      run(sim, 60, () => JUMP);
      run(sim, 30, () => 0);
      expect(sim.state.runners.p!.y + BODIES[id].h === 6 * TILE, id).toBe(id === 'tall');
    }
  });

  it('only the heavy body breaks crates, and only by running into them (not by being pushed)', () => {
    const crates = strip((s) => s.fill(20, 6, 21, 9, 'b'));
    for (const id of BODY_IDS) {
      const sim = race(crates, [{ id: 'p', body: id }]);
      run(sim, 300, () => RIGHT);
      expect(sim.state.runners.p!.x > 22 * TILE, id).toBe(id === 'heavy');
      expect(sim.state.broken.length > 0, id).toBe(id === 'heavy');
    }
    // A heavy runner shoving a short one into the crates breaks nothing.
    const sim = race(crates, [
      { id: 'a', body: 'heavy' },
      { id: 'b', body: 'short' },
    ]);
    const [a, b] = [sim.state.runners.a!, sim.state.runners.b!];
    b.x = 20 * TILE - BODIES.short.w - 2;
    a.x = b.x - BODIES.heavy.w + 10;
    run(sim, 20, (id) => (id === 'a' ? RIGHT : 0));
    expect(sim.state.broken).toEqual([]);
  });
});

describe('the race', () => {
  it('nobody moves during the countdown, and jump held through it does not jump at the start', () => {
    const sim = new RaceSim({ track: ATHLETICS, players: [{ id: 'a', body: 'short' }] });
    const at = { ...sim.state.runners.a! };
    for (let i = 0; i < COUNTDOWN; i++) sim.step({ a: RIGHT | JUMP });
    expect(sim.state.phase).toBe('race');
    expect(sim.state.runners.a!.x).toBe(at.x);
    sim.step({ a: RIGHT | JUMP });
    expect(sim.state.runners.a!.vy).toBeGreaterThanOrEqual(0); // still on the ground
  });

  it('is deterministic: the same inputs give the same state, and a restored snapshot replays the same', () => {
    const players: RaceSetup['players'] = BODY_IDS.map((body, i) => ({ id: `p${i}`, body }));
    const a = new RaceSim({ track: ATHLETICS, players });
    const b = new RaceSim({ track: ATHLETICS, players });
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) % 16;
    const inputs: Record<string, number>[] = Array.from({ length: 900 }, () =>
      Object.fromEntries(players.map((p) => [p.id, rnd()])),
    );
    let mid = a.snapshot();
    inputs.forEach((i, t) => {
      a.step(i);
      b.step(i);
      if (t === 400) mid = a.snapshot();
    });
    expect(hashState(a.state)).toBe(hashState(b.state));
    const c = new RaceSim({ track: ATHLETICS, players });
    c.restore(mid);
    inputs.slice(401).forEach((i) => c.step(i));
    expect(hashState(c.state)).toBe(hashState(a.state));
  });

  it('a heavy runner barging into a light one moves it more than the other way round', () => {
    const moved = (mover: 'heavy' | 'short', still: 'heavy' | 'short') => {
      const sim = race(strip(), [
        { id: 'a', body: mover },
        { id: 'b', body: still },
      ]);
      const [a, b] = [sim.state.runners.a!, sim.state.runners.b!];
      a.x = 20 * TILE;
      b.x = a.x + BODIES[mover].w + 80;
      const from = b.x;
      run(sim, 40, (id) => (id === 'a' ? RIGHT : 0));
      return b.x - from;
    };
    expect(moved('heavy', 'short')).toBeGreaterThan(moved('short', 'heavy') + 100);
  });

  it('falling in the water sends you back to the last gate passed', () => {
    const pit = strip((s) => {
      s.put(15, 9, 'C');
      s.fill(25, 10, 40, 11, '~');
    });
    const sim = race(pit, [{ id: 'p', body: 'heavy' }]);
    run(sim, 300, () => RIGHT);
    const r = sim.state.runners.p!;
    expect(r.falls).toBeGreaterThan(0);
    expect(r.gate).toBe(1);
    expect(r.x + BODIES.heavy.w / 2).toBeLessThan(25 * TILE);
  });

  it('gates count only in order, and the race ends 15 s after the first finisher', () => {
    const sim = race(ATHLETICS, [
      { id: 'a', body: 'short' },
      { id: 'b', body: 'heavy' },
    ]);
    // Jumping a runner past a checkpoint (as a cheat would) skips nothing: gates go one by one.
    sim.state.runners.b!.x = sim.track.gates[2]!.x + 10;
    sim.step({});
    expect(sim.state.runners.b!.gate).toBe(1);
    let t = 0;
    while (sim.state.runners.a!.finish < 0 && t++ < 60 * HZ) sim.step({ a: autopilot(sim, 'a'), b: 0 });
    expect(sim.state.firstFinish).toBe(sim.state.runners.a!.finish);
    run(sim, AFTER_FIRST, () => 0);
    expect(sim.state.phase).toBe('done');
    expect(standings(sim.state)).toEqual(['a', 'b']);
  });

  it('honest case: two runners crossing the line in the same tick both finish, ordered by who was further past it', () => {
    const sim = race(strip(), [
      { id: 'a', body: 'tall' },
      { id: 'b', body: 'heavy' },
    ]);
    const line = sim.track.gates.at(-1)!.x;
    const [a, b] = [sim.state.runners.a!, sim.state.runners.b!];
    a.y = b.y = 0; // in the air, apart, so they do not push each other
    a.x = line - BODIES.tall.w / 2 - 3;
    b.x = line - BODIES.heavy.w / 2 - 1;
    b.y = 4 * TILE;
    a.vx = b.vx = 12;
    sim.step({ a: RIGHT, b: RIGHT });
    expect(a.finish).toBe(sim.state.tick);
    expect(b.finish).toBe(sim.state.tick);
    expect(standings(sim.state)).toEqual(['b', 'a']); // b was 2 units further past the line
  });

  it('inputs from the network are checked: only whole numbers using the four action bits', () => {
    expect([0, 15, LEFT | JUMP | ACTION].every(isInput)).toBe(true);
    expect([-1, 16, 1.5, '3', null].some(isInput)).toBe(false);
  });

  it('balance: on the athletics track the three bodies finish within 3% of each other', () => {
    const times = BODY_IDS.map((body) => {
      const sim = new RaceSim({ track: ATHLETICS, players: [{ id: 'p', body }] });
      for (let i = 0; i < 90 * HZ && sim.state.phase !== 'done'; i++) sim.step({ p: autopilot(sim, 'p') });
      expect(sim.state.runners.p!.falls, body).toBe(0);
      return raceTime(sim.state, 'p');
    });
    expect(Math.min(...times)).toBeGreaterThan(0);
    expect(Math.max(...times) / Math.min(...times)).toBeLessThan(1.03);
  });
});
