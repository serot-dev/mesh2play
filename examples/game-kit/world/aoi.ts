// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Area-of-interest grid.
 *
 * Splits the map into cells and answers "what is near here?" without scanning
 * the whole world. This is the key to scaling to thousands of players: each
 * one only receives what is around them.
 *
 * Works with numeric ids, so it fits ECS entities or anything else.
 *
 * 2D by default (a map, or the ground plane of a 3D world: x and z). For a 3D world where height
 * matters (flying, space, tall buildings), set `layerHeight`: every method then takes the height
 * as its last argument, and things far above or below are not "near".
 *
 * @example
 * ```ts
 * const aoi = new AOIGrid({ cellSize: 16 });
 * aoi.set(heroId, 10, 10, 'player');
 * for (const id of aoi.near(12, 12)) { ... }
 *
 * const sky = new AOIGrid({ cellSize: 50, layerHeight: 50 });     // 3D: 50 m cubes
 * sky.set(planeId, pos.x, pos.z, 'plane', pos.y);                  // ground plane + height
 * for (const id of sky.within(me.x, me.z, 200, 'plane', me.y)) { ... }
 * ```
 */
export interface AOIOptions {
  /** Cell size in tiles (default 16). */
  cellSize?: number;
  /** Visible neighbour cells in each direction (default 1 → 3x3 grid; 3x3x3 with layers). */
  radius?: number;
  /** Height of a layer, for 3D: things in layers more than `radius` apart are not near. Default: no layers (2D). */
  layerHeight?: number;
}

interface Item {
  cell: number;
  x: number;
  y: number;
  h: number;
  tag: string;
}

/** Result of {@link AOIGrid.diff}: what appeared and disappeared for an observer. */
export interface VisibilityDiff {
  enter: number[];
  leave: number[];
  stay: number[];
}

/** Area-of-interest grid: tells each player which entities enter, stay in or leave their view. */
export class AOIGrid {
  readonly cellSize: number;
  readonly radius: number;
  readonly layerHeight: number | undefined;
  // Numeric cell keys: no string building on the hot path (a crowd queries this every tick).
  private cells = new Map<number, Set<number>>();
  private items = new Map<number, Item>();
  private tagCount = new Map<string, Map<number, number>>(); // tag → cell → count

  constructor(opts: AOIOptions = {}) {
    this.cellSize = opts.cellSize ?? 16;
    this.radius = opts.radius ?? 1;
    this.layerHeight = opts.layerHeight;
  }

  /** Cells within ±32768 of the origin in each axis (with 16-tile cells: ±524,288 tiles). */
  private cellKey(cx: number, cy: number, cl = 0): number {
    return ((cx + 0x8000) & 0xffff) * 0x100000000 + ((cy + 0x8000) & 0xffff) * 0x10000 + ((cl + 0x8000) & 0xffff);
  }
  private cellOf(x: number, y: number, h = 0): [number, number, number] {
    return [Math.floor(x / this.cellSize), Math.floor(y / this.cellSize), this.layerHeight ? Math.floor(h / this.layerHeight) : 0];
  }
  /** Keys of the cells within `radius` of a cell (and of its layer, with layers). */
  private *around(x: number, y: number, h: number, radius: number): IterableIterator<number> {
    const [cx, cy, cl] = this.cellOf(x, y, h);
    const lr = this.layerHeight ? radius : 0;
    for (let l = cl - lr; l <= cl + lr; l++)
      for (let j = cy - radius; j <= cy + radius; j++)
        for (let i = cx - radius; i <= cx + radius; i++) yield this.cellKey(i, j, l);
  }
  private leave(cell: number, id: number) {
    const at = this.cells.get(cell);
    at?.delete(id);
    if (!at?.size) this.cells.delete(cell); // (or a long walk would leave one behind for every cell crossed)
  }
  private bump(cell: number, tag: string, n: number) {
    let m = this.tagCount.get(tag);
    if (!m) this.tagCount.set(tag, (m = new Map()));
    const v = (m.get(cell) ?? 0) + n;
    if (v) m.set(cell, v);
    else m.delete(cell);
  }

  /** Inserts or moves an item. `tag` allows counting by kind (e.g. 'player'); `h` is its height (with layers). */
  set(id: number, x: number, y: number, tag = '', h = 0): void {
    const cell = this.cellKey(...this.cellOf(x, y, h));
    const prev = this.items.get(id);
    if (prev) {
      prev.x = x;
      prev.y = y;
      prev.h = h;
      if (prev.cell === cell && prev.tag === tag) return;
      this.leave(prev.cell, id);
      this.bump(prev.cell, prev.tag, -1);
    }
    let set = this.cells.get(cell);
    if (!set) this.cells.set(cell, (set = new Set()));
    set.add(id);
    this.bump(cell, tag, 1);
    this.items.set(id, { cell, x, y, h, tag });
  }

  /** Removes an item. */
  delete(id: number): void {
    const it = this.items.get(id);
    if (!it) return;
    this.leave(it.cell, id);
    this.bump(it.cell, it.tag, -1);
    this.items.delete(id);
  }

  /** Is it registered? */
  has(id: number): boolean {
    return this.items.has(id);
  }

  /** Registered position of an item (`h`: its height). */
  position(id: number): { x: number; y: number; h: number } | undefined {
    const it = this.items.get(id);
    return it && { x: it.x, y: it.y, h: it.h };
  }

  /**
   * More cells to look at than items in the grid (a huge range, tiny cells): look at the items
   * instead. Scanning cells cost (2r+1)² however empty the map was, so a 10-million-tile range
   * froze the game, and past ±32,768 cells the keys wrapped and repeated far cells.
   */
  private wide(radius: number): boolean {
    const side = 2 * radius + 1;
    return side * side * (this.layerHeight ? side : 1) > this.items.size || radius >= 0x8000;
  }
  /** Items whose cell is within `radius` cells of (x, y, h): the wide-range path of {@link near}. */
  private *scan(x: number, y: number, h: number, radius: number, tag?: string): IterableIterator<number> {
    const [cx, cy, cl] = this.cellOf(x, y, h);
    for (const [id, it] of this.items) {
      if (tag !== undefined && it.tag !== tag) continue;
      const [ix, iy, il] = this.cellOf(it.x, it.y, it.h);
      if (Math.abs(ix - cx) <= radius && Math.abs(iy - cy) <= radius && (!this.layerHeight || Math.abs(il - cl) <= radius)) yield id;
    }
  }

  /** Ids in the cells near (x, y) (and height `h`, with layers). */
  *near(x: number, y: number, radius = this.radius, h = 0): IterableIterator<number> {
    if (!(radius >= 0) || ![x, y, h].every(Number.isFinite)) return; // NaN or negative: nothing is near
    if (this.wide(radius)) return yield* this.scan(x, y, h, radius);
    const [cx, cy, cl] = this.cellOf(x, y, h);
    for (const k of this.around(x, y, h, radius)) {
      const s = this.cells.get(k);
      if (!s) continue;
      for (const id of s) {
        // Cell keys repeat every 65,536 cells: an item that far away shares the key, not the place.
        const it = this.items.get(id)!;
        const [ix, iy, il] = this.cellOf(it.x, it.y, it.h);
        if (Math.abs(ix - cx) <= radius && Math.abs(iy - cy) <= radius && (!this.layerHeight || Math.abs(il - cl) <= radius)) yield id;
      }
    }
  }

  /** Ids within an exact range (Chebyshev; with layers, height counts too), optionally filtered by tag. */
  *within(x: number, y: number, range: number, tag?: string, h = 0): IterableIterator<number> {
    const cellRadius = Math.ceil(range / Math.min(this.cellSize, this.layerHeight ?? Infinity));
    for (const id of this.near(x, y, cellRadius, h)) {
      const it = this.items.get(id)!;
      if (tag !== undefined && it.tag !== tag) continue;
      const dh = this.layerHeight ? Math.abs(it.h - h) : 0;
      if (Math.max(Math.abs(it.x - x), Math.abs(it.y - y), dh) <= range) yield id;
    }
  }

  /** Is any item with `tag` nearby? (e.g. to put monsters to sleep when no players are around). */
  anyNear(x: number, y: number, tag: string, radius = this.radius, h = 0): boolean {
    const counts = this.tagCount.get(tag);
    if (!counts || !(radius >= 0) || ![x, y, h].every(Number.isFinite)) return false;
    if (this.wide(radius)) return !this.scan(x, y, h, radius, tag).next().done;
    for (const k of this.around(x, y, h, radius)) if ((counts.get(k) ?? 0) > 0) return true;
    return false;
  }

  /**
   * Compares what an observer knew with what it sees now and updates `known`.
   * Returns ids that enter, leave and stay. Basis of incremental networking.
   */
  diff(known: Set<number>, x: number, y: number, h = 0): VisibilityDiff {
    const now = new Set(this.near(x, y, this.radius, h));
    const enter: number[] = [], leave: number[] = [], stay: number[] = [];
    for (const id of now) (known.has(id) ? stay : enter).push(id);
    for (const id of known) if (!now.has(id)) leave.push(id);
    for (const id of enter) known.add(id);
    for (const id of leave) known.delete(id);
    return { enter, leave, stay };
  }

  /** Total number of items. */
  get size(): number {
    return this.items.size;
  }
}
