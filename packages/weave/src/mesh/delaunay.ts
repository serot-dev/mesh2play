// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Delaunay neighbours: two points are neighbours when their Voronoi cells touch. Bowyer–Watson,
 * enough for the few hundred players one screen knows of. Points at the same place are moved
 * apart by a hair, so a spawn point shared by many still gives every one its neighbours.
 */

export interface Point {
  readonly x: number;
  readonly y: number;
}

type Tri = [number, number, number];

/** Twice the signed area: positive when a, b, c turn left. */
const orient = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

/** Whether `d` is inside the circle through a, b, c (counter-clockwise). */
function inCircle(a: Point, b: Point, c: Point, d: Point): boolean {
  const adx = a.x - d.x, ady = a.y - d.y;
  const bdx = b.x - d.x, bdy = b.y - d.y;
  const cdx = c.x - d.x, cdy = c.y - d.y;
  const det =
    (adx * adx + ady * ady) * (bdx * cdy - cdx * bdy) -
    (bdx * bdx + bdy * bdy) * (adx * cdy - cdx * ady) +
    (cdx * cdx + cdy * cdy) * (adx * bdy - bdx * ady);
  return det > 0;
}

/**
 * For each point, the indexes of its Delaunay neighbours (the points whose Voronoi cells touch its
 * own). Points on the hull and points in a line get their neighbours along the hull and the line.
 *
 * @example
 * ```ts
 * const near = delaunayNeighbours([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 8 }, { x: 50, y: 50 }]);
 * near[0]; // Set {1, 2}
 * ```
 */
export function delaunayNeighbours(points: readonly Point[]): Set<number>[] {
  const n = points.length;
  const out = points.map(() => new Set<number>());
  if (n < 2) return out;
  if (n === 2) {
    out[0]!.add(1);
    out[1]!.add(0);
    return out;
  }
  // Scaled to about [-0.5, 0.5] around the middle: the circle tests keep their precision.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const scale = Math.max(maxX - minX, maxY - minY) || 1;
  const seen = new Map<string, number>();
  const pts: Point[] = points.map((p) => {
    let x = (p.x - cx) / scale, y = (p.y - cy) / scale;
    const key = `${x.toFixed(9)},${y.toFixed(9)}`;
    const k = seen.get(key) ?? 0;
    seen.set(key, k + 1);
    if (k > 0) {
      // The same place as another: a hair apart, on a spiral, the same on every screen.
      const a = k * 2.399963, r = 1e-6 * Math.sqrt(k);
      x += r * Math.cos(a);
      y += r * Math.sin(a);
    }
    return { x, y };
  });
  // A triangle far around everything (its corners are n, n+1, n+2).
  const M = 1000;
  pts.push({ x: -M, y: -M }, { x: M, y: -M }, { x: 0, y: M });
  let tris: Tri[] = [[n, n + 1, n + 2]];
  for (let i = 0; i < n; i++) {
    const p = pts[i]!;
    const bad: Tri[] = [];
    const keep: Tri[] = [];
    for (const t of tris) (inCircle(pts[t[0]]!, pts[t[1]]!, pts[t[2]]!, p) ? bad : keep).push(t);
    if (!bad.length) continue; // on a circle exactly: skipped, its neighbours come from the others
    // The hole's border: the edges of the removed triangles that only one of them has.
    const count = new Map<string, [number, number, number]>();
    for (const t of bad)
      for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]] as const) {
        const key = a < b ? `${a},${b}` : `${b},${a}`;
        const e = count.get(key);
        if (e) e[2]++;
        else count.set(key, [a, b, 1]);
      }
    tris = keep;
    for (const [a, b, c] of count.values()) {
      if (c !== 1) continue;
      tris.push(orient(pts[a]!, pts[b]!, p) > 0 ? [a, b, i] : [b, a, i]);
    }
  }
  for (const t of tris)
    for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]] as const)
      if (a < n && b < n) {
        out[a]!.add(b);
        out[b]!.add(a);
      }
  return out;
}
