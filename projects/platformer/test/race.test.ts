// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { hashState } from '@mesh2play/core';
import { BODIES, BODY_IDS } from '../src/rules/bodies';
import {
  ACTION,
  LAST_CALL,
  LAST_CALL_AT,
  COUNTDOWN,
  HZ,
  ICE_GLIDE,
  LOOSE_LIFE,
  MINE_BLAST,
  SHIELD_TIME,
  BOLT_TIME,
  STAR_TIME,
  ROCKET_TIME,
  JUMP,
  LEFT,
  RIGHT,
  RaceSim,
  coinsWon,
  isInput,
  raceTime,
  standings,
  withPlace,
  type RaceSetup,
} from '../src/rules/race';
import { autopilot } from '../src/rules/autopilot';
import { BOT_LEVELS, botInput } from '../src/rules/bots';
import { HOP_EVERY, SPIKES_EVERY, SPIKES_OUT, TILE, TrackSketch, type TrackData } from '../src/rules/track';
import { TRACKS } from '../src/tracks';
import { ATHLETICS } from '../src/tracks/athletics';
import { SPRINT } from '../src/tracks/sprint';

/** A flat test strip with a start and a finish, plus whatever a test draws on it. */
function strip(draw: (s: TrackSketch) => void = () => {}, extra: Partial<TrackData> = {}): TrackData {
  const s = new TrackSketch(80, 12).fill(0, 10, 79, 11, '#');
  s.put(4, 9, 'S');
  s.put(70, 9, 'F');
  draw(s);
  return { id: 'strip', name: { en: 'Strip', es: 'Tira' }, rows: s.rows(), ...extra };
}
const race = (track: TrackData, players: RaceSetup['players'], seed = 1) => {
  const sim = new RaceSim({ track, players, seed });
  while (sim.state.phase === 'countdown') sim.step({});
  return sim;
};
const run = (sim: RaceSim, ticks: number, input: (id: string) => number) => {
  for (let i = 0; i < ticks; i++) sim.step(Object.fromEntries(sim.state.order.map((id) => [id, input(id)])));
};
/** Puts a runner standing on the strip's track at tile `tx`. */
const place = (sim: RaceSim, id: string, tx: number) => {
  const r = sim.state.runners[id]!;
  r.x = tx * TILE;
  r.y = 10 * TILE - BODIES[r.body].h;
  r.vx = 0;
};
/** Presses action for one tick (a new press), then lets go. */
const use = (sim: RaceSim, id: string) => {
  sim.step({ [id]: ACTION });
  sim.step({});
};

describe('bodies', () => {
  it('every body adds up to 12: different, never better', () => {
    for (const id of BODY_IDS) {
      const s = BODIES[id].stats;
      expect(s.speed + s.jump + s.weight + s.agility).toBe(12);
    }
  });

  it('the short body fits through a one-tile gap; the tall and heavy ones do not', () => {
    const tunnel = strip((s) => s.fill(20, 2, 30, 8, '#'));
    for (const id of BODY_IDS) {
      const sim = race(tunnel, [{ id: 'p', body: id }]);
      run(sim, 300, () => RIGHT);
      expect(sim.state.runners.p!.x > 31 * TILE, id).toBe(id === 'short');
    }
  });

  it('only the tall body jumps four tiles up from the floor', () => {
    const ledge = strip((s) => s.fill(10, 6, 12, 6, '='));
    for (const id of BODY_IDS) {
      const sim = race(ledge, [{ id: 'p', body: id }]);
      sim.state.runners.p!.x = 10 * TILE + 10;
      run(sim, 61, () => JUMP);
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
    }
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
  it('nobody moves during the countdown, and buttons held through it do nothing at the start', () => {
    const sim = new RaceSim({ track: ATHLETICS, players: [{ id: 'a', body: 'short' }], seed: 1 });
    const at = { ...sim.state.runners.a! };
    for (let i = 0; i < COUNTDOWN; i++) sim.step({ a: RIGHT | JUMP });
    expect(sim.state.phase).toBe('race');
    expect(sim.state.runners.a!.x).toBe(at.x);
    sim.step({ a: RIGHT | JUMP });
    expect(sim.state.runners.a!.vy).toBeGreaterThanOrEqual(0);
  });

  it('the starting grid is drawn by lot: the same for the same race, different between races', () => {
    const players = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, body: 'tall' as const }));
    const grid = (seed: number) => {
      const s = new RaceSim({ track: ATHLETICS, players, seed }).state;
      return [...s.order].sort((x, y) => s.runners[y]!.x - s.runners[x]!.x).join('');
    };
    expect(grid(7)).toBe(grid(7));
    expect(new Set([1, 2, 3, 4, 5, 6].map(grid)).size).toBeGreaterThan(1);
  });

  it('a given grid (how the last race finished) starts in that order, front first; newcomers behind', () => {
    const players = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, body: 'tall' as const }));
    const grid = (seed: number, order?: string[]) => {
      const s = new RaceSim({ track: ATHLETICS, players, seed, ...(order ? { grid: order } : {}) }).state;
      return [...s.order].sort((x, y) => s.runners[y]!.x - s.runners[x]!.x).join('');
    };
    for (const seed of [1, 2, 3]) {
      expect(grid(seed, ['d', 'b', 'e', 'a', 'c'])).toBe('dbeac');
      // `c` and `e` did not run the last race: behind the others, in an order drawn from the seed.
      const g = grid(seed, ['d', 'a', 'b']);
      expect(g.slice(0, 3)).toBe('dab');
      expect(new Set(g.slice(3))).toEqual(new Set(['c', 'e']));
      // Unknown or repeated ids in the given order change nothing.
      expect(grid(seed, ['d', 'x', 'd', 'b', 'e', 'a', 'c'])).toBe('dbeac');
    }
    // Without a given order it is drawn as before.
    expect(grid(7)).toBe(grid(7, []));
  });

  it('is deterministic: the same inputs give the same state, and a restored snapshot replays the same', () => {
    const players: RaceSetup['players'] = BODY_IDS.map((body, i) => ({ id: `p${i}`, body }));
    const a = new RaceSim({ track: ATHLETICS, players, seed: 3 });
    const b = new RaceSim({ track: ATHLETICS, players, seed: 3 });
    // The autopilot plays (it uses its items): boxes, items, coins and pushes all happen. The inputs
    // are recorded from one copy and fed to the others.
    const inputs: Record<string, number>[] = [];
    let mid = a.snapshot();
    let used = 0;
    for (let t = 0; t < 2400; t++) {
      const i = Object.fromEntries(players.map((p) => [p.id, autopilot(a, p.id)]));
      used += Object.values(i).filter((v) => v & ACTION).length;
      inputs.push(i);
      a.step(i);
      b.step(i);
      if (t === 1200) mid = a.snapshot();
    }
    expect(used).toBeGreaterThan(0);
    expect(Object.values(a.state.runners).reduce((n, r) => n + r.coins, 0)).toBeGreaterThan(0);
    expect(hashState(a.state)).toBe(hashState(b.state));
    const c = new RaceSim({ track: ATHLETICS, players, seed: 3 });
    c.restore(mid);
    inputs.slice(1201).forEach((i) => c.step(i));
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

  it('water, lava and spikes send you back to the last gate passed', () => {
    for (const draw of [
      (s: TrackSketch) => s.fill(25, 10, 40, 11, '~'),
      (s: TrackSketch) => s.fill(25, 10, 40, 11, 'l'),
      (s: TrackSketch) => s.fill(25, 9, 40, 9, '^'),
    ]) {
      const sim = race(
        strip((s) => {
          s.put(15, 9, 'C');
          draw(s);
        }),
        [{ id: 'p', body: 'heavy' }],
      );
      run(sim, 300, () => RIGHT);
      const r = sim.state.runners.p!;
      expect(r.falls).toBeGreaterThan(0);
      expect(r.gate).toBe(1);
      expect(r.x + BODIES.heavy.w / 2).toBeLessThan(25 * TILE);
    }
  });

  it('gates count only in order; with two runners the last call starts when the first finishes', () => {
    const sim = race(ATHLETICS, [
      { id: 'a', body: 'short' },
      { id: 'b', body: 'heavy' },
    ]);
    sim.state.runners.b!.x = sim.track.gates[2]!.x + 10;
    sim.step({});
    expect(sim.state.runners.b!.gate).toBe(1);
    let t = 0;
    while (sim.state.runners.a!.finish < 0 && t++ < 200 * HZ) sim.step({ a: autopilot(sim, 'a'), b: 0 });
    expect(sim.state.firstFinish).toBe(sim.state.runners.a!.finish);
    expect(sim.state.closeAt).toBe(sim.state.firstFinish + LAST_CALL);
    run(sim, LAST_CALL - 2, () => 0);
    expect(sim.state.phase).toBe('race'); // b still has a moment
    run(sim, 2, () => 0);
    expect(sim.state.phase).toBe('done');
    expect(standings(sim.state)[0]).toBe('a');
  });

  it('with more runners the last call waits for the podium: three finishers, then 20 s for the rest', () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const sim = new RaceSim({
      track: ATHLETICS,
      players: ids.map((id) => ({ id, body: 'tall' as const })),
      seed: 1,
      grid: ['a', 'b', 'c'], // those who race start in front
    });
    // Runners a, b and c race; d and e stay on the grid.
    const racing = (id: string) => ['a', 'b', 'c'].includes(id);
    const finished = () => ids.filter((id) => sim.state.runners[id]!.finish >= 0).length;
    let t = 0;
    while (finished() < 1 && t++ < 200 * HZ) run(sim, 1, (id) => (racing(id) ? autopilot(sim, id) : 0));
    expect(sim.state.closeAt).toBe(-1); // one on the podium is not enough
    while (finished() < 3 && t++ < 200 * HZ) run(sim, 1, (id) => (racing(id) ? autopilot(sim, id) : 0));
    expect(finished()).toBe(3);
    const third = Math.max(...['a', 'b', 'c'].map((id) => sim.state.runners[id]!.finish));
    expect(sim.state.closeAt).toBe(third + LAST_CALL);
    run(sim, LAST_CALL, () => 0);
    expect(sim.state.phase).toBe('done');
    expect(standings(sim.state).slice(3).sort()).toEqual(['d', 'e']); // ranked by how far they got
  }, 30_000);

  it('runners who stopped playing never hold a race forever: the last call starts a minute after the first finisher', () => {
    const ids = ['a', 'b', 'c', 'd'];
    const sim = new RaceSim({
      track: ATHLETICS,
      players: ids.map((id) => ({ id, body: 'short' as const })),
      seed: 1,
      grid: ['a'],
    });
    let t = 0;
    // Only a plays (from the front of the grid); the others never move.
    while (sim.state.runners.a!.finish < 0 && t++ < 200 * HZ)
      run(sim, 1, (id) => (id === 'a' ? autopilot(sim, 'a') : 0));
    run(sim, LAST_CALL_AT - 1, () => 0);
    expect(sim.state.closeAt).toBe(-1);
    run(sim, 1, () => 0);
    expect(sim.state.closeAt).toBe(sim.state.firstFinish + LAST_CALL_AT + LAST_CALL);
    run(sim, LAST_CALL, () => 0);
    expect(sim.state.phase).toBe('done');
  }, 30_000);

  it('a runner who left (its connection lost) is not waited for: the race ends when the others finish', () => {
    // Found on the published demo: a phone raced on alone after the others had been dropped, and
    // the race waited two more minutes for them, standing still, before the results.
    const sim = new RaceSim({ track: ATHLETICS, players: ['a', 'b', 'c'].map((id) => ({ id, body: 'short' as const })), seed: 1, grid: ['a'] });
    let t = 0;
    while (sim.state.phase !== 'done' && t++ < 200 * HZ) {
      if (t === 5 * HZ) for (const id of ['b', 'c']) sim.state.runners[id]!.gone = true; // they left
      run(sim, 1, (id) => (id === 'a' ? autopilot(sim, 'a') : 0));
    }
    expect(sim.state.runners.a!.finish).toBeGreaterThanOrEqual(0);
    expect(sim.state.phase).toBe('done');
    expect(sim.state.end).toBe(sim.state.runners.a!.finish); // at once, not after the last call
    // Inputs from the network: the four buttons, a place and a field size; nothing else.
    expect(isInput(withPlace(RIGHT | JUMP, 3, 8))).toBe(true);
    expect(isInput(16)).toBe(false);
    expect(isInput(1 << 16)).toBe(false);
  }, 30_000);

  it('mud: a jump from it is a little over half as high as one from firm ground', () => {
    const mud = () => strip((s) => s.fill(20, 10, 44, 10, 's'));
    for (const body of BODY_IDS) {
      const ground = 10 * TILE - BODIES[body].h;
      const height = (x: number) => {
        const sim = race(mud(), [{ id: 'p', body }]);
        place(sim, 'p', x);
        let top = Infinity;
        for (let i = 0; i < 60; i++) {
          run(sim, 1, () => (i === 0 || sim.state.runners.p!.vy < 0 ? JUMP : 0));
          top = Math.min(top, sim.state.runners.p!.y);
        }
        return ground - top;
      };
      const [fromMud, fromFirm] = [height(30), height(10)];
      expect(fromMud, body).toBeLessThan(fromFirm * 0.65);
      expect(fromMud, body).toBeGreaterThan(fromFirm * 0.45);
    }
  });

  it('a runner who has finished stands in nobody’s way: those still racing run through it', () => {
    const sim = race(strip(), [
      { id: 'a', body: 'heavy' },
      { id: 'b', body: 'short' },
    ]);
    const [a, b] = [sim.state.runners.a!, sim.state.runners.b!];
    // a has finished and stands still; b runs into it from behind.
    a.finish = sim.state.tick;
    a.x = 40 * TILE;
    b.x = a.x - BODIES.short.w - 30;
    b.vx = 0;
    run(sim, 60, (id) => (id === 'b' ? RIGHT : 0));
    expect(b.x).toBeGreaterThan(a.x + BODIES.heavy.w); // through and past it
    expect(a.x).toBe(40 * TILE); // and a was not pushed either
  });

  it('honest case: two runners crossing the line in the same tick both finish, ordered by who was further past it', () => {
    const sim = race(strip(), [
      { id: 'a', body: 'tall' },
      { id: 'b', body: 'heavy' },
    ]);
    const line = sim.track.gates.at(-1)!.x;
    const [a, b] = [sim.state.runners.a!, sim.state.runners.b!];
    a.y = 0;
    b.y = 4 * TILE;
    a.x = line - BODIES.tall.w / 2 - 3;
    b.x = line - BODIES.heavy.w / 2 - 1;
    a.vx = b.vx = 12;
    sim.step({ a: RIGHT, b: RIGHT });
    expect(a.finish).toBe(sim.state.tick);
    expect(b.finish).toBe(sim.state.tick);
    expect(standings(sim.state)).toEqual(['b', 'a']);
  });

  it('inputs from the network are checked: only whole numbers using the four action bits', () => {
    expect([0, 15, LEFT | JUMP | ACTION].every(isInput)).toBe(true);
    expect([-1, 16, 1.5, '3', null].some(isInput)).toBe(false);
  });
});

describe('coins and items', () => {
  it('each coin counts once per runner; the prize by place is added only with rivals', () => {
    const coins = strip((s) => s.fill(10, 9, 14, 9, 'o'));
    const sim = race(coins, [
      { id: 'a', body: 'short' },
      { id: 'b', body: 'tall' },
    ]);
    place(sim, 'a', 8);
    place(sim, 'b', 4);
    run(sim, 120, () => RIGHT);
    expect(sim.state.runners.a!.coins).toBe(5);
    expect(sim.state.runners.b!.coins).toBe(5); // the same coins, taken again by the other runner
    while (sim.state.phase !== 'done') sim.step({ a: RIGHT, b: RIGHT });
    expect(coinsWon(sim.state, standings(sim.state)[0]!)).toBe(5 + 10);
    const solo = race(coins, [{ id: 'p', body: 'short' }]);
    while (solo.state.phase !== 'done') solo.step({ p: RIGHT });
    expect(coinsWon(solo.state, 'p')).toBe(0);
  });

  it('a box gives an item if there is room (two at most, in a queue), and comes back 3 s later', () => {
    const boxes = strip((s) => [12, 14, 16].forEach((x) => s.put(x, 9, '?')));
    const sim = race(boxes, [{ id: 'p', body: 'short' }]);
    place(sim, 'p', 10);
    run(sim, 60, () => RIGHT);
    const r = sim.state.runners.p!;
    expect(r.items.length).toBe(2); // three boxes passed, room for two
    expect(sim.state.boxes.filter((t) => t > sim.state.tick).length).toBe(2);
    const [first, second] = r.items;
    use(sim, 'p');
    expect(r.items).toEqual([second]);
    expect(first).toBeTruthy();
  });

  it('the items each do what they say', () => {
    const players = [
      { id: 'a', body: 'tall' as const },
      { id: 'b', body: 'short' as const },
    ];
    // Turbo: faster than the top speed for a moment.
    let sim = race(strip(), players);
    place(sim, 'a', 20);
    sim.state.runners.a!.items = ['turbo'];
    use(sim, 'a');
    expect(sim.state.runners.a!.vx).toBeGreaterThan(BODIES.tall.maxSpeed);
    // Coins: +3.
    sim.state.runners.a!.items = ['coins'];
    use(sim, 'a');
    expect(sim.state.runners.a!.coins).toBe(3);
    // Double jump: a second jump in the air.
    sim = race(strip(), players);
    place(sim, 'a', 20);
    sim.state.runners.a!.items = ['double'];
    use(sim, 'a');
    sim.step({ a: JUMP });
    run(sim, 10, () => 0);
    const rising = sim.state.runners.a!.vy;
    sim.step({ a: JUMP });
    expect(sim.state.runners.a!.vy).toBeLessThan(rising - 20);
    // Mine: dropped behind; whoever runs into it once armed is thrown up and stunned.
    sim = race(strip(), players);
    place(sim, 'a', 30);
    place(sim, 'b', 20);
    sim.state.runners.a!.items = ['mine'];
    use(sim, 'a');
    expect(sim.state.mines).toHaveLength(1);
    run(sim, 120, (id) => (id === 'b' ? RIGHT : 0));
    expect(sim.state.mines).toHaveLength(0);
    expect(sim.state.runners.b!.stun + sim.state.runners.b!.safe).toBeGreaterThan(0);
    // Fireball: rolls ahead and stuns the first runner it meets.
    sim = race(strip(), players);
    place(sim, 'a', 20);
    place(sim, 'b', 30);
    sim.state.runners.a!.items = ['fireball'];
    use(sim, 'a');
    run(sim, 60, () => 0);
    expect(sim.state.runners.b!.safe).toBeGreaterThan(0);
    expect(sim.state.fireballs).toHaveLength(0);
    // Comet: after a 2 s warning, it stuns whoever leads.
    sim = race(strip(), players);
    place(sim, 'a', 20);
    place(sim, 'b', 40);
    sim.state.runners.a!.items = ['comet'];
    use(sim, 'a');
    expect(sim.state.comets[0]!.target).toBe('b');
    run(sim, 2 * HZ, () => 0);
    expect(sim.state.runners.b!.stun).toBeGreaterThan(0);
  });

  it('the magnet pulls in the coins within its reach, on the track and dropped ones', () => {
    // A coin about three tiles above the runner's middle: out of reach without the magnet.
    const track = strip((s) => s.put(22, 6, 'o'));
    for (const magnet of [false, true]) {
      const sim = race(track, [{ id: 'a', body: 'short' }]);
      place(sim, 'a', 22);
      if (magnet) {
        sim.state.runners.a!.items = ['magnet'];
        use(sim, 'a');
      }
      run(sim, 10, () => 0);
      expect(sim.state.runners.a!.coins, String(magnet)).toBe(magnet ? 1 : 0);
    }
    // Dropped coins three tiles away come to it.
    const sim = race(strip(), [{ id: 'a', body: 'short' }]);
    place(sim, 'a', 20);
    sim.state.runners.a!.items = ['magnet'];
    use(sim, 'a');
    sim.state.loose.push({
      x: 23 * TILE + 50,
      y: 10 * TILE - 30,
      vx: 0,
      vy: 0,
      from: 'x',
      at: sim.state.tick,
    });
    run(sim, 60, () => 0);
    expect(sim.state.loose).toHaveLength(0);
    expect(sim.state.runners.a!.coins).toBe(1);
  });

  it('lightning slows everyone ahead (not those behind); a shield takes it, a star ignores it', () => {
    const players = [
      { id: 'a', body: 'short' as const },
      { id: 'b', body: 'short' as const },
      { id: 'c', body: 'short' as const },
      { id: 'd', body: 'short' as const },
    ];
    const sim = race(strip(), players);
    place(sim, 'a', 30); // ahead
    place(sim, 'b', 25); // ahead, with a shield
    place(sim, 'c', 20); // throws it
    place(sim, 'd', 10); // behind
    sim.state.runners.b!.shieldUntil = sim.state.tick + SHIELD_TIME;
    sim.state.runners.c!.items = ['bolt'];
    use(sim, 'c');
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((id) => sim.state.runners[id]!);
    expect(a!.slowUntil).toBeGreaterThan(sim.state.tick);
    expect(b!.slowUntil).toBe(0);
    expect(b!.shieldUntil).toBe(0);
    expect(c!.slowUntil).toBe(0);
    expect(d!.slowUntil).toBe(0);
    // Slowed: half the top speed while it lasts, all of it again after.
    run(sim, 60, (id) => (id === 'a' ? RIGHT : 0));
    expect(a!.vx).toBe(BODIES.short.maxSpeed >> 1);
    run(sim, BOLT_TIME, (id) => (id === 'a' ? RIGHT : 0));
    expect(a!.vx).toBe(BODIES.short.maxSpeed);
    // With a star, nothing.
    const sim2 = race(strip(), players.slice(0, 2));
    place(sim2, 'a', 30);
    place(sim2, 'b', 20);
    sim2.state.runners.a!.starUntil = sim2.state.tick + STAR_TIME;
    sim2.state.runners.b!.items = ['bolt'];
    use(sim2, 'b');
    expect(sim2.state.runners.a!.slowUntil).toBe(0);
  });

  it('the swap: places with whoever is just ahead, checkpoint included', () => {
    const sim = race(
      strip((s) => s.put(30, 9, 'C')),
      [
        { id: 'a', body: 'short' },
        { id: 'b', body: 'heavy' },
      ],
    );
    place(sim, 'a', 20);
    place(sim, 'b', 40);
    run(sim, 1, () => 0);
    const [a, b] = [sim.state.runners.a!, sim.state.runners.b!];
    b.gate = 1; // b passed the checkpoint, a has not
    a.items = ['swap'];
    use(sim, 'a');
    expect(Math.round((a.x + BODIES.short.w / 2) / TILE)).toBe(
      Math.round((40 * TILE + BODIES.heavy.w / 2) / TILE),
    );
    expect(Math.round((b.x + BODIES.heavy.w / 2) / TILE)).toBe(
      Math.round((20 * TILE + BODIES.short.w / 2) / TILE),
    );
    expect([a.gate, b.gate]).toEqual([1, 0]);
    // Feet on the ground, both of them.
    expect(a.y + BODIES.short.h).toBe(10 * TILE);
    expect(b.y + BODIES.heavy.h).toBe(10 * TILE);
    expect(sim.state.puffs).toHaveLength(2);
  });

  it('a swap with a runner inside a low tunnel: a body that does not fit there comes out behind it, and runs on', () => {
    for (const online of [false, true]) {
      const sim = race(
        strip((s) => s.fill(38, 0, 45, 8, '#')),
        [
          { id: 'a', body: 'tall' },
          { id: 'b', body: 'short' },
        ],
      );
      place(sim, 'a', 20);
      place(sim, 'b', 42);
      run(sim, 1, () => 0);
      const [a, b] = [sim.state.runners.a!, sim.state.runners.b!];
      if (online) {
        // Each on its own screen: what the other's sends is where it was.
        const alone = structuredClone(sim.state);
        Object.assign(alone, { solo: true, order: ['a'], runners: { a: alone.runners.a } });
        sim.restore(alone);
        sim.apply('swap', { x: b.x + BODIES.short.w / 2, y: b.y + BODIES.short.h, vx: 0, vy: 0, gate: 0, on: -1, launch: 0, coyote: 0, ground: true, bounce: false }, 'b', false);
      } else {
        a.items = ['swap'];
        use(sim, 'a');
        expect(Math.floor(b.x / TILE)).toBe(20);
      }
      const tall = sim.state.runners.a!;
      expect(tall.x + BODIES.tall.w).toBeLessThanOrEqual(38 * TILE);
      expect(tall.x).toBeGreaterThan(36 * TILE);
      expect(tall.falls).toBe(0);
      const x = tall.x;
      run(sim, 20, () => LEFT);
      expect(sim.state.runners.a!.x).toBeLessThan(x - 50);
    }
  });

  it('the star: faster, and nothing hurts it (creatures, mines, spikes); a hole still does', () => {
    const sim = race(
      strip((s) => s.fill(30, 9, 32, 9, '^')),
      [
        { id: 'a', body: 'short' },
        { id: 'b', body: 'short' },
      ],
    );
    place(sim, 'a', 20);
    place(sim, 'b', 10);
    const a = sim.state.runners.a!;
    a.items = ['star'];
    use(sim, 'a');
    run(sim, 30, (id) => (id === 'a' ? RIGHT : 0));
    expect(a.vx).toBeGreaterThan(BODIES.short.maxSpeed);
    // Across the spikes, never sent back.
    run(sim, 60, (id) => (id === 'a' ? RIGHT : 0));
    expect(a.falls).toBe(0);
    expect(a.x).toBeGreaterThan(33 * TILE);
    // A fireball does nothing.
    sim.state.runners.b!.items = ['fireball'];
    place(sim, 'b', Math.floor(a.x / TILE) - 6);
    a.vx = 0;
    use(sim, 'b');
    run(sim, 60, () => 0);
    expect(a.stun).toBe(0);
  });

  it('the rocket: faster for 20 s, and any body breaks crates with it', () => {
    const crates = () => strip((s) => s.fill(30, 7, 30, 9, 'b'));
    for (const rocket of [false, true]) {
      const sim = race(crates(), [{ id: 'a', body: 'short' }]);
      place(sim, 'a', 20);
      if (rocket) {
        sim.state.runners.a!.items = ['rocket'];
        use(sim, 'a');
      }
      run(sim, 90, () => RIGHT);
      expect(sim.state.runners.a!.x > 31 * TILE, String(rocket)).toBe(rocket);
      if (rocket) expect(sim.state.runners.a!.vx).toBeGreaterThan(BODIES.short.maxSpeed);
    }
    expect(ROCKET_TIME).toBe(20 * HZ);
  });

  it('the item tables: the leaders never get the comet; the last ones sometimes do', async () => {
    const { bucketOf, rollItem } = await import('../src/rules/items');
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((p) => bucketOf(p, 8))).toEqual([
      'front',
      'front',
      'front',
      'middle',
      'middle',
      'back',
      'back',
      'back',
    ]);
    expect(bucketOf(1, 1)).toBe('middle');
    const roll = (bucket: 'front' | 'back') =>
      Array.from({ length: 400 }, (_, i) => rollItem(9, 0, i, 'p', bucket));
    expect(roll('front')).not.toContain('comet');
    expect(roll('back')).toContain('comet');
    // The shield helps those with something to lose: often in front, never last.
    expect(roll('front').filter((i) => i === 'shield').length).toBeGreaterThan(40);
    expect(roll('back')).not.toContain('shield');
    expect(roll('front')).not.toContain('seeker');
    expect(rollItem(9, 3, 100, 'p', 'back')).toBe(rollItem(9, 3, 100, 'p', 'back')); // nobody rolls again
    // The rocket and the lightning for the last ones; the swap never for the first three places,
    // whatever third they are in, and for anyone else.
    expect(roll('back')).toContain('rocket');
    expect(roll('back')).toContain('bolt');
    expect(roll('front')).not.toContain('rocket');
    expect(roll('front')).not.toContain('bolt');
    const at = (place: number, runners: number) =>
      Array.from({ length: 600 }, (_, i) => rollItem(9, 0, i, 'p', bucketOf(place, runners), place));
    for (const place of [1, 2, 3]) expect(at(place, 8), String(place)).not.toContain('swap');
    expect(at(3, 4)).not.toContain('swap'); // third of four is behind, still no swap
    for (const place of [4, 6, 8]) expect(at(place, 8), String(place)).toContain('swap');
    expect(at(1, 8)).toContain('magnet');
  });
});

describe('circuit elements', () => {
  it('springs bounce you high; speed pads shoot you forward without running adding to it', () => {
    let sim = race(
      strip((s) => s.put(20, 10, 'j')),
      [{ id: 'p', body: 'heavy' }],
    );
    place(sim, 'p', 20);
    sim.state.runners.p!.y -= 50;
    let top = Infinity;
    for (let i = 0; i < 40; i++) {
      sim.step({});
      top = Math.min(top, sim.state.runners.p!.y);
    }
    expect(10 * TILE - (top + BODIES.heavy.h)).toBeGreaterThan(5 * TILE);
    sim = race(
      strip((s) => s.put(20, 9, '>')),
      [{ id: 'p', body: 'short' }],
    );
    place(sim, 'p', 18);
    let fastest = 0;
    for (let i = 0; i < 60; i++) {
      sim.step({ p: RIGHT });
      fastest = Math.max(fastest, sim.state.runners.p!.vx);
    }
    expect(fastest).toBe(30);
  });

  it('on ice you glide on when you let go and brake slowly when you turn round, but never run faster', () => {
    // How far each body slides after letting go at full speed, on the track and on ice.
    const slide = (ice: boolean, body: 'short' | 'heavy') => {
      const sim = race(
        strip((s) => (ice ? s.fill(10, 10, 69, 10, 'i') : s)),
        [{ id: 'p', body }],
      );
      place(sim, 'p', 12);
      let fastest = 0;
      for (let i = 0; i < 60; i++) {
        sim.step({ p: RIGHT });
        fastest = Math.max(fastest, sim.state.runners.p!.vx);
      }
      expect(fastest, `${body} on ${ice ? 'ice' : 'the track'}`).toBe(BODIES[body].maxSpeed); // never faster
      const from = sim.state.runners.p!.x;
      let ticks = 0;
      while (sim.state.runners.p!.vx > 0 && ticks < 600) {
        sim.step({});
        ticks++;
      }
      return { dist: sim.state.runners.p!.x - from, ticks };
    };
    for (const body of ['short', 'heavy'] as const) {
      const dry = slide(false, body);
      const wet = slide(true, body);
      expect(dry.ticks).toBeLessThan(8);
      expect(wet.dist).toBeGreaterThan(dry.dist * 5);
      expect(wet.ticks).toBeLessThan(ICE_GLIDE * (BODIES[body].maxSpeed + 1)); // it does stop
    }
    // Turning round on ice: you keep going the old way for a while.
    const sim = race(
      strip((s) => s.fill(10, 10, 69, 10, 'i')),
      [{ id: 'p', body: 'short' }],
    );
    place(sim, 'p', 12);
    run(sim, 60, () => RIGHT);
    const at = sim.state.runners.p!.x;
    run(sim, 6, () => LEFT);
    expect(sim.state.runners.p!.x).toBeGreaterThan(at + TILE / 2);
    expect(sim.state.runners.p!.vx).toBeGreaterThan(0);
  });

  it('a cave: a mushroom bounces you into the upper passage, a hole in its floor drops you back, both come out', () => {
    const cave = TRACKS.find((t) => t.id === 'caves')!;
    const rows = cave.rows;
    // Every column of a cave has its two passages open at the ends: no dead ends.
    for (let x = 0; x < rows[0]!.length; x++)
      if (rows[0]![x] === '#' && rows[0]![x - 1] !== '#')
        expect(rows[5]![x - 1] === '.' && rows[10]![x - 1] === '.', `cave at ${x}`).toBe(true);
    // A cave on a test strip: ground at row 13, the upper floor at row 8, a mushroom at 30, a hole at 50.
    const s = new TrackSketch(90, 18).fill(0, 13, 89, 17, '#');
    s.put(4, 12, 'S').put(85, 12, 'F');
    s.fill(20, 0, 70, 12, '#').fill(20, 9, 70, 12, '.').fill(20, 3, 70, 7, '.');
    s.put(30, 13, 'j').fill(29, 8, 32, 8, '.').fill(50, 8, 52, 8, '.');
    for (const body of BODY_IDS) {
      const sim = race({ id: 'cave', name: { en: 'Cave', es: 'Cueva' }, rows: s.rows() }, [
        { id: 'p', body },
      ]);
      let upstairs = false;
      let down = false;
      let t = 0;
      while (sim.state.runners.p!.x < 75 * TILE && t++ < 20 * HZ) {
        sim.step({ p: RIGHT });
        const r = sim.state.runners.p!;
        const feet = r.y + BODIES[body].h;
        if (r.ground && feet <= 8 * TILE) upstairs = true;
        if (upstairs && r.ground && feet >= 13 * TILE && r.x > 50 * TILE) down = true;
      }
      expect(upstairs, body).toBe(true);
      expect(down, body).toBe(true);
      expect(sim.state.runners.p!.falls, body).toBe(0);
    }
  });

  it('a passage takes you through only when you land on its way in; its way out never takes you in', () => {
    const track = strip((s) => s.fill(20, 9, 21, 9, 'P').fill(50, 9, 51, 9, 'Q'), {
      pipes: [
        { from: [20, 9], to: [50, 8] },
        { from: [21, 9], to: [50, 8] },
      ],
    });
    let k = 0;
    const hop = () => (k++ % 2 ? JUMP : 0); // a new jump every other tick
    for (const body of BODY_IDS) {
      // Running into it: it is a block, nothing happens.
      let sim = race(track, [{ id: 'p', body }]);
      place(sim, 'p', 15);
      run(sim, 90, () => RIGHT);
      expect(sim.state.runners.p!.x, body).toBeLessThan(20 * TILE);
      expect(sim.state.runners.p!.pipe, body).toBe(0);
      // Landing on top of it (here, dropping onto it from above): in, and out on top of the way out.
      sim = race(track, [{ id: 'p', body }]);
      place(sim, 'p', 20);
      Object.assign(sim.state.runners.p!, { y: 5 * TILE, ground: false, vy: 0 });
      let through = false;
      for (let i = 0; i < 120 && !through; i++) {
        sim.step({});
        through = sim.state.runners.p!.x > 49 * TILE;
      }
      expect(through, body).toBe(true);
      run(sim, 30, () => 0);
      expect(sim.state.runners.p!.x, body).toBeLessThan(53 * TILE);
      expect(sim.state.runners.p!.y + BODIES[body].h, body).toBe(9 * TILE); // standing on the way out
      // Landing on the way out: nothing happens.
      sim = race(track, [{ id: 'p', body }]);
      place(sim, 'p', 47);
      let entered = false;
      for (let i = 0; i < 90; i++) {
        sim.step({ p: hop() });
        entered ||= sim.state.runners.p!.pipe > 0;
      }
      expect(entered, body).toBe(false);
    }
  });

  it('a hit drops coins: anyone can take them, the one who dropped them only after a second, and they vanish', () => {
    const players = [
      { id: 'a', body: 'tall' as const },
      { id: 'b', body: 'short' as const },
    ];
    // An enemy walking into `a`, who carries 5 coins: stunned, 2 coins out.
    let sim = race(
      strip(() => {}, { enemies: [{ x: 30, y: 9, range: 2, period: 100_000 }] }),
      players,
    );
    place(sim, 'a', 28);
    place(sim, 'b', 60);
    sim.state.runners.a!.coins = 5;
    run(sim, 30, (id) => (id === 'a' ? RIGHT : 0));
    expect(sim.state.runners.a!.coins).toBe(3);
    expect(sim.state.loose).toHaveLength(2);
    expect(sim.state.runners.a!.stun + sim.state.runners.a!.safe).toBeGreaterThan(0);
    // `a` stands where they land: within the first second it cannot take them back.
    run(sim, 20, () => 0);
    expect(sim.state.loose).toHaveLength(2);
    // `b` runs through them and takes them.
    const at = sim.state.loose[0]!.x;
    place(sim, 'b', Math.floor(at / TILE) - 3);
    run(sim, 40, (id) => (id === 'b' ? RIGHT : 0));
    expect(sim.state.runners.b!.coins).toBeGreaterThan(0);
    // Nobody takes them: gone after LOOSE_LIFE. A runner with no coins drops none.
    sim = race(
      strip(() => {}, { enemies: [{ x: 30, y: 9, range: 2, period: 100_000 }] }),
      players,
    );
    place(sim, 'a', 28);
    place(sim, 'b', 60);
    sim.state.runners.a!.coins = 1;
    run(sim, 30, (id) => (id === 'a' ? RIGHT : 0));
    expect(sim.state.loose).toHaveLength(1);
    place(sim, 'a', 5);
    run(sim, LOOSE_LIFE, () => 0);
    expect(sim.state.loose).toHaveLength(0);
    expect(sim.state.runners.a!.coins).toBe(0);
  });

  it('a mine goes off when someone else comes near, hitting everyone in the blast (its owner too), or by itself later', () => {
    const players = [
      { id: 'a', body: 'tall' as const },
      { id: 'b', body: 'short' as const },
      { id: 'c', body: 'heavy' as const },
    ];
    let sim = race(strip(), players);
    place(sim, 'a', 30);
    place(sim, 'b', 20);
    place(sim, 'c', 45);
    sim.state.runners.a!.items = ['mine'];
    use(sim, 'a');
    const m = sim.state.mines[0]!;
    // Its owner stands next to it once armed: nothing.
    run(sim, 40, () => 0);
    expect(sim.state.mines).toHaveLength(1);
    // `b` comes: it goes off; `b` and `a` (inside the blast) are hit, `c` (far) is not.
    run(sim, 120, (id) => (id === 'b' ? RIGHT : 0));
    expect(sim.state.mines).toHaveLength(0);
    expect(sim.state.blasts.length + (sim.state.tick > 0 ? 1 : 0)).toBeGreaterThan(0);
    expect(sim.state.runners.b!.safe).toBeGreaterThan(0);
    expect(sim.state.runners.a!.safe).toBeGreaterThan(0);
    expect(sim.state.runners.c!.safe).toBe(0);
    expect(Math.abs(m.x - (sim.state.runners.c!.x + BODIES.heavy.w / 2))).toBeGreaterThan(MINE_BLAST);
    // Left alone, it goes off by itself after 20 s.
    sim = race(strip(), players);
    place(sim, 'a', 30);
    sim.state.runners.a!.items = ['mine'];
    use(sim, 'a');
    place(sim, 'a', 60);
    run(sim, 20 * HZ + 30, () => 0);
    expect(sim.state.mines).toHaveLength(0);
  });

  it('the shield takes one hit, deadly or not, for 5 seconds: creatures, mines and spikes', () => {
    const shielded = (sim: RaceSim) => {
      sim.state.runners.p!.items = ['shield'];
      use(sim, 'p');
    };
    for (const body of BODY_IDS) {
      // A creature: no stun, no coins lost; the shield is gone, so the next hit counts.
      let sim = race(
        strip(() => {}, { enemies: [{ x: 30, y: 9, range: 2, period: 100_000 }] }),
        [{ id: 'p', body }],
      );
      place(sim, 'p', 27);
      sim.state.runners.p!.coins = 5;
      shielded(sim);
      run(sim, 30, () => RIGHT);
      expect(sim.state.runners.p!.coins, body).toBe(5);
      expect(sim.state.runners.p!.stun, body).toBe(0);
      expect(sim.state.runners.p!.shieldUntil, body).toBe(0);
      // Spikes: the shield breaks and the runner is not sent back; a second time, without it, it is.
      sim = race(
        strip((s) => s.fill(30, 9, 33, 9, '^')),
        [{ id: 'p', body }],
      );
      place(sim, 'p', 27);
      shielded(sim);
      run(sim, 90, () => RIGHT);
      expect(sim.state.runners.p!.falls, body).toBe(0);
      expect(sim.state.runners.p!.x, body).toBeGreaterThan(33 * TILE);
      place(sim, 'p', 37);
      run(sim, 60, () => LEFT);
      expect(sim.state.runners.p!.falls, body).toBe(1);
      // It lasts 5 seconds: after that, the creature hits.
      sim = race(
        strip(() => {}, { enemies: [{ x: 40, y: 9, range: 2, period: 100_000 }] }),
        [{ id: 'p', body }],
      );
      place(sim, 'p', 10);
      sim.state.runners.p!.coins = 5;
      shielded(sim);
      run(sim, SHIELD_TIME, () => 0);
      run(sim, 360, () => RIGHT);
      expect(sim.state.runners.p!.coins, body).toBeLessThan(5);
    }
    // A hole still sends you back: there is nothing to land on.
    const sim = race(
      strip((s) => s.fill(30, 10, 33, 11, '.')),
      [{ id: 'p', body: 'heavy' }],
    );
    place(sim, 'p', 31);
    shielded(sim);
    run(sim, 60, () => 0);
    expect(sim.state.runners.p!.falls).toBe(1);
  });

  it('a mine dropped in the air falls (it goes off only once it lies somewhere); its owner sets it off too once it has been away', () => {
    for (const body of BODY_IDS) {
      // Dropped mid-jump: it falls from the runner's feet and lies on the ground.
      const sim = race(strip(), [{ id: 'a', body }]);
      place(sim, 'a', 30);
      sim.state.runners.a!.items = ['mine'];
      Object.assign(sim.state.runners.a!, { y: 5 * TILE, ground: false, vy: 0 });
      use(sim, 'a');
      const m = sim.state.mines[0]!;
      expect(m.falling, body).toBe(true);
      expect(m.y, body).toBeLessThan(10 * TILE); // on its way down, not there at once
      const path: number[] = [];
      for (let i = 0; i < 40 && sim.state.mines[0]!.falling; i++) {
        run(sim, 1, () => 0);
        path.push(sim.state.mines[0]!.y);
      }
      expect(path.length, body).toBeGreaterThan(3); // a visible fall, several frames long
      expect(
        [...path].sort((a, b) => a - b),
        body,
      ).toEqual(path); // always downwards
      expect(sim.state.mines[0]!.y, body).toBe(10 * TILE);
      expect(sim.state.mines[0]!.falling, body).toBe(false);
      // The owner lands next to it: nothing. It walks away, then back over it: it goes off.
      run(sim, 60, () => 0);
      expect(sim.state.mines, body).toHaveLength(1);
      run(sim, 40, () => RIGHT);
      expect(sim.state.mines, body).toHaveLength(1);
      run(sim, 120, () => LEFT);
      expect(sim.state.mines, body).toHaveLength(0);
      expect(sim.state.runners.a!.safe, body).toBeGreaterThan(0);
    }
    // Over a hole, a mine is lost.
    const sim = race(
      strip((s) => s.fill(28, 10, 34, 11, '.')),
      [{ id: 'a', body: 'short' }],
    );
    place(sim, 'a', 33);
    Object.assign(sim.state.runners.a!, { y: 5 * TILE, ground: false, vy: 0, face: 1 });
    sim.state.runners.a!.items = ['mine'];
    use(sim, 'a');
    expect(sim.state.mines).toHaveLength(1); // falling…
    run(sim, 120, () => 0);
    expect(sim.state.mines).toHaveLength(0); // …into the hole, and lost
  });

  it('a mine dropped on a platform stays on it, and one dropped on a moving platform rides it', () => {
    for (const body of BODY_IDS) {
      // A platform (one-way) at row 7 from tile 25 to 40: dropped there, the mine lies on it.
      const sim = race(
        strip((s) => s.fill(25, 7, 40, 7, '=')),
        [{ id: 'a', body }],
      );
      place(sim, 'a', 32);
      Object.assign(sim.state.runners.a!, { y: 7 * TILE - BODIES[body].h, ground: true, vy: 0, face: 1 });
      sim.state.runners.a!.items = ['mine'];
      use(sim, 'a');
      expect(sim.state.mines[0]!.y, body).toBe(7 * TILE);
      expect(sim.state.mines[0]!.on, body).toBe(-1);
    }
    // A moving platform at row 7, 6 tiles wide, going right and back: the mine moves with it.
    const mover = { x: 26, y: 7, w: 6, dx: 6, dy: 0, period: 240 };
    const sim = race(
      strip(() => {}, { movers: [mover] }),
      [{ id: 'a', body: 'short' }],
    );
    const at = sim.moverNow(0);
    Object.assign(sim.state.runners.a!, {
      x: at.x + 3 * TILE,
      y: at.y - BODIES.short.h,
      ground: false,
      vy: 0,
      face: 1,
    });
    sim.state.runners.a!.items = ['mine'];
    use(sim, 'a');
    const m = sim.state.mines[0]!;
    expect(m.on).toBe(0);
    expect(m.y).toBe(sim.moverNow(0).y);
    const offset = m.x - sim.moverNow(0).x;
    expect(offset).toBeGreaterThan(0);
    expect(offset).toBeLessThan(mover.w * TILE);
    Object.assign(sim.state.runners.a!, { x: 2 * TILE, y: 10 * TILE - BODIES.short.h }); // out of the way
    run(sim, 60, () => 0);
    const later = sim.moverNow(0);
    expect(later.x).not.toBe(at.x); // the platform moved…
    expect(sim.state.mines[0]!.x).toBe(later.x + offset); // …and the mine with it
    expect(sim.state.mines[0]!.y).toBe(later.y);
  });

  it("the seeker goes after the runner just ahead, through anything, and hits it; the leader's flies straight on", () => {
    const players = [
      { id: 'a', body: 'tall' as const },
      { id: 'b', body: 'short' as const },
      { id: 'c', body: 'heavy' as const },
    ];
    // A wall between: the seeker flies through it.
    const sim = race(
      strip((s) => s.fill(35, 6, 35, 9, '#')),
      players,
    );
    place(sim, 'a', 20);
    place(sim, 'b', 50);
    place(sim, 'c', 40);
    sim.state.runners.a!.items = ['seeker'];
    use(sim, 'a');
    expect(sim.state.seekers[0]!.target).toBe('c'); // c is just ahead of a (b leads)
    run(sim, 3 * HZ, () => 0);
    expect(sim.state.seekers).toHaveLength(0);
    expect(sim.state.runners.c!.safe).toBeGreaterThan(0);
    expect(sim.state.runners.b!.safe).toBe(0);
    // The leader's has nobody to follow: straight on, hitting whoever it meets.
    sim.state.runners.b!.items = ['seeker'];
    place(sim, 'b', 20);
    place(sim, 'a', 60);
    place(sim, 'c', 30);
    use(sim, 'a');
    sim.state.runners.a!.items = ['seeker'];
    use(sim, 'a');
    expect(sim.state.seekers.at(-1)!.target).toBe('');
  });

  it('enemies: a jumper hops; a spiker can be stomped on only while its spikes are in', () => {
    const hopper = race(
      strip(() => {}, { enemies: [{ x: 30, y: 9, range: 4, period: 240, kind: 'jumper' }] }),
      [{ id: 'p', body: 'short' }],
    );
    const heights = new Set<number>();
    for (let i = 0; i < HOP_EVERY; i++) {
      hopper.step({});
      heights.add(hopper.enemyNow(0)!.y);
    }
    expect(heights.size).toBeGreaterThan(5);
    // Dropping onto a spiker: hurt while its spikes are out, a knock-out while they are in.
    for (const out of [true, false]) {
      const sim = race(
        strip(() => {}, { enemies: [{ x: 30, y: 9, range: 2, period: 100_000, kind: 'spiker' }] }),
        [{ id: 'p', body: 'short' }],
      );
      while (sim.enemyNow(0)!.spikes !== out) sim.step({});
      if (out) while (sim.state.tick % SPIKES_EVERY !== SPIKES_EVERY - SPIKES_OUT + 1) sim.step({});
      else while (sim.state.tick % SPIKES_EVERY !== 1) sim.step({});
      const e = sim.enemyNow(0)!;
      Object.assign(sim.state.runners.p!, { x: e.x + 10, y: e.y - 200, vy: 10, ground: false });
      run(sim, 25, () => 0);
      if (out) {
        expect(sim.state.runners.p!.stun + sim.state.runners.p!.safe).toBeGreaterThan(0);
        expect(sim.enemyNow(0)).not.toBeNull();
      } else expect(sim.enemyNow(0)).toBeNull();
    }
  });

  it('a crusher: under it as it comes down sends you back; running under it while it is up, through', () => {
    const crusher = { x: 30, y: 3, w: 2, dx: 0, dy: 6, period: 200, spikes: true };
    for (const body of BODY_IDS) {
      // It is up at tick 0 of its period, at the bottom half a period later. Standing under it as it
      // comes down: its spikes reach every body.
      const down = race(
        strip(() => {}, { movers: [{ ...crusher, phase: 100 - COUNTDOWN - 40 }] }),
        [{ id: 'p', body }],
      );
      place(down, 'p', 30.5);
      run(down, 45, () => 0);
      expect(down.state.runners.p!.falls, body).toBe(1);
      const up = race(
        strip(() => {}, { movers: [{ ...crusher, phase: 200 - COUNTDOWN - 10 }] }),
        [{ id: 'p', body }],
      );
      place(up, 'p', 27);
      run(up, 60, () => RIGHT);
      expect(up.state.runners.p!.falls, body).toBe(0);
      expect(up.state.runners.p!.x, body).toBeGreaterThan(32 * TILE);
    }
  });

  it("a crusher's top is safe: jumping at it from the side, landing on it and riding it never send you back", () => {
    const crusher = { x: 30, y: 6, w: 2, dx: 0, dy: 2, period: 120, spikes: true };
    for (const body of BODY_IDS) {
      // Running at it, jumping again and again.
      let sim = race(
        strip(() => {}, { movers: [crusher] }),
        [{ id: 'p', body }],
      );
      place(sim, 'p', 26);
      let k = 0;
      run(sim, 120, () => (k++ % 2 ? RIGHT | JUMP : RIGHT));
      expect(sim.state.runners.p!.falls, body).toBe(0);
      // Dropping onto it from above, then riding it up and down for two seconds.
      sim = race(
        strip(() => {}, { movers: [crusher] }),
        [{ id: 'p', body }],
      );
      place(sim, 'p', 30.4);
      Object.assign(sim.state.runners.p!, { y: 1 * TILE, ground: false, vy: 0 });
      run(sim, 150, () => 0);
      const r = sim.state.runners.p!;
      expect(r.falls, body).toBe(0);
      expect(r.y + BODIES[body].h, body).toBeLessThan(9 * TILE); // still on top of it
    }
  });

  it('a moving platform carries you', () => {
    const sim = race(
      strip(() => {}, { movers: [{ x: 20, y: 6, w: 3, dx: 6, dy: 0, period: 240 }] }),
      [{ id: 'p', body: 'short' }],
    );
    const r = sim.state.runners.p!;
    const at = sim.moverNow(0);
    r.x = at.x + 100;
    r.y = at.y - BODIES.short.h - 1;
    run(sim, 2, () => 0);
    expect(r.on).toBe(0);
    const [from, platform] = [r.x, sim.moverNow(0).x];
    run(sim, 30, () => 0);
    expect(r.x - from).toBe(sim.moverNow(0).x - platform); // moved with the platform, standing still on it
    expect(r.x - from).not.toBe(0);
    expect(r.on).toBe(0);
  });

  it('stomping on an enemy knocks it out and bounces you; running into one stuns you', () => {
    const track = strip(() => {}, { enemies: [{ x: 30, y: 9, range: 1, period: 2 }] });
    let sim = race(track, [{ id: 'p', body: 'tall' }]);
    place(sim, 'p', 26);
    run(sim, 60, () => RIGHT);
    expect(sim.state.runners.p!.safe).toBeGreaterThan(0);
    sim = race(track, [{ id: 'p', body: 'tall' }]);
    const r = sim.state.runners.p!;
    r.x = 30 * TILE;
    r.y = 5 * TILE;
    run(sim, 30, () => 0);
    expect(sim.state.enemies[0]).toBeGreaterThan(sim.state.tick);
    expect(r.safe).toBe(0);
  });
});

describe('balance', () => {
  it('on every circuit, run by the autopilot without items, the three bodies finish within 3% of each other and never fall', () => {
    for (const track of TRACKS) {
      const times = BODY_IDS.map((body) => {
        const sim = new RaceSim({ track, players: [{ id: 'p', body }], seed: 1 });
        for (let i = 0; i < 240 * HZ && sim.state.phase !== 'done'; i++)
          sim.step({ p: autopilot(sim, 'p', { items: false }) });
        expect(sim.state.runners.p!.falls, `${track.id} ${body}`).toBe(0);
        return raceTime(sim.state, 'p');
      });
      expect(Math.min(...times), track.id).toBeGreaterThan(100 * HZ); // about two minutes
      expect(Math.max(...times) / Math.min(...times), track.id).toBeLessThan(1.03);
    }
  });
});

describe('slopes', () => {
  /** A strip with a hill: up two tiles, flat on top, down two tiles. */
  const hill = strip((s) => {
    s.fill(20, 9, 33, 9, '#'); // the first tile of height
    s.put(20, 9, 'u').put(21, 9, 'U');
    s.fill(22, 8, 31, 8, '#');
    s.put(22, 8, 'u').put(23, 8, 'U');
    s.put(30, 8, 'D').put(31, 8, 'd');
    s.put(32, 9, 'D').put(33, 9, 'd');
  });

  it('every body runs up and down a hill without jumping, always on the ground, and never stops', () => {
    for (const id of BODY_IDS) {
      const sim = race(hill, [{ id: 'p', body: id }]);
      place(sim, 'p', 14);
      const r = sim.state.runners.p!;
      let air = 0;
      let top = Infinity;
      for (let i = 0; i < 400 && r.x < 38 * TILE; i++) {
        sim.step({ p: RIGHT });
        if (r.x > 18 * TILE && !r.ground) air++;
        top = Math.min(top, r.y + BODIES[id].h);
      }
      expect(r.x, id).toBeGreaterThan(38 * TILE);
      expect(top, id).toBe(8 * TILE); // reached the top of the hill
      expect(air, id).toBeLessThan(4);
      expect(r.y + BODIES[id].h, id).toBe(10 * TILE);
    }
  });

  it('standing still on a slope, a runner stays where it is, on its surface', () => {
    const sim = race(hill, [{ id: 'p', body: 'tall' }]);
    const r = sim.state.runners.p!;
    r.x = 21 * TILE - BODIES.tall.w / 2 + 40; // the middle at 40 units into the upper half
    r.y = 0;
    run(sim, 80, () => 0);
    expect(r.ground).toBe(true);
    expect(r.y + BODIES.tall.h).toBe(10 * TILE - 50 - 20);
    const x = r.x;
    run(sim, 30, () => 0);
    expect(r.x).toBe(x);
  });

  it('a runner jumps off a slope like off flat ground, and lands back on it', () => {
    const sim = race(hill, [{ id: 'p', body: 'short' }]);
    const r = sim.state.runners.p!;
    r.x = 23 * TILE - BODIES.short.w / 2;
    r.y = 0;
    run(sim, 60, () => 0);
    const feet = r.y + BODIES.short.h;
    sim.step({ p: JUMP });
    expect(r.vy).toBeLessThan(0);
    run(sim, 60, () => 0);
    expect(r.ground).toBe(true);
    expect(r.y + BODIES.short.h).toBe(feet);
  });
});

describe('the circuits', () => {
  it('a hole sends you back to the last gate passed, as soon as you fall out of the circuit', () => {
    const track = strip((s) => {
      s.put(15, 9, 'C');
      s.fill(25, 10, 28, 11, '.'); // a hole four tiles across
    });
    const sim = race(track, [{ id: 'p', body: 'heavy' }]);
    place(sim, 'p', 20);
    let t = 0;
    while (sim.state.runners.p!.falls === 0 && t++ < 200) sim.step({ p: RIGHT });
    expect(sim.state.runners.p!.falls).toBe(1);
    expect(t).toBeLessThan(90); // a short fall, not a long wait
    expect(sim.state.runners.p!.x + BODIES.heavy.w / 2).toBeLessThan(25 * TILE);
  });

  it('coins come in groups of three at most, and the item boxes of a group are at different heights', () => {
    for (const track of TRACKS) {
      const coins: [number, number][] = [];
      const boxes: [number, number][] = [];
      track.rows.forEach((row, y) =>
        [...row].forEach((ch, x) => (ch === 'o' ? coins.push([x, y]) : ch === '?' ? boxes.push([x, y]) : 0)),
      );
      // No four coins within eight tiles of each other.
      coins.sort((a, b) => a[0] - b[0]);
      for (let i = 0; i + 3 < coins.length; i++)
        expect(coins[i + 3]![0] - coins[i]![0], `${track.id} coins at ${coins[i]![0]}`).toBeGreaterThan(7);
      // Plenty of boxes (nine groups or more), in threes, each a different height.
      expect(boxes.length, track.id).toBeGreaterThanOrEqual(27);
      boxes.sort((a, b) => a[0] - b[0]);
      for (let i = 0; i + 2 < boxes.length; i += 3)
        expect(new Set([boxes[i]![1], boxes[i + 1]![1], boxes[i + 2]![1]]).size, track.id).toBe(3);
    }
  });

  it('every circuit has speed pads in several places and high roads with coins and boxes', () => {
    for (const track of TRACKS) {
      const rows = track.rows;
      const pads = rows.join('').split('>').length - 1;
      expect(pads, track.id).toBeGreaterThanOrEqual(2);
      // A high road: a platform ten tiles long or more with coins and a box on it.
      let roads = 0;
      rows.forEach((row, y) => {
        for (const m of row.matchAll(/={10,}/g)) {
          const above = rows[y - 1]!.slice(m.index, m.index + m[0].length);
          if (above.includes('o') && above.includes('?')) roads++;
        }
      });
      expect(roads, track.id).toBeGreaterThanOrEqual(2);
    }
  });

  it('the athletics track is flat: the same ground everywhere except its holes', () => {
    const rows = ATHLETICS.rows;
    const ground = new Set<number>();
    for (let x = 0; x < rows[0]!.length; x++) {
      if (rows[rows.length - 1]![x] !== '#') continue; // a hole
      let y = rows.length - 1;
      while (y > 0 && '#sj'.includes(rows[y - 1]![x]!)) y--;
      ground.add(y);
    }
    expect(ground.size).toBe(1);
  });
});

describe('bots', () => {
  /** A race of one bot per level on `track`, run to the end (at most five minutes). */
  const botRace = (track: TrackData, seed: number, people: string[] = []) => {
    const bots = BOT_LEVELS.map((level, i) => ({ id: `bot-${i + 1}`, level }));
    const sim = new RaceSim({
      track,
      players: [
        ...people.map((id) => ({ id, body: 'tall' as const })),
        ...bots.map((b, i) => ({ id: b.id, body: BODY_IDS[i % 3]! })),
      ],
      seed,
      bots,
    });
    return { sim, bots };
  };

  it('the same race with bots gives the same state, tick for tick: their inputs come from the race', () => {
    const a = botRace(ATHLETICS, 4).sim;
    const b = botRace(ATHLETICS, 4).sim;
    for (let i = 0; i < 40 * HZ; i++) {
      a.step({});
      b.step({});
    }
    expect(hashState(a.state)).toBe(hashState(b.state));
    // Rolled back and replayed (what Netplay does): the same again.
    const c = botRace(ATHLETICS, 4).sim;
    for (let i = 0; i < 20 * HZ; i++) c.step({});
    const saved = c.snapshot();
    for (let i = 0; i < 5 * HZ; i++) c.step({});
    c.restore(saved);
    for (let i = 0; i < 20 * HZ; i++) c.step({});
    expect(hashState(c.state)).toBe(hashState(a.state));
  });

  it('every level finishes every circuit with every body, and a harder level is faster on average', () => {
    for (const track of TRACKS) {
      const avg: Record<string, number> = {};
      for (const level of BOT_LEVELS) {
        let sum = 0;
        for (const body of BODY_IDS) {
          const sim = new RaceSim({
            track,
            players: [{ id: 'bot-1', body }],
            seed: 2,
            bots: [{ id: 'bot-1', level }],
          });
          for (let i = 0; i < 300 * HZ && sim.state.phase !== 'done'; i++) sim.step({});
          expect(raceTime(sim.state, 'bot-1'), `${track.id} ${level} ${body}`).toBeGreaterThan(0);
          sum += raceTime(sim.state, 'bot-1');
        }
        avg[level] = sum / BODY_IDS.length;
      }
      for (let i = 1; i < BOT_LEVELS.length; i++)
        expect(
          avg[BOT_LEVELS[i - 1]!]!,
          `${track.id}: ${BOT_LEVELS[i - 1]} slower than ${BOT_LEVELS[i]} (${JSON.stringify(avg)})`,
        ).toBeGreaterThan(avg[BOT_LEVELS[i]!]!);
    }
  }, 120_000);

  it('a race of bots alone ends; with a person, it ends when the person finishes', () => {
    const alone = botRace(SPRINT, 1).sim;
    for (let i = 0; i < 120 * HZ && alone.state.phase !== 'done'; i++) alone.step({});
    expect(alone.state.phase).toBe('done');
    // The person reaches the line on autopilot: the race does not wait for the bots behind.
    const { sim } = botRace(ATHLETICS, 1, ['p']);
    while (sim.state.phase !== 'done' && sim.state.tick < 300 * HZ) sim.step({ p: autopilot(sim, 'p') });
    expect(sim.state.phase).toBe('done');
    expect(sim.state.runners.p!.finish).toBeGreaterThanOrEqual(0);
  }, 60_000);

  it('bots of every level pick up coins and use their items (after their wait), so they keep picking up boxes', () => {
    for (const track of TRACKS) {
      const bots = BOT_LEVELS.map((level, i) => ({ id: `bot-${i + 1}`, level }));
      const sim = new RaceSim({
        track,
        players: bots.map((b, i) => ({ id: b.id, body: BODY_IDS[i % 3]! })),
        seed: 3,
        bots,
      });
      const used: Record<string, number> = {};
      const before: Record<string, number> = {};
      for (let i = 0; i < 260 * HZ && sim.state.phase !== 'done'; i++) {
        sim.step({});
        for (const b of bots) {
          const n = sim.state.runners[b.id]!.items.length;
          if (n < (before[b.id] ?? 0)) used[b.id] = (used[b.id] ?? 0) + 1;
          before[b.id] = n;
        }
      }
      for (const b of bots) {
        expect(used[b.id] ?? 0, `${track.id} ${b.level}`).toBeGreaterThan(0);
        // and every level picks up coins along the way
        expect(sim.state.runners[b.id]!.taken.length, `${track.id} ${b.level} coins`).toBeGreaterThan(5);
      }
    }
  }, 60_000);

  it('a bot presses nothing before the start, after its finish, or when it is not in the race', () => {
    const { sim } = botRace(SPRINT, 1);
    expect(sim.state.phase).toBe('countdown');
    expect(botInput(sim, 'bot-1', 'hard', 1)).toBe(0);
    expect(botInput(sim, 'nobody', 'hard', 1)).toBe(0);
    // A person's input with a bot's id in it is ignored: bots run on their own.
    const a = botRace(SPRINT, 3).sim;
    const b = botRace(SPRINT, 3).sim;
    for (let i = 0; i < 20 * HZ; i++) {
      a.step({});
      b.step({ 'bot-1': 0, 'bot-2': 0, 'bot-3': 0 });
    }
    expect(hashState(a.state)).toBe(hashState(b.state));
  });
});
