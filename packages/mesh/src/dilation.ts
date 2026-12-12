// Mesh2Play — developed by Serot.Dev — MIT License
/** Options for `TimeDilation`. */
export interface TimeDilationOptions {
  /** Wall-clock budget of one tick in ms (e.g. 50 for 20 Hz). */
  budgetMs: number;
  /** Lowest speed allowed, in basis points (default 1000 = 10%). */
  minBp?: number;
  /**
   * Ticks considered (default 5). The median of their cost drives the speed,
   * so one GC pause or a disk hiccup does not slow a whole fight down.
   */
  window?: number;
}

/**
 * Time dilation (as some large space MMOs do): when a sector's host cannot keep up —
 * a huge battle — the game slows down for everyone in that sector instead of
 * lagging, desyncing or dropping players. The simulation still advances in
 * whole fixed ticks, so determinism is untouched; only the wall-clock gap
 * between ticks grows. Speed returns to 100% as soon as load drops.
 *
 * Neighbouring sectors that share a fight (ghosts across the border) must run
 * at the same speed, or arrows and spells crossing the border arrive early or
 * late. Pass the slowest neighbour's `speedBp` as `capBp` and the whole
 * battlefield slows down together.
 */
export class TimeDilation {
  private readonly costs: number[] = [];
  private bp = 10_000;

  constructor(private readonly o: TimeDilationOptions) {
    if (!(o.budgetMs > 0) || !Number.isFinite(o.budgetMs)) throw new RangeError('TimeDilation: budgetMs must be a positive number');
  }

  /** Current speed in basis points (10000 = real time). */
  get speedBp(): number {
    return this.bp;
  }

  /** Wall-clock interval to wait before the next tick, in ms. */
  get intervalMs(): number {
    return Math.round((this.o.budgetMs * 10_000) / this.bp);
  }

  /**
   * Feeds the measured cost of the last tick; returns the new speed.
   * @param capBp highest speed allowed now (the slowest neighbour sharing ghosts with this sector).
   */
  record(costMs: number, capBp = 10_000): number {
    // A broken measurement (NaN, negative, infinite) used to turn the speed into NaN for good.
    if (!Number.isFinite(costMs) || costMs < 0) return this.bp;
    this.costs.push(costMs);
    while (this.costs.length > Math.max(1, this.o.window ?? 5)) this.costs.shift();
    const sorted = [...this.costs].sort((x, y) => x - y);
    const typical = sorted[sorted.length >> 1]!;
    // Keep 20% headroom: target cost = 80% of the stretched interval.
    const needed = typical / 0.8;
    const target = needed <= this.o.budgetMs ? 10_000 : Math.floor((this.o.budgetMs * 10_000) / needed);
    const min = this.o.minBp ?? 1000;
    // Slow down immediately, speed up gently (max +5% per tick) to avoid oscillation.
    const own = Math.min(target, Number.isFinite(capBp) ? capBp : 10_000);
    this.bp = Math.max(min, own < this.bp ? own : Math.min(own, this.bp + 500));
    return this.bp;
  }
}
