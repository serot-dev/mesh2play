// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Token bucket: allows short bursts but caps the average rate.
 * Used to stop message spam, login attempts, etc.
 *
 * @example
 * ```ts
 * const bucket = new TokenBucket(20, 10); // burst of 20, 10/s sustained
 * if (!bucket.take()) kick();
 * ```
 */
export class TokenBucket {
  private tokens: number;
  private last: number;

  constructor(
    /** Max tokens (burst size). */
    readonly capacity: number,
    /** Tokens regained per second. */
    readonly refillPerSec: number,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.tokens = capacity;
    this.last = now();
  }

  /** Tries to spend `n` tokens. `false` if there are not enough. */
  take(n = 1): boolean {
    const t = this.now();
    // A clock set back (NTP) used to drain the bucket and block an honest client for as long.
    this.tokens = Math.min(this.capacity, this.tokens + (Math.max(0, t - this.last) / 1000) * this.refillPerSec);
    this.last = Math.max(this.last, t);
    // NaN or a negative cost would make every later check pass: never take less than nothing.
    if (!(n >= 0) || this.tokens < n) return false;
    this.tokens -= n;
    return true;
  }

  /** Tokens available right now (approx.). */
  get available(): number {
    return Math.floor(this.tokens);
  }
}
