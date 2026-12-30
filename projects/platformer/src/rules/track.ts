// Mesh2Play — developed by Serot.Dev — MIT License
// A circuit is data: a grid of characters, one per tile, read through a legend, plus the things that
// move (platforms, enemies) and the pipes. Adding a circuit never touches the engine.

/** World units per tile. Positions are integers in hundredths of a tile, so every machine computes the same. */
export const TILE = 100;

/**
 * What each character means:
 * - `.` air · `#` ground or wall · `h` hurdle · `=` platform you can jump up through
 * - `i` ice: you keep sliding when you let go or turn round
 * - `s` sand (half speed on it) · `b` crates (the heavy runner breaks them) · `j` spring (a big bounce)
 * - `~` water · `l` lava · `^` spikes: touching them sends you back to the last checkpoint
 * - `>` cannon: shoots you forward
 * - `P` a passage's way in: land on top of it from a jump and you come out at its way out, a `Q`
 *   (where each leads is in `pipes`); `Q` only lets you out, never in. Both are solid.
 * - `x` a wall you can walk through: the entrance to a secret area
 * - `u` `U` a slope going up, two tiles per tile of height (`u` its lower half, `U` its upper half);
 *   `D` `d` the same going down (`D` its upper half, `d` its lower half). The ground under them is solid.
 * - `o` coin · `?` item box
 * - `S` start · `C` checkpoint · `F` finish line: markers in the air cell where a runner stands.
 */
export const LEGEND: Record<string, Record<string, boolean>> = {
  '.': {},
  '#': { blocking: true },
  h: { blocking: true },
  '=': { oneWay: true },
  s: { blocking: true, slow: true },
  i: { blocking: true, icy: true },
  b: { blocking: true, breakable: true },
  j: { blocking: true, spring: true },
  '~': { hazard: true, water: true },
  l: { hazard: true },
  '^': { hazard: true },
  '>': { cannon: true },
  P: { blocking: true, pipe: true },
  Q: { blocking: true },
  x: { secret: true },
  u: { slope: true },
  U: { slope: true },
  D: { slope: true },
  d: { slope: true },
  o: {},
  '?': {},
  S: {},
  C: {},
  F: {},
};

/**
 * A platform that goes back and forth: from tile (x, y), `w` tiles wide, to (x + dx, y + dy) and back
 * every `period` ticks, `phase` ticks ahead of the others. With `spikes`, its underside is spiked:
 * touching it sends you back to the last checkpoint (going up and down, it is a crusher to run under
 * at the right moment).
 */
export interface MoverData {
  x: number;
  y: number;
  w: number;
  dx: number;
  dy: number;
  period: number;
  phase?: number;
  spikes?: boolean;
}

/**
 * An enemy walking on row `y` from tile `x` to `x + range` and back every `period` ticks. A `jumper`
 * hops as it walks; a `spiker` puts out spikes on its back now and then (landing on it then hurts).
 */
export interface EnemyData {
  x: number;
  y: number;
  range: number;
  period: number;
  kind?: 'walker' | 'jumper' | 'spiker';
}

/** A passage: land on top of its way in at `from` (a `P` tile) and come out standing at `to`. */
export interface PipeData {
  from: [number, number];
  to: [number, number];
}

/** A circuit as stored: its name in both languages, its rows (top to bottom) and what moves in it. */
export interface TrackData {
  id: string;
  name: { en: string; es: string };
  rows: string[];
  movers?: MoverData[];
  enemies?: EnemyData[];
  pipes?: PipeData[];
}

/** A point runners pass in order: the start, each checkpoint, the finish. */
export interface Gate {
  /** Where it is crossed (the centre of its column). */
  x: number;
  /** Where a runner who falls after it comes back: the feet on the ground under the marker. */
  spawnX: number;
  spawnY: number;
}

/** A point thing on the map (a coin, a box): the centre of its tile. */
export interface Spot {
  x: number;
  y: number;
}

/** How high the surface of a slope tile is at `lx` units into the tile (0–100), counted from its bottom. */
const SLOPE_RISE: Record<string, (lx: number) => number> = {
  u: (lx) => lx >> 1,
  U: (lx) => 50 + (lx >> 1),
  D: (lx) => 100 - (lx >> 1),
  d: (lx) => 50 - (lx >> 1),
};

/** Size of an enemy, in world units. */
export const ENEMY_W = 80;
export const ENEMY_H = 64;
/** Thickness of a moving platform. */
export const MOVER_H = 24;

/** Where a moving platform is at a tick (top-left corner). A triangle wave: integer maths, the same everywhere. */
export function moverAt(m: MoverData, tick: number): { x: number; y: number } {
  const half = Math.max(1, m.period >> 1);
  const phase = (tick + (m.phase ?? 0)) % (half * 2);
  const f = phase < half ? phase : half * 2 - phase;
  return {
    x: m.x * TILE + Math.trunc((m.dx * TILE * f) / half),
    y: m.y * TILE + Math.trunc((m.dy * TILE * f) / half),
  };
}

/** A jumper hops every this many ticks, for the first `HOP_AIR` of them, up to `HOP_HEIGHT` units. */
export const HOP_EVERY = 90;
const HOP_AIR = 30;
const HOP_HEIGHT = 120;
/** A spiker's spikes are out for the last `SPIKES_OUT` ticks of every `SPIKES_EVERY`. */
export const SPIKES_EVERY = 180;
export const SPIKES_OUT = 70;

/**
 * Where an enemy is at a tick (top-left corner), walking back and forth; a jumper's hop, and whether a
 * spiker has its spikes out.
 */
export function enemyAt(e: EnemyData, tick: number): { x: number; y: number; face: number; spikes: boolean } {
  const half = Math.max(1, e.period >> 1);
  const phase = tick % (half * 2);
  const f = phase < half ? phase : half * 2 - phase;
  const hop = tick % HOP_EVERY;
  const lift =
    e.kind === 'jumper' && hop < HOP_AIR
      ? Math.trunc((hop * (HOP_AIR - hop) * HOP_HEIGHT * 4) / (HOP_AIR * HOP_AIR))
      : 0;
  return {
    x: e.x * TILE + Math.trunc(((e.range * TILE - ENEMY_W) * f) / half) + 10,
    y: (e.y + 1) * TILE - ENEMY_H - lift,
    face: phase < half ? 1 : -1,
    spikes: e.kind === 'spiker' && tick % SPIKES_EVERY >= SPIKES_EVERY - SPIKES_OUT,
  };
}

/** A circuit ready to race on: tiles plus what was found in it. */
export class Track {
  /** Its size, in tiles. */
  readonly cols: number;
  readonly rows: number;
  /** …and in world units. */
  readonly width: number;
  readonly height: number;
  /** Start, checkpoints in order, finish (always at least start and finish). */
  readonly gates: Gate[];
  readonly coins: Spot[];
  readonly boxes: Spot[];
  readonly movers: MoverData[];
  readonly enemies: EnemyData[];
  /** Pipe exits by the index of the mouth tile (`y × width + x`). */
  private readonly pipeTo = new Map<number, [number, number]>();

  constructor(readonly data: TrackData) {
    this.cols = data.rows[0]!.length;
    this.rows = data.rows.length;
    for (const row of data.rows) {
      if (row.length !== this.cols) throw new Error(`Track ${data.id}: rows have different widths`);
      for (const ch of row) if (!(ch in LEGEND)) throw new Error(`Track ${data.id}: unknown tile "${ch}"`);
    }
    this.width = this.cols * TILE;
    this.height = this.rows * TILE;
    const find = (mark: string) => {
      const found: Spot[] = [];
      data.rows.forEach((row, ty) => {
        for (let tx = 0; tx < row.length; tx++)
          if (row[tx] === mark) found.push({ x: tx * TILE + TILE / 2, y: ty * TILE + TILE / 2 });
      });
      return found.sort((a, b) => a.x - b.x || a.y - b.y);
    };
    const gate = (s: Spot): Gate => ({ x: s.x, spawnX: s.x, spawnY: s.y + TILE / 2 });
    const start = find('S');
    const finish = find('F');
    if (start.length !== 1 || finish.length !== 1)
      throw new Error(`Track ${data.id}: needs exactly one S and one F`);
    this.gates = [gate(start[0]!), ...find('C').map(gate), gate(finish[0]!)];
    if (this.gates.some((g, i) => i > 0 && g.x <= this.gates[i - 1]!.x))
      throw new Error(`Track ${data.id}: gates must go left to right`);
    this.coins = find('o');
    this.boxes = find('?');
    this.movers = data.movers ?? [];
    this.enemies = data.enemies ?? [];
    for (const p of data.pipes ?? []) {
      if (this.char(p.from[0], p.from[1]) !== 'P')
        throw new Error(`Track ${data.id}: pipe at ${p.from} has no P tile`);
      this.pipeTo.set(p.from[1] * this.cols + p.from[0], p.to);
    }
  }

  /** The character of a tile (walls beyond the ends, open sky above, a fall below). */
  char(tx: number, ty: number): string {
    if (tx < 0 || tx >= this.cols) return '#';
    if (ty < 0 || ty >= this.rows) return '.';
    return this.data.rows[ty]![tx]!;
  }

  private is(tx: number, ty: number, prop: string): boolean {
    return LEGEND[this.char(tx, ty)]?.[prop] === true;
  }

  /** A tile nothing goes through (crates count until broken: the race keeps which). */
  solid(tx: number, ty: number): boolean {
    return this.is(tx, ty, 'blocking');
  }
  /** A platform you stand on from above and jump up through from below. */
  oneWay(tx: number, ty: number): boolean {
    return this.is(tx, ty, 'oneWay');
  }
  /** Crates: the heavy runner breaks them. */
  breakable(tx: number, ty: number): boolean {
    return this.is(tx, ty, 'breakable');
  }
  /** Sand: running on it is slower. */
  slow(tx: number, ty: number): boolean {
    return this.is(tx, ty, 'slow');
  }
  /** Ice: running on it you keep sliding when you let go or turn round. */
  icy(tx: number, ty: number): boolean {
    return this.is(tx, ty, 'icy');
  }
  /** Spring: landing on it bounces you up. */
  spring(tx: number, ty: number): boolean {
    return this.is(tx, ty, 'spring');
  }
  /** Water, lava, spikes: back to the last checkpoint. */
  hazard(tx: number, ty: number): boolean {
    return this.is(tx, ty, 'hazard');
  }
  /** Water (for the autopilot and for drawing; it is a hazard like the others). */
  water(tx: number, ty: number): boolean {
    return this.is(tx, ty, 'water');
  }
  cannon(tx: number, ty: number): boolean {
    return this.is(tx, ty, 'cannon');
  }
  /** A secret wall: drawn as a wall, but you walk through it. */
  secret(tx: number, ty: number): boolean {
    return this.is(tx, ty, 'secret');
  }
  /** A slope tile (you walk up and down it; walls and ceilings ignore it). */
  slope(tx: number, ty: number): boolean {
    return this.is(tx, ty, 'slope');
  }
  /**
   * The height (world y) of the slope's surface in tile (tx, ty) at world x `px`, or null if that
   * tile is not a slope. Integer maths, like everything the race uses.
   */
  slopeTop(tx: number, ty: number, px: number): number | null {
    const rise = SLOPE_RISE[this.char(tx, ty)];
    return rise ? (ty + 1) * TILE - rise(Math.min(TILE, Math.max(0, px - tx * TILE))) : null;
  }
  /** Where the passage whose way in is this tile leads (tile of the feet), or null. */
  pipe(tx: number, ty: number): [number, number] | null {
    return this.is(tx, ty, 'pipe') ? (this.pipeTo.get(ty * this.cols + tx) ?? null) : null;
  }
}

/**
 * Draws a circuit with rectangles instead of typing long rows by hand. Coordinates are tiles,
 * (0, 0) at the top left, ends included.
 */
export class TrackSketch {
  private readonly grid: string[][];

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.grid = Array.from({ length: height }, () => Array.from({ length: width }, () => '.'));
  }

  /** Fills a rectangle of tiles with one character. */
  fill(x0: number, y0: number, x1: number, y1: number, ch: string): this {
    for (let y = Math.max(0, y0); y <= Math.min(this.height - 1, y1); y++)
      for (let x = Math.max(0, x0); x <= Math.min(this.width - 1, x1); x++) this.grid[y]![x] = ch;
    return this;
  }

  /** Puts one character at a tile. */
  put(x: number, y: number, ch: string): this {
    return this.fill(x, y, x, y, ch);
  }

  /** The character at a tile. */
  at(x: number, y: number): string {
    return this.grid[y]?.[x] ?? '.';
  }

  rows(): string[] {
    return this.grid.map((r) => r.join(''));
  }
}
