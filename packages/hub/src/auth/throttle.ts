// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Failed-attempt brake per key (email, IP…).
 * After `maxFailures` failures it locks for a time that doubles on every lock.
 * Checking a password takes a while: call `fail` before it and `succeed` if it was right, so
 * attempts made at once count each other.
 * With several servers, keep this state in Redis using the same logic.
 */
export class LoginThrottle {
  private state = new Map<string, { failures: number; lockedUntil: number; locks: number }>();

  constructor(private o: { maxFailures?: number; baseLockMs?: number; maxLockMs?: number; now?: () => number; /** Keys kept before pruning (default 100,000). */ maxKeys?: number } = {}) {}

  private now() {
    return (this.o.now ?? Date.now)();
  }

  /** Remaining lock time in ms (0 = may try). */
  lockedFor(key: string): number {
    const s = this.state.get(key);
    return s ? Math.max(0, s.lockedUntil - this.now()) : 0;
  }

  /** Records a failure. Returns the lock applied in ms (0 if none yet). */
  fail(key: string): number {
    const s = this.state.get(key) ?? { failures: 0, lockedUntil: 0, locks: 0 };
    s.failures++;
    let lock = 0;
    if (s.failures >= (this.o.maxFailures ?? 5)) {
      lock = Math.min(this.o.maxLockMs ?? 3_600_000, (this.o.baseLockMs ?? 60_000) * 2 ** s.locks);
      s.lockedUntil = this.now() + lock;
      s.locks++;
      s.failures = 0;
    }
    this.state.set(key, s);
    if (this.state.size > (this.o.maxKeys ?? 100_000)) this.prune();
    return lock;
  }

  /**
   * Bounded memory (many keys = someone trying random emails): forgets every
   * key that was never locked (at most `maxFailures − 1` failures) and locks
   * that ended a day ago; keys locked now, or lately, are kept. Same rule as
   * the PHP hub. Keeping keys with two failures let memory grow without end.
   */
  private prune(): void {
    const t = this.now();
    for (const [k, v] of this.state) if (v.lockedUntil <= t && (v.locks === 0 || v.lockedUntil < t - 86_400_000)) this.state.delete(k);
  }

  /** Clears the history after a success. */
  succeed(key: string): void {
    this.state.delete(key);
  }
}
