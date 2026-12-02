// Mesh2Play — developed by Serot.Dev — MIT License
// A circuit is data: a grid of characters, one per tile, read through a legend. Adding a circuit
// never touches the engine.
import { TileMap, type TileLegend } from '@mesh2play/world';

/** World units per tile. Positions are integers in hundredths of a tile, so every machine computes the same. */
export const TILE = 100;

/**
 * What each character means:
 * - `.` air · `#` ground or wall · `h` hurdle (solid) · `=` platform you can jump up through
 * - `~` water (falling in sends you back to the last checkpoint) · `s` sand (solid, half speed on it)
 * - `b` crates: solid, but the heavy runner breaks them by running into them
 * - `S` start · `C` checkpoint · `F` finish line: markers in the air cell where a runner stands.
 */
export const LEGEND: TileLegend = {
  '.': {},
  '#': { blocking: true },
  h: { blocking: true },
  '=': { oneWay: true },
  '~': { water: true },
  s: { blocking: true, slow: true },
  b: { blocking: true, breakable: true },
  S: {},
  C: {},
  F: {},
};

/** A circuit as stored: its name in both languages and its rows, top to bottom. */
export interface TrackData {
  id: string;
  name: { en: string; es: string };
  rows: string[];
}

/** A point runners pass in order: the start, each checkpoint, the finish. */
export interface Gate {
  /** Where it is crossed (the centre of its column). */
  x: number;
  /** Where a runner who falls after it comes back: the feet on the ground under the marker. */
  spawnX: number;
  spawnY: number;
}

/** A circuit ready to race on: tiles plus the gates found in it. */
export class Track {
  readonly map: TileMap;
  readonly width: number;
  readonly height: number;
  /** Start, checkpoints in order, finish (always at least start and finish). */
  readonly gates: Gate[];

  constructor(readonly data: TrackData) {
    this.map = TileMap.fromRows(data.rows, LEGEND);
    this.width = this.map.width * TILE;
    this.height = this.map.height * TILE;
    for (const row of data.rows)
      for (const ch of row) if (!(ch in LEGEND)) throw new Error(`Track ${data.id}: unknown tile "${ch}"`);
    const find = (mark: string) => {
      const found: Gate[] = [];
      data.rows.forEach((row, ty) => {
        for (let tx = 0; tx < row.length; tx++) {
          if (row[tx] !== mark) continue;
          found.push({ x: tx * TILE + TILE / 2, spawnX: tx * TILE + TILE / 2, spawnY: (ty + 1) * TILE });
        }
      });
      return found.sort((a, b) => a.x - b.x);
    };
    const start = find('S');
    const finish = find('F');
    if (start.length !== 1 || finish.length !== 1)
      throw new Error(`Track ${data.id}: needs exactly one S and one F`);
    this.gates = [start[0]!, ...find('C'), finish[0]!];
    if (this.gates.some((g, i) => i > 0 && g.x <= this.gates[i - 1]!.x))
      throw new Error(`Track ${data.id}: gates must go left to right`);
  }

  private tile(tx: number, ty: number): string {
    if (tx < 0 || tx >= this.map.width) return '#'; // the ends of the circuit are walls
    if (ty < 0 || ty >= this.map.height) return '.'; // open sky above, a fall below
    return this.map.get(tx, ty) ?? '.';
  }

  /** A tile nothing goes through. */
  solid(tx: number, ty: number): boolean {
    return this.map.legend[this.tile(tx, ty)]?.blocking === true;
  }

  /** A platform you stand on from above and jump up through from below. */
  oneWay(tx: number, ty: number): boolean {
    return this.map.legend[this.tile(tx, ty)]?.oneWay === true;
  }

  /** Crates: the heavy runner breaks them (the race keeps which ones are broken). */
  breakable(tx: number, ty: number): boolean {
    return this.map.legend[this.tile(tx, ty)]?.breakable === true;
  }

  /** Sand: running on it is slower. */
  slow(tx: number, ty: number): boolean {
    return this.map.legend[this.tile(tx, ty)]?.slow === true;
  }

  /** Water: a runner who touches it falls back to the last checkpoint. */
  water(tx: number, ty: number): boolean {
    return this.map.legend[this.tile(tx, ty)]?.water === true;
  }

  /** The character of a tile, for drawing. */
  char(tx: number, ty: number): string {
    return this.tile(tx, ty);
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

  rows(): string[] {
    return this.grid.map((r) => r.join(''));
  }
}
