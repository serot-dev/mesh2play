// Mesh2Play — developed by Serot.Dev — MIT License
/** Properties of a tile type. */
export interface TileDef {
  /** Cannot be walked through (wall, tree, water…). */
  blocking?: boolean;
  /** Safe zone: no combat. */
  safe?: boolean;
  /** Any extra data you need (footstep sound, movement cost…). */
  [extra: string]: unknown;
}

/** Legend: what each map character means. */
export type TileLegend = Record<string, TileDef>;

/** Default legend used by {@link generateTerrain}. */
export const DEFAULT_LEGEND: TileLegend = {
  '.': {},                  // grass
  ',': {},                  // dirt
  '=': { safe: true },      // town pavement
  T: { blocking: true },    // tree
  '#': { blocking: true },  // rock
  '~': { blocking: true },  // water
};

/**
 * Tile map: one character per tile, interpreted through a legend.
 *
 * @example
 * ```ts
 * const map = TileMap.fromRows([
 *   '#####',
 *   '#..=#',
 *   '#####',
 * ]);
 * map.isBlocked(0, 0); // true
 * ```
 */
export class TileMap {
  private readonly data: string[];

  constructor(
    readonly width: number,
    readonly height: number,
    tiles: string | string[],
    readonly legend: TileLegend = DEFAULT_LEGEND,
  ) {
    this.data = typeof tiles === 'string' ? [...tiles] : tiles.slice();
    if (this.data.length !== width * height)
      throw new Error(`TileMap: expected ${width * height} tiles, got ${this.data.length}`);
  }

  /** Creates a map from text rows (all the same width). */
  static fromRows(rows: string[], legend?: TileLegend): TileMap {
    const w = rows[0]?.length ?? 0;
    if (rows.some((r) => r.length !== w)) throw new Error('TileMap.fromRows: rows have different widths');
    return new TileMap(w, rows.length, rows.join(''), legend);
  }

  /** Is (x,y) inside the map? */
  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  /** Tile character (or `undefined` outside the map). A position inside a tile (2.5, 3.7) is that tile. */
  get(x: number, y: number): string | undefined {
    // Fractional positions used to read data[2.5] (undefined): the middle of an open floor counted as a wall.
    x = Math.floor(x);
    y = Math.floor(y);
    return this.inBounds(x, y) ? this.data[y * this.width + x] : undefined;
  }

  /** Changes a tile (e.g. a door opening). */
  set(x: number, y: number, tile: string): void {
    x = Math.floor(x);
    y = Math.floor(y);
    if (this.inBounds(x, y)) this.data[y * this.width + x] = tile;
  }

  /** Tile properties. Outside the map counts as blocking. */
  def(x: number, y: number): TileDef {
    const t = this.get(x, y);
    return t === undefined ? { blocking: true } : (this.legend[t] ?? {});
  }

  /** Does it block movement? (outside the map = yes) */
  isBlocked(x: number, y: number): boolean {
    return !!this.def(x, y).blocking;
  }

  /** Is it a safe zone? */
  isSafe(x: number, y: number): boolean {
    return !!this.def(x, y).safe;
  }

  /** All tiles as a single string (compact to send to clients). */
  toString(): string {
    return this.data.join('');
  }

  /** Text rows (handy for debugging or saving). */
  toRows(): string[] {
    const rows: string[] = [];
    for (let y = 0; y < this.height; y++) rows.push(this.data.slice(y * this.width, (y + 1) * this.width).join(''));
    return rows;
  }
}
