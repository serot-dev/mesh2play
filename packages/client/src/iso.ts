// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * "Diamond" isometric projection (the one classic isometric action RPGs use).
 *
 * ```
 *        (0,0)
 *        /  \
 *   +y  /    \  +x
 * ```
 * Tile X goes down-right on screen and tile Y goes down-left.
 *
 * @example
 * ```ts
 * const iso = new IsoProjection(64, 32);
 * const { sx, sy } = iso.toScreen(10, 4);
 * const tile = iso.toTile(pointer.x - camX, pointer.y - camY);
 * ```
 */
export class IsoProjection {
  constructor(
    /** Tile diamond width in pixels. */
    readonly tileW = 64,
    /** Tile diamond height (usually half the width). */
    readonly tileH = 32,
  ) {}

  /** Screen centre of tile (x,y). Accepts fractions (for interpolation). */
  toScreen(x: number, y: number): { sx: number; sy: number } {
    return { sx: ((x - y) * this.tileW) / 2, sy: ((x + y) * this.tileH) / 2 };
  }

  /** Fractional tile under a screen point. */
  toTileExact(sx: number, sy: number): { x: number; y: number } {
    const a = sx / (this.tileW / 2), b = sy / (this.tileH / 2);
    return { x: (a + b) / 2, y: (b - a) / 2 };
  }

  /** Integer tile under a screen point. */
  toTile(sx: number, sy: number): { x: number; y: number } {
    const t = this.toTileExact(sx, sy);
    return { x: Math.round(t.x), y: Math.round(t.y) };
  }

  /** Draw-order depth (things lower on screen cover things above). */
  depth(x: number, y: number, layer = 0): number {
    return (x + y) * 10 + layer;
  }
}
