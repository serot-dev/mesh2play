/**
 * Pointer input shared by the examples: click or tap to walk to a point, hold and drag to steer.
 * Only the examples use it; a game would put the same few lines in its own input code.
 */

export interface Point {
  x: number;
  y: number;
}

/**
 * Where the player last clicked or dragged on `el`, in the game's own units (`w` × `h` for the
 * whole element, whatever size it is drawn at). `null` until the first click, and after `clear()`.
 * A cancelled gesture (the browser took it for a scroll, the tab lost focus) only ends the drag:
 * the target stays, as it would after a normal release.
 */
export class PointerTarget {
  target: Point | null = null;
  private dragging: number | null = null;

  constructor(
    private readonly el: HTMLElement,
    private readonly w: number,
    private readonly h: number,
  ) {
    el.style.touchAction = 'none'; // a drag on a phone steers instead of scrolling the page
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.dragging = e.pointerId;
      el.setPointerCapture?.(e.pointerId);
      el.focus?.();
      this.aim(e);
      e.preventDefault();
    });
    el.addEventListener('pointermove', (e) => e.pointerId === this.dragging && this.aim(e));
    const end = (e: PointerEvent) => e.pointerId === this.dragging && (this.dragging = null);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
  }

  /** Forget the target (it was reached, or the keyboard took over). */
  clear(): void {
    this.target = null;
  }

  private aim(e: PointerEvent): void {
    const r = this.el.getBoundingClientRect();
    const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));
    this.target = {
      x: clamp(((e.clientX - r.left) / r.width) * this.w, this.w),
      y: clamp(((e.clientY - r.top) / r.height) * this.h, this.h),
    };
  }
}

/**
 * The closest of the 8 directions from `from` towards `to`, for games whose input is a direction
 * (as with arrow keys or a stick): diagonal only when the target is near 45°, so a walk to a point
 * that is almost straight ahead does not zigzag. `{ dx: 0, dy: 0 }` within `arrived` of the target.
 */
export function eightWay(from: Point, to: Point, arrived: number): { dx: -1 | 0 | 1; dy: -1 | 0 | 1 } {
  const x = to.x - from.x,
    y = to.y - from.y;
  if (Math.hypot(x, y) <= arrived) return { dx: 0, dy: 0 };
  const sector = Math.round(Math.atan2(y, x) / (Math.PI / 4)); // -4 … 4, 0 = right, 2 = down
  const dirs = [
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0],
  ] as const;
  const [dx, dy] = dirs[sector + 4]!;
  // Close on one axis: stop moving on it, or the last step would overshoot and come back.
  return { dx: Math.abs(x) <= arrived ? 0 : dx, dy: Math.abs(y) <= arrived ? 0 : dy };
}
