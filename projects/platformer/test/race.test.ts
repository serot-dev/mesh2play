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
  coinsWon,
  isInput,
  raceTime,
  standings,
  type RaceSetup,
} from '../src/rules/race';
import { autopilot } from '../src/rules/autopilot';
import { TILE, TrackSketch, type TrackData } from '../src/rules/track';
import { TRACKS } from '../src/tracks';
import { ATHLETICS } from '../src/tracks/athletics';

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

  it('gates count only in order, and the race ends 15 s after the first finisher', () => {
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
    run(sim, AFTER_FIRST, () => 0);
    expect(sim.state.phase).toBe('done');
    expect(standings(sim.state)[0]).toBe('a');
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
    // Coins: +5.
    sim.state.runners.a!.items = ['coins'];
    use(sim, 'a');
    expect(sim.state.runners.a!.coins).toBe(5);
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
    expect(rollItem(9, 3, 100, 'p', 'back')).toBe(rollItem(9, 3, 100, 'p', 'back')); // nobody rolls again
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
      expect(wet.ticks).toBeLessThan(4 * BODIES[body].maxSpeed + 4); // it does stop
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

  it('a pipe takes you to its exit; a moving platform carries you', () => {
    let sim = race(
      strip((s) => s.put(20, 9, 'P'), { pipes: [{ from: [20, 9], to: [50, 9] }] }),
      [{ id: 'p', body: 'tall' }],
    );
    place(sim, 'p', 18);
    run(sim, 60, () => RIGHT);
    expect(sim.state.runners.p!.x).toBeGreaterThan(50 * TILE);
    sim = race(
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
      // Boxes come in threes, each a different height.
      boxes.sort((a, b) => a[0] - b[0]);
      for (let i = 0; i + 2 < boxes.length; i += 3)
        expect(new Set([boxes[i]![1], boxes[i + 1]![1], boxes[i + 2]![1]]).size, track.id).toBe(3);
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
