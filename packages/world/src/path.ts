// Mesh2Play — developed by Serot.Dev — MIT License
import { DIRS } from './dirs';

/** Options of {@link findPath}. */
export interface PathOptions {
  /** Explored node limit (protects the CPU). Default 4000. */
  maxNodes?: number;
  /** Allow cutting diagonal corners between two blocked tiles. Default `false`. */
  cutCorners?: boolean;
}

/** Binary min-heap (priority queue) ordered by `f`. */
class MinHeap {
  private a: { k: number; f: number }[] = [];
  get size() {
    return this.a.length;
  }
  push(k: number, f: number) {
    const a = this.a;
    a.push({ k, f });
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p]!.f <= a[i]!.f) break;
      [a[p], a[i]] = [a[i]!, a[p]!];
      i = p;
    }
  }
  pop(): number {
    const a = this.a;
    const top = a[0]!.k;
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l]!.f < a[m]!.f) m = l;
        if (r < a.length && a[r]!.f < a[m]!.f) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i]!, a[m]!];
        i = m;
      }
    }
    return top;
  }
}

/**
 * Shortest 8-direction path (A*). Deterministic.
 *
 * @param blocked tells whether a tile is occupied.
 * @returns tiles from the first step to the destination; empty if there is no
 *          path or `maxNodes` is exceeded.
 *
 * @example
 * ```ts
 * const path = findPath(1, 1, 8, 5, (x, y) => map.isBlocked(x, y));
 * ```
 */
export function findPath(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  blocked: (x: number, y: number) => boolean,
  opts: PathOptions = {},
): [number, number][] {
  if ((sx === tx && sy === ty) || blocked(tx, ty)) return [];
  // Keys pack each coordinate in 16 bits: outside ±32767 two tiles would share a key.
  if ([sx, sy, tx, ty].some((v) => !Number.isInteger(v) || v < -32767 || v > 32767)) return [];
  const maxNodes = opts.maxNodes ?? 4000;
  const W = 1 << 16;
  const key = (x: number, y: number) => (y + 0x8000) * W + (x + 0x8000);
  const kx = (k: number) => (k % W) - 0x8000;
  const ky = (k: number) => Math.floor(k / W) - 0x8000;
  const h = (x: number, y: number) => Math.max(Math.abs(tx - x), Math.abs(ty - y));

  const start = key(sx, sy), goal = key(tx, ty);
  const g = new Map<number, number>([[start, 0]]);
  const came = new Map<number, number>();
  const open = new MinHeap();
  open.push(start, h(sx, sy));
  let visited = 0;
  const closed = new Set<number>();

  while (open.size && visited < maxNodes) {
    const cur = open.pop();
    if (closed.has(cur)) continue; // an older, worse entry for a tile already expanded
    closed.add(cur);
    visited++;
    if (cur === goal) {
      const out: [number, number][] = [];
      for (let k = goal; k !== start; k = came.get(k)!) out.push([kx(k), ky(k)]);
      return out.reverse();
    }
    const cx = kx(cur), cy = ky(cur), cg = g.get(cur)!;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (blocked(nx, ny)) continue;
      if (!opts.cutCorners && dx && dy && (blocked(cx + dx, cy) || blocked(cx, cy + dy))) continue;
      const nk = key(nx, ny), ng = cg + 1;
      if (ng < (g.get(nk) ?? Infinity)) {
        g.set(nk, ng);
        came.set(nk, cur);
        // A*: g + h first (h never overestimates with 8 directions at cost 1), then h to break ties
        // for straighter paths and a stable order. Ordering by g alone explored like Dijkstra, so
        // with the default node limit a path longer than about 35 open tiles was never found.
        open.push(nk, (ng + h(nx, ny)) * 1024 + h(nx, ny));
      }
    }
  }
  return [];
}

/**
 * Greedy step towards a target: tries the direct direction and, if blocked,
 * the two adjacent ones. Cheap; ideal for monster AI.
 * @returns chosen direction or `-1` if it cannot advance.
 */
export function greedyStep(
  x: number,
  y: number,
  tx: number,
  ty: number,
  blocked: (x: number, y: number) => boolean,
): number {
  const dx = Math.sign(tx - x), dy = Math.sign(ty - y);
  if (!dx && !dy) return -1;
  const dir = DIRS.findIndex(([a, b]) => a === dx && b === dy);
  for (const d of [dir, (dir + 1) % 8, (dir + 7) % 8]) {
    const [ax, ay] = DIRS[d]!;
    if (!blocked(x + ax, y + ay)) return d;
  }
  return -1;
}
