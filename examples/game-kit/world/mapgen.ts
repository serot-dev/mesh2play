// Mesh2Play — developed by Serot.Dev — MIT License
import { Rng } from '@mesh2play/core';
import { TileMap } from './tilemap';

/** Rectangle in tiles. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Is (x,y) inside the rectangle? */
export const inRect = (r: Rect, x: number, y: number): boolean =>
  x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;

/** Options for `generateTerrain`. */
export interface TerrainOptions {
  width: number;
  height: number;
  seed: number;
  /** Number of tree groves, rocks and ponds (sensible defaults scale with map size). */
  forests?: number;
  rocks?: number;
  ponds?: number;
  /** Areas kept paved and clear (towns). */
  towns?: Rect[];
}

/**
 * Generates deterministic outdoor terrain: grass and dirt, tree groves,
 * rocks, ponds, a rock border and clear towns.
 * Same seed = same map, so server and client can generate it independently.
 */
export function generateTerrain(o: TerrainOptions): TileMap {
  const { width: w, height: h } = o;
  const r = new Rng(o.seed);
  const t: string[] = new Array(w * h).fill('.');
  const set = (x: number, y: number, c: string) => {
    if (x >= 0 && y >= 0 && x < w && y < h) t[y * w + x] = c;
  };
  const area = (w * h) / 25_600; // scale relative to a 160x160 map

  for (let i = 0; i < w * h; i++) if (r.chance(1800)) t[i] = ',';
  const blob = (c: string, n: number, size: number) => {
    for (let k = 0; k < n; k++) {
      let x = r.int(0, w - 1), y = r.int(0, h - 1);
      for (let s = 0; s < size; s++) {
        set(x, y, c);
        x += r.int(-1, 1);
        y += r.int(-1, 1);
      }
    }
  };
  blob('T', o.forests ?? Math.round(140 * area), 9);
  blob('#', o.rocks ?? Math.round(60 * area), 6);
  blob('~', o.ponds ?? Math.round(14 * area), 40);

  for (let x = 0; x < w; x++) {
    set(x, 0, '#');
    set(x, h - 1, '#');
  }
  for (let y = 0; y < h; y++) {
    set(0, y, '#');
    set(w - 1, y, '#');
  }

  for (const town of o.towns ?? []) {
    for (let y = town.y - 2; y < town.y + town.h + 2; y++)
      for (let x = town.x - 2; x < town.x + town.w + 2; x++) set(x, y, inRect(town, x, y) ? '=' : ',');
  }
  return new TileMap(w, h, t);
}
