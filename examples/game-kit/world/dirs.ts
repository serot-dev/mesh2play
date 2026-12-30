// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * The 8 directions, clockwise starting at north (as classic isometric RPGs do).
 * Index: 0=N, 1=NE, 2=E, 3=SE, 4=S, 5=SW, 6=W, 7=NW.
 */
export const DIRS: ReadonlyArray<readonly [dx: number, dy: number]> = [
  [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1],
];

/** Direction (0–7) pointing from (x,y) towards (tx,ty); `-1` if same tile. */
export function dirTo(x: number, y: number, tx: number, ty: number): number {
  const dx = Math.sign(tx - x), dy = Math.sign(ty - y);
  if (dx === 0 && dy === 0) return -1;
  return DIRS.findIndex(([a, b]) => a === dx && b === dy);
}

/** Opposite direction. */
export const opposite = (dir: number): number => (dir + 4) % 8;

/** Tile distance where diagonals count as 1 (Chebyshev). */
export function tileDist(ax: number, ay: number, bx: number, by: number): number {
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
}

/** Neighbour tile in a direction, `steps` tiles away. */
export function stepDir(x: number, y: number, dir: number, steps = 1): [number, number] {
  const d = DIRS[dir];
  if (!d) throw new RangeError(`Invalid direction: ${dir}`);
  return [x + d[0] * steps, y + d[1] * steps];
}
