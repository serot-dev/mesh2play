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
/** How long a high road is, in tiles. */
const ROAD = 10;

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

  /**
   * `n` more groups of three item boxes spread along the whole circuit, laid once it is complete over
   * stretches that are already there, so the circuit is no longer and the bodies stay as balanced:
   * each group where its three spots (on the track, two up, four up, five tiles apart) are free air
   * over solid ground, away from the other boxes. Call it just before `done`.
   */
  moreBoxes(n: number): this {
    const width = this.x;
    const isAir = (x: number, y: number) => this.s.at(x, y) === '.';
    // The top of the ground under column x (the first tile that is not air), or -1 over a hole.
    const groundTop = (x: number) => {
      for (let y = 0; y < HEIGHT; y++) if (!isAir(x, y)) return '#=sj'.includes(this.s.at(x, y)) ? y : -1;
      return -1;
    };
    const boxesNear = (x: number) => {
      for (let dx = -14; dx <= 24; dx++)
        for (let y = 0; y < HEIGHT; y++) if (this.s.at(x + dx, y) === '?') return true;
      return false;
    };
    for (let k = 1; k <= n; k++) {
      const from = Math.floor((width * k) / (n + 1));
      for (let x = from; x < from + 60 && x + 10 < width - 16; x++) {
        const g = groundTop(x);
        if (g < 0 || boxesNear(x)) continue;
        const spots: [number, number][] = [
          [x, g - 1],
          [x + 5, g - 3],
          [x + 10, g - 5],
        ];
        // Free air, with ground (not a hole) under each spot.
        if (!spots.every(([sx, sy]) => isAir(sx, sy) && groundTop(sx) > sy)) continue;
        for (const [sx, sy] of spots) this.s.put(sx, sy, '?');
        break;
      }
    }
    return this;
  }

  /**
   * `n` high routes along the whole circuit, laid once it is complete over flat stretches that are
   * already there, so the circuit is no longer: a platform three tiles up (any body jumps onto it
   * from firm ground, not from mud) over what is on the track there, with coins along it and a group
   * of item boxes (one before it on the track, one on it, one up from it). Running under it stays exactly as it was, so it is a choice and never the only way. Call it before `moreBoxes`.
   */
  routes(n: number): this {
    const LEN = ROAD;
    return this.spread(n, 50, (x) => {
      const g = this.groundAt(x);
      if (g < 0) return false;
      const end = x + LEN + 3;
      for (let c = x; c <= end; c++) {
        // Firm ground to jump from and to land on; under the platform anything on the track
        // (hurdles, spikes, mud, a pit): the high road is the way past it.
        const edge = c < x + 3 || c > end - 3;
        if (
          edge
            ? this.groundAt(c) !== g || !this.firm(c, g, c > x + 2) || !this.clear(c, g - 1, g - 1)
            : this.groundAt(c) >= 0 && this.groundAt(c) < g
        )
          return false;
        if (!this.clear(c, g - 6, g - 2) || !this.clear(c, g - 4, g - 3, false)) return false;
      }
      // Room to land after it: plain firm ground, with nothing to jump for a few tiles.
      for (let c = end + 1; c <= end + 8; c++)
        if (this.groundAt(c) !== g || !this.firm(c, g) || !this.clear(c, g - 6, g - 1)) return false;
      // Before the finish line, and its coins a group of their own.
      if (end + 8 >= this.x - 12 || this.near(x - 6, x + LEN + 6, 'o')) return false;
      if (this.near(x - 6, x + LEN + 10, '?') || this.near(x - 4, x + LEN + 6, '>') || this.crossed(x, end))
        return false;
      this.road(x, g);
      return true;
    });
  }

  /** A high road on plain ground here (see `routes`), with room to land after it. */
  highRoad(): this {
    this.road(this.x, this.g);
    return this.run(ROAD + 8);
  }

  /** The platform of a high road from column x, over ground row g: coins along it, a group of boxes. */
  private road(x: number, g: number): void {
    this.s.fill(x + 2, g - 3, x + ROAD + 1, g - 3, '=');
    for (let i = 0; i < COIN_GROUP; i++) this.s.put(x + 3 + i * 2, g - 4, 'o');
    // Its three item boxes, each at a different height: before it on the track, on it and up from it.
    this.s.put(x, g - 1, '?');
    this.s.put(x + ROAD - 1, g - 4, '?');
    this.s.put(x + ROAD + 1, g - 6, '?');
  }

  /**
   * Lays `n` things spread along the circuit: for each, tries the columns nearest to its share of the
   * way (closest first, never within `apart` tiles of the start or the end), until `lay` lays one.
   */
  private spread(n: number, apart: number, lay: (x: number) => boolean): this {
    const last = this.x - 20;
    for (let k = 1; k <= n; k++) {
      const aim = Math.floor((this.x * k) / (n + 1));
      for (let d = 0; d < this.x; d++) {
        const tries = d === 0 ? [aim] : [aim + d, aim - d];
        if (tries.some((x) => x > apart && x < last && lay(x))) break;
      }
    }
    return this;
  }

  /** The ground row of column x as laid so far (the earth is filled in by `done`), or -1 over a hole. */
  private groundAt(x: number): number {
    for (let c = x; c >= 0; c--) {
      const f = this.floor[c];
      if (f === undefined) return -1;
      if (f === HOLE) return -1;
      if (f >= 0) return f;
    }
    return START_GROUND;
  }

  /** Firm ground (`.` is earth still to be filled in) or, with `mud`, mud too. */
  private firm(x: number, g: number, mud = false): boolean {
    const ch = this.s.at(x, g);
    return ch === '.' || ch === '#' || (mud && ch === 's');
  }

  /** Only air (coins too, with `coins`) in column x from row `top` to row `bottom`. */
  private clear(x: number, top: number, bottom: number, coins = true): boolean {
    for (let y = Math.max(0, top); y <= bottom; y++) {
      const ch = this.s.at(x, y);
      if (ch !== '.' && !(coins && ch === 'o')) return false;
    }
    return true;
  }

  /** A tile `ch` anywhere in the columns from `a` to `b`. */
  private near(a: number, b: number, ch: string): boolean {
    for (let x = a; x <= b; x++) for (let y = 0; y < HEIGHT; y++) if (this.s.at(x, y) === ch) return true;
    return false;
  }

  /**
   * A moving platform or a passage anywhere over the columns from `a` to `b` (an enemy is fine: a
   * route over it, or a pad over it, is a way past it).
   */
  private crossed(a: number, b: number): boolean {
    return (
      this.movers.some((m) => m.x + m.w + Math.max(0, m.dx) >= a && m.x + Math.min(0, m.dx) <= b) ||
      this.pipes.some((p) => Math.max(p.from[0], p.to[0]) + 1 >= a && Math.min(p.from[0], p.to[0]) - 1 <= b)
    );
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
