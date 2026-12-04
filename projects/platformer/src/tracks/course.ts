// Mesh2Play — developed by Serot.Dev — MIT License
// Builds a circuit stretch by stretch, left to right, so a two-minute circuit reads like a list of
// what the runner meets. The ground can go up and down (slopes, hills, valleys), and every stretch is
// placed on the ground where it is. Every stretch keeps the rules that make a circuit fair:
// - every body can finish: holes are at most 4 tiles across (or have platforms to jump on), walls are
//   climbable or have a way round;
// - each body has stretches of its own, where the other two go a slower way (sand, half speed);
// - what can kill is a hole you can see: falling in sends you back to the last checkpoint;
// - coins come in groups of three at most, and item boxes are spread out in height and distance, so
//   nobody takes them all in one go.
import { TrackSketch, type EnemyData, type MoverData, type PipeData, type TrackData } from '../rules/track';

/** Height of every circuit, in tiles. The camera follows the runner up and down. */
export const HEIGHT = 18;
/** Ground row at the start. */
const START_GROUND = 13;
/** The ground never goes higher than this row (room above for platforms) or lower than this one. */
const HIGHEST = 7;
const LOWEST = 16;
/** The most coins together in one place. */
const COIN_GROUP = 3;
/** A column with no ground at all: a hole. */
const HOLE = HEIGHT;

export class Course {
  readonly s: TrackSketch;
  /** Where the next stretch starts. */
  x = 0;
  /** The ground row here: runners stand on the row above it. */
  g = START_GROUND;
  /** The ground row of every column (`HOLE` for none), for filling the earth at the end. */
  private readonly floor: number[];
  private readonly movers: MoverData[] = [];
  private readonly enemies: EnemyData[] = [];
  private readonly pipes: PipeData[] = [];

  constructor(width: number) {
    this.s = new TrackSketch(width, HEIGHT);
    this.floor = Array.from({ length: width }, () => -1);
  }

  /** The row runners stand in, on the ground here. */
  get run0(): number {
    return this.g - 1;
  }

  /** Plain running for `n` tiles on the ground as it is. */
  run(n: number): this {
    for (let i = 0; i < n; i++) if (this.floor[this.x + i] !== undefined) this.floor[this.x + i] = this.g;
    this.x += n;
    return this;
  }

  /** `n` tiles with no ground: a hole (anyone falling in goes back to the last checkpoint). */
  private hole(n: number): void {
    for (let i = 0; i < n; i++) if (this.floor[this.x + i] !== undefined) this.floor[this.x + i] = HOLE;
    this.x += n;
  }

  /** The start line, with room behind it for the starting grid. */
  start(): this {
    this.x = 0;
    this.run(10);
    this.s.put(this.x, this.run0, 'S');
    return this.run(6);
  }

  checkpoint(): this {
    this.s.put(this.x, this.run0, 'C');
    return this.run(4);
  }

  finish(): this {
    this.s.put(this.x, this.run0, 'F');
    return this.run(12);
  }

  // ---- Relief

  /** Up `n` tiles of height along a gentle slope (two tiles along per tile up). */
  climb(n = 1): this {
    for (let i = 0; i < n; i++) {
      if (this.g - 1 < HIGHEST) throw new Error('Course: the ground cannot go higher');
      this.s.put(this.x, this.g - 1, 'u').put(this.x + 1, this.g - 1, 'U');
      this.run(2);
      this.g--;
    }
    return this;
  }

  /** Down `n` tiles of height along a gentle slope. */
  descend(n = 1): this {
    for (let i = 0; i < n; i++) {
      if (this.g + 1 > LOWEST) throw new Error('Course: the ground cannot go lower');
      this.s.put(this.x, this.g, 'D').put(this.x + 1, this.g, 'd');
      this.g++;
      this.run(2);
    }
    return this;
  }

  /** A hill: up `high` tiles, `top` tiles across the top (with what `fill` puts there), and down again. */
  hill(high: number, top: number, fill?: (c: this) => void): this {
    this.climb(high);
    const end = this.x + top;
    fill?.(this);
    if (this.x < end) this.run(end - this.x);
    return this.descend(high);
  }

  /** A valley: down `deep` tiles, `bottom` tiles along the bottom (with what `fill` puts there), and up again. */
  valley(deep: number, bottom: number, fill?: (c: this) => void): this {
    this.descend(deep);
    const end = this.x + bottom;
    fill?.(this);
    if (this.x < end) this.run(end - this.x);
    return this.climb(deep);
  }

  /**
   * Two ways across, `len` tiles: a bridge two tiles up (jump onto it; a one-tile gap to jump in the
   * middle), or down into a valley `deep` tiles deep, muddy (`bottom`) and with a few coins. The
   * bridge is faster; the valley pays.
   */
  bridge(len: number, deep = 2, bottom = 's'): this {
    const x = this.x;
    const row = this.g - 2;
    const mid = x + (len >> 1);
    this.s.fill(x + 1, row, mid - 1, row, '=');
    this.s.fill(mid + 1, row, x + len - 2, row, '=');
    const flat = len - 4 * deep;
    return this.valley(deep, flat, (c) => {
      c.s.fill(c.x + 1, c.g, c.x + flat - 2, c.g, bottom);
      c.run((flat - 2 * COIN_GROUP) >> 1).coins(COIN_GROUP);
    });
  }

  // ---- Obstacles and traps

  /** `count` obstacles of `ch` (hurdles `h`, spikes `^`, blocks `#`), `high` tiles tall, `gap` tiles apart. */
  obstacles(count: number, gap: number, ch = 'h', high = 1): this {
    // Room before the first one: a runner landing from the stretch before must be able to jump it.
    for (let i = 0; i < count; i++)
      this.s.fill(this.x + 4 + i * gap, this.g - high, this.x + 4 + i * gap, this.run0, ch);
    return this.run(4 + count * gap);
  }

  /** `count` steeplechase barriers, each with a two-tile hole right behind it: one jump clears both. */
  steeple(count = 1, gap = 10): this {
    this.run(4);
    for (let i = 0; i < count; i++) {
      this.s.put(this.x, this.run0, 'h');
      this.run(1);
      this.hole(2);
      this.run(gap - 3);
    }
    return this;
  }

  /** A hole `w` tiles across (at most 4: every body jumps it). */
  pit(w: number): this {
    if (w > 4) throw new Error('Course: holes are at most 4 tiles across');
    this.run(2);
    this.hole(w);
    return this.run(2);
  }

  /**
   * Stepping stones over a hole (logs over a ravine, stones over the castle moat): `stones` platforms
   * four tiles long, level with the edges, with two-tile gaps before, between and after them.
   */
  stones(stones: number): this {
    this.run(2);
    for (let i = 0; i < stones; i++) {
      this.hole(2);
      this.s.fill(this.x, this.g, this.x + 3, this.g, '=');
      this.hole(4);
    }
    this.hole(2);
    return this.run(2);
  }

  /** `len` tiles of ice on the track (with a few coins): you keep sliding when you let go or turn round. */
  ice(len: number): this {
    this.s.fill(this.x, this.g, this.x + len - 1, this.g, 'i');
    this.run((len - 2 * COIN_GROUP) >> 1).coins(COIN_GROUP);
    return this.run(len - ((len - 2 * COIN_GROUP) >> 1) - 2 * COIN_GROUP);
  }

  /**
   * A rope bridge over a ravine: `spans` stretches of planks six tiles long, level with the edges, with
   * two planks missing between them (jump those, or fall into the ravine).
   */
  rope(spans: number): this {
    this.run(2);
    for (let i = 0; i < spans; i++) {
      if (i > 0) this.hole(2);
      this.s.fill(this.x, this.g, this.x + 5, this.g, '=');
      this.hole(6);
    }
    return this.run(2);
  }

  /**
   * A cave through the hill, `len` tiles long, with two passages, one over the other, that cross:
   * - the lower one, on the ground, four tiles high: mud (`mud`, as [from, to] inside the cave) and
   *   coins; mushrooms (`ups`) bounce you up through a hole into the upper one. No creatures in it:
   *   under its low roof the tall runner could not jump them;
   * - the upper one, five tiles high over a floor of rock one tile thick, reached from outside by a
   *   ledge: faster,
   *   but its floor has holes (`drops`) that drop you back to the lower one.
   * Both come out at the far end; there are no dead ends. The ground must be low enough for the rock
   * over the upper passage (row 11 or lower).
   */
  cave(len: number, o: { mud?: [number, number]; ups?: number[]; drops?: number[] } = {}): this {
    const x = this.x;
    const g = this.g;
    if (g - 11 < 0) throw new Error('Course: no room for a cave this high');
    const end = x + len - 1;
    this.s.fill(x, 0, end, g - 1, '#'); // the hill
    this.s.fill(x, g - 4, end, g - 1, '.'); // the lower passage
    this.s.fill(x, g - 10, end, g - 6, '.'); // the upper passage, over a floor at row g - 5
    // The way up from outside: a ledge three tiles up, then the upper floor two more.
    this.s.fill(x - 6, g - 3, x - 2, g - 3, '=');
    if (o.mud) this.s.fill(x + o.mud[0], g, x + o.mud[1], g, 's');
    for (const u of o.ups ?? []) {
      this.s.put(x + u, g, 'j');
      // The bounce (six tiles up, two or three forward) lands you on the upper floor past the hole.
      this.s.fill(x + u - 1, g - 5, x + u + 2, g - 5, '.');
    }
    for (const d of o.drops ?? []) this.s.fill(x + d, g - 5, x + d + 2, g - 5, '.');
    // Coins: a group in each passage, away from the holes.
    for (let i = 0; i < COIN_GROUP; i++) {
      this.s.put(x + 4 + i * 2, g - 1, 'o');
      this.s.put(end - 10 + i * 2, g - 6, 'o');
    }
    return this.run(len);
  }

  /**
   * Parkour over a hole: platforms five tiles long at different heights (`heights`, in
   * tiles above the ground), two tiles apart. Some carry a coin.
   */
  parkour(heights: number[]): this {
    this.run(2);
    heights.forEach((h, i) => {
      this.hole(2);
      const len = 5;
      this.s.fill(this.x, this.g - h, this.x + len - 1, this.g - h, '=');
      if (i % 2 === 1) this.s.put(this.x + 1, this.g - h - 1, 'o');
      this.hole(len);
    });
    this.hole(2);
    return this.run(3);
  }

  /**
   * A bed of spikes on the track, `len` tiles long, with platforms two tiles up to cross it on: four
   * tiles long, with two-tile gaps between them.
   */
  spikes(len: number): this {
    this.run(2);
    const x = this.x;
    this.s.fill(x, this.run0, x + len - 1, this.run0, '^');
    for (let p = x + 1; p + 3 < x + len; p += 6) this.s.fill(p, this.g - 3, p + 3, this.g - 3, '=');
    this.run(len);
    return this.run(2);
  }

  /** A spring on the track: a big bounce, with a few coins up in the air above it. */
  spring(): this {
    this.s.put(this.x, this.g, 'j');
    for (let i = 2; i < 2 + COIN_GROUP; i++) this.s.put(this.x + i, this.g - 7, 'o');
    return this.run(8);
  }

  /** A speed pad: shoots the runner forward and up, with clear flat ground after it. */
  pad(): this {
    this.s.put(this.x, this.run0, '>');
    return this.run(14);
  }

  /** An enemy patrolling `range` tiles of flat track: a walker, a `jumper` that hops, or a `spiker` that puts out spikes. */
  enemy(range = 6, period = 240, kind: 'walker' | 'jumper' | 'spiker' = 'walker'): this {
    this.enemies.push({ x: this.x, y: this.run0, range, period, ...(kind === 'walker' ? {} : { kind }) });
    return this.run(range + 2);
  }

  // ---- Coins and boxes

  /** A group of coins (three at most), one every other tile, `rowsUp` above running height. */
  coins(n: number, rowsUp = 0): this {
    if (n > COIN_GROUP) throw new Error(`Course: at most ${COIN_GROUP} coins together`);
    for (let i = 0; i < n; i++) this.s.put(this.x + i * 2, this.run0 - rowsUp, 'o');
    return this.run(n * 2);
  }

  /**
   * Three item boxes spread out in distance and height: one on the track, one two tiles up (a jump)
   * and one four tiles up (a big jump, or the tall runner). With room for two items, nobody takes
   * them all, and the highest one is a choice.
   */
  boxes(): this {
    this.s.put(this.x, this.run0, '?');
    this.s.put(this.x + 5, this.run0 - 2, '?');
    this.s.put(this.x + 10, this.run0 - 4, '?');
    return this.run(13);
  }

  // ---- Each body's own stretches

  /**
   * The short runner's stretch: a block one tile above the track, `len` long, covered in `top`. The
   * short runner goes through underneath; the others climb a step and cross the top.
   */
  tunnel(len: number, top = 's'): this {
    const x = this.x;
    const g = this.g;
    this.s.fill(x - 6, g - 3, x - 1, g - 3, '=');
    this.s.fill(x, g - 4, x + len - 1, g - 2, '#');
    this.s.fill(x, g - 5, x + len - 1, g - 5, top);
    for (let i = 0; i < COIN_GROUP; i++) this.s.put(x + 2 + i * 2, g - 1, 'o'); // the tunnel pays a little
    return this.run(len + 4);
  }

  /**
   * The heavy runner's stretch: a crate wall it breaks through, then runs under a bridge `len` long
   * covered in `top`. The others climb a step and cross the bridge.
   */
  crates(len: number, top = 's'): this {
    const x = this.x;
    const g = this.g;
    // The step reaches the crates and the bridge starts over them: from the step's end there is
    // room above to jump up onto the bridge.
    this.s.fill(x - 6, g - 3, x, g - 3, '=');
    this.s.fill(x + 1, g - 4, x + 2, g - 1, 'b');
    this.s.fill(x + 1, g - 5, x + len - 1, g - 5, top);
    for (let i = 0; i < COIN_GROUP; i++) this.s.put(x + 5 + i * 2, g - 1, 'o');
    return this.run(len + 4);
  }

  /**
   * The tall runner's stretch: `len` tiles of `floor` (sand, mud) on the track with a walkway four
   * tiles up, which only the tall runner reaches from the ground.
   */
  walkway(len: number, floor = 's'): this {
    const x = this.x;
    const g = this.g;
    this.s.fill(x + 2, g, x + len - 3, g, floor);
    this.s.fill(x, g - 4, x + len - 1, g - 4, '=');
    for (let i = 0; i < COIN_GROUP; i++) this.s.put(x + 4 + i * 2, g - 5, 'o');
    return this.run(len + 2);
  }

  /**
   * A passage: its way in (two tiles wide, one high, on the track) and, `len` tiles on, its way out.
   * Land on top of the way in, from a jump, to go through and skip the mud between them; the way out
   * only lets you out. Each circuit draws them its own way (a trapdoor, a well, a hollow log…).
   */
  pipe(len: number): this {
    const x = this.x;
    const g = this.g;
    this.s.fill(x, g - 1, x + 1, g - 1, 'P');
    this.s.fill(x + 3, g, x + len, g, 's');
    this.s.fill(x + len + 2, g - 1, x + len + 3, g - 1, 'Q');
    for (const k of [0, 1]) this.pipes.push({ from: [x + k, g - 1], to: [x + len + 2, g - 2] });
    return this.run(len + 6);
  }

  /**
   * `n` crushers over the track: blocks with spikes underneath going up and down, out of step. Run
   * under one while it is up; touching its spikes sends you back to the last checkpoint.
   */
  crushers(n: number): this {
    this.run(2);
    for (let i = 0; i < n; i++) {
      this.movers.push({
        x: this.x,
        y: this.g - 7,
        w: 2,
        dx: 0,
        dy: 6,
        period: 200,
        phase: i * 70,
        spikes: true,
      });
      this.run(5);
    }
    return this.run(4);
  }

  /** A secret room behind a wall you can walk through: coins up on a ledge, reached by a spring. */
  secret(): this {
    const x = this.x;
    const g = this.g;
    this.s.fill(x, g - 7, x + 9, g - 7, '#');
    this.s.fill(x, g - 6, x, g - 2, 'x');
    this.s.fill(x + 9, g - 6, x + 9, g - 2, 'x');
    this.s.fill(x + 1, g - 4, x + 8, g - 4, '=');
    for (let i = 0; i < COIN_GROUP; i++) this.s.put(x + 3 + i * 2, g - 5, 'o');
    this.s.put(x + 4, g, 'j');
    return this.run(12);
  }

  /** A moving platform over a stretch (an extra route, never the only one); `up` tiles above the ground here. */
  mover(m: { at?: number; up: number; w: number; dx: number; dy: number; period: number }): this {
    this.movers.push({
      x: this.x + (m.at ?? 0),
      y: this.g - m.up,
      w: m.w,
      dx: m.dx,
      dy: m.dy,
      period: m.period,
    });
    return this;
  }

  done(id: string, name: { en: string; es: string }): TrackData {
    if (this.x > this.s.width) throw new Error(`Course ${id}: ${this.x} tiles do not fit in ${this.s.width}`);
    // The earth under the circuit: solid from the ground of each column down; holes stay open.
    let g = START_GROUND;
    for (let tx = 0; tx < this.s.width; tx++) {
      const f = this.floor[tx]!;
      if (f === HOLE) continue;
      if (f >= 0) g = f;
      for (let ty = g; ty < HEIGHT; ty++) if (this.s.at(tx, ty) === '.') this.s.put(tx, ty, '#');
    }
    return { id, name, rows: this.s.rows(), movers: this.movers, enemies: this.enemies, pipes: this.pipes };
  }
}
