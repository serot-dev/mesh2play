// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Fixed-step loop: the simulation always advances in ticks of the same size,
 * even if the real clock stutters. Essential for determinism.
 */

export interface FixedLoopOptions {
  /** Ticks per second (default 20). */
  tickRate?: number;
  /** Max ticks to catch up at once after a stall (avoids the "spiral of death"). Default 10. */
  maxCatchUp?: number;
}

/**
 * Accumulates real time and runs `step(tick)` as many times as needed.
 * It owns no timer: you call {@link FixedLoop.advance} with the elapsed time,
 * so it behaves the same on servers, browsers and tests.
 *
 * @example
 * ```ts
 * const loop = new FixedLoop((tick) => world.step(), { tickRate: 20 });
 * loop.advance(50); // runs 1 tick
 * ```
 */
export class FixedLoop {
  readonly tickRate: number;
  readonly tickMs: number;
  private readonly maxCatchUp: number;
  private acc = 0;
  /** Number of the next tick to run. */
  tick = 0;

  constructor(
    private readonly step: (tick: number) => void,
    opts: FixedLoopOptions = {},
  ) {
    this.tickRate = opts.tickRate ?? 20;
    if (!(this.tickRate > 0) || !Number.isFinite(this.tickRate)) throw new RangeError('FixedLoop: tickRate must be a positive number');
    this.tickMs = 1000 / this.tickRate;
    this.maxCatchUp = opts.maxCatchUp ?? 10;
  }

  /**
   * Advances the clock by `elapsedMs`.
   * @returns number of ticks executed.
   */
  advance(elapsedMs: number): number {
    this.acc += Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0; // NaN would stop the loop for good
    let n = 0;
    while (this.acc >= this.tickMs && n < this.maxCatchUp) {
      this.step(this.tick++);
      this.acc -= this.tickMs;
      n++;
    }
    if (n === this.maxCatchUp) this.acc = 0; // drop unrecoverable lag
    return n;
  }

  /** Fraction (0..1) towards the next tick: use it to interpolate rendering. */
  get alpha(): number {
    return this.acc / this.tickMs;
  }
}

/**
 * Runs a {@link FixedLoop} with a real timer.
 * Uses `setTimeout` by default; in browsers you can pass `requestAnimationFrame`.
 * @returns a function that stops the loop.
 */
export function runLoop(
  loop: FixedLoop,
  schedule: (cb: () => void) => unknown = (cb) => setTimeout(cb, loop.tickMs / 2),
  now: () => number = () => performance.now(),
): () => void {
  let running = true;
  let last = now();
  const frame = () => {
    if (!running) return;
    const t = now();
    loop.advance(t - last);
    last = t;
    schedule(frame);
  };
  schedule(frame);
  return () => {
    running = false;
  };
}
