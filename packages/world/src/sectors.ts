// Mesh2Play — developed by Serot.Dev — MIT License
import type { Rect } from './mapgen';

/**
 * Splits a map into sectors (the unit of simulation that can live on a
 * different process, machine or tribunal) and groups sectors into regions
 * (the "host of hosts" that coordinates them).
 *
 * ```
 * region 0          region 1
 * ┌────┬────┐ ┌────┬────┐
 * │ s0 │ s1 │ │ s2 │ s3 │
 * ├────┼────┤ ├────┼────┤
 * │ s4 │ s5 │ │ s6 │ s7 │
 * └────┴────┘ └────┴────┘
 * ```
 *
 * @example
 * ```ts
 * const grid = new SectorGrid({ width: 512, height: 512, sectorSize: 64, regionSize: 4 });
 * const s = grid.sectorOf(130, 40);   // sector id
 * // Ownership with hysteresis: an entity strafing on a border is NOT handed
 * // back and forth; it changes owner only once it is `margin` tiles inside.
 * owner = grid.ownerOf(owner, x, y, 2);
 * ```
 */
export interface SectorGridOptions {
  width: number;
  height: number;
  /** Sector side in tiles (default 64). */
  sectorSize?: number;
  /** Region side in sectors (default 4 → 4x4 sectors per region). */
  regionSize?: number;
}

/** Splits a large map into sectors and regions, and finds the sectors around a point. */
export class SectorGrid {
  readonly width: number;
  readonly height: number;
  readonly sectorSize: number;
  readonly regionSize: number;
  /** Sectors per row / column. */
  readonly cols: number;
  readonly rows: number;

  constructor(o: SectorGridOptions) {
    // Same rule as the native core: a zero or NaN size made every sector NaN or -1.
    for (const v of [o.width, o.height, o.sectorSize ?? 64]) if (!(Number.isFinite(v) && v > 0)) throw new RangeError('SectorGrid: width, height and sectorSize must be finite and > 0');
    this.width = o.width;
    this.height = o.height;
    this.sectorSize = o.sectorSize ?? 64;
    this.regionSize = o.regionSize ?? 4;
    this.cols = Math.ceil(o.width / this.sectorSize);
    this.rows = Math.ceil(o.height / this.sectorSize);
  }

  /** Total number of sectors. */
  get count(): number {
    return this.cols * this.rows;
  }

  /** Sector containing tile (x,y). */
  sectorOf(x: number, y: number): number {
    // NaN counts as 0, as in the native core (it returned NaN, a sector nobody owns).
    const cx = Math.min(this.cols - 1, Math.max(0, Math.floor(x / this.sectorSize) || 0));
    const cy = Math.min(this.rows - 1, Math.max(0, Math.floor(y / this.sectorSize) || 0));
    return cy * this.cols + cx;
  }

  /** Tile rectangle of a sector. */
  bounds(sector: number): Rect {
    const cx = sector % this.cols, cy = Math.floor(sector / this.cols);
    const x = cx * this.sectorSize, y = cy * this.sectorSize;
    return { x, y, w: Math.min(this.sectorSize, this.width - x), h: Math.min(this.sectorSize, this.height - y) };
  }

  /** Neighbour sectors (up to 8), in a stable order. */
  neighbors(sector: number): number[] {
    const cx = sector % this.cols, cy = Math.floor(sector / this.cols);
    const out: number[] = [];
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy;
        if (nx >= 0 && ny >= 0 && nx < this.cols && ny < this.rows) out.push(ny * this.cols + nx);
      }
    return out;
  }

  /**
   * Sector that should own an entity at (x,y), given its current owner.
   * The owner keeps it while it stays within `margin` tiles outside its
   * border, so walking along a border does not cause a handoff every step.
   * Keep the ghost margin ({@link ghostSectors}) ≥ this margin: then the new
   * owner already has the entity as a ghost and a handoff is only a flip of
   * authority, never a pop or a gap.
   */
  ownerOf(current: number | undefined, x: number, y: number, margin = 2): number {
    if (current !== undefined && current >= 0 && current < this.count) {
      const b = this.bounds(current);
      if (x >= b.x - margin && x < b.x + b.w + margin && y >= b.y - margin && y < b.y + b.h + margin) return current;
    }
    return this.sectorOf(x, y);
  }

  /**
   * Neighbour sectors that "see" this tile because it is closer than `margin`
   * to their border. Entities there must be replicated as read-only "ghosts".
   */
  ghostSectors(x: number, y: number, margin: number): number[] {
    const own = this.sectorOf(x, y);
    const set = new Set<number>();
    for (const dy of [-margin, 0, margin])
      for (const dx of [-margin, 0, margin]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= this.width || ny >= this.height) continue;
        const s = this.sectorOf(nx, ny);
        if (s !== own) set.add(s);
      }
    return [...set].sort((a, b) => a - b);
  }

  /** Region (group of sectors) a sector belongs to. */
  regionOf(sector: number): number {
    const cx = sector % this.cols, cy = Math.floor(sector / this.cols);
    const rCols = Math.ceil(this.cols / this.regionSize);
    return Math.floor(cy / this.regionSize) * rCols + Math.floor(cx / this.regionSize);
  }

  /** Sectors that make up a region. */
  sectorsInRegion(region: number): number[] {
    const out: number[] = [];
    for (let s = 0; s < this.count; s++) if (this.regionOf(s) === region) out.push(s);
    return out;
  }
}
