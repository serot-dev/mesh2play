// Mesh2Play — developed by Serot.Dev — MIT License
/** Movement recorded in the bond ledger (for transparency and appeals). */
export interface BondEvent {
  node: string;
  kind: 'deposit' | 'lock' | 'release' | 'slash' | 'withdraw';
  amount: number;
  reason?: string;
}

/**
 * Bonds (stake) of nodes: to host a tribunal a node locks part of its deposit;
 * if caught cheating, it loses it ("slashing"). Cheating stops being worth it.
 * Amounts are integers in your in-game currency.
 *
 * @example
 * ```ts
 * const bonds = new BondLedger();
 * bonds.deposit(node, 1000);
 * bonds.lock(node, 300, 'tribunal:sector-12');
 * bonds.slash(node, 300, 'caught: checkpoint 0xabc');  // → 300 burned
 * ```
 */
export class BondLedger {
  private free = new Map<string, number>();
  private locked = new Map<string, number>();
  /** Every movement, in order. */
  readonly history: BondEvent[] = [];

  private add(map: Map<string, number>, node: string, n: number) {
    map.set(node, (map.get(node) ?? 0) + n);
  }
  private check(amount: number) {
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new RangeError('Bond amounts must be positive integers');
  }

  /** Free (unlocked) balance. */
  available(node: string): number {
    return this.free.get(node) ?? 0;
  }

  /** Locked balance (at stake). */
  staked(node: string): number {
    return this.locked.get(node) ?? 0;
  }

  deposit(node: string, amount: number): void {
    this.check(amount);
    // Past 2^53 − 1 the sum is rounded: a bond would silently grow or shrink.
    if (!Number.isSafeInteger(this.available(node) + this.staked(node) + amount)) throw new RangeError('Bond total past 2^53 - 1');
    this.add(this.free, node, amount);
    this.history.push({ node, kind: 'deposit', amount });
  }

  /** Locks part of the free balance. `false` if not enough. */
  lock(node: string, amount: number, reason?: string): boolean {
    this.check(amount);
    if (this.available(node) < amount) return false;
    this.add(this.free, node, -amount);
    this.add(this.locked, node, amount);
    this.history.push({ node, kind: 'lock', amount, reason });
    return true;
  }

  /** Releases locked funds back to free (job done honestly). */
  release(node: string, amount: number, reason?: string): boolean {
    this.check(amount);
    if (this.staked(node) < amount) return false;
    this.add(this.locked, node, -amount);
    this.add(this.free, node, amount);
    this.history.push({ node, kind: 'release', amount, reason });
    return true;
  }

  /** Burns locked funds (caught cheating). Returns the amount actually slashed. */
  slash(node: string, amount: number, reason: string): number {
    this.check(amount);
    const n = Math.min(amount, this.staked(node));
    if (n > 0) {
      this.add(this.locked, node, -n);
      this.history.push({ node, kind: 'slash', amount: n, reason });
    }
    return n;
  }

  /** Withdraws free funds. `false` if not enough. */
  withdraw(node: string, amount: number): boolean {
    this.check(amount);
    if (this.available(node) < amount) return false;
    this.add(this.free, node, -amount);
    this.history.push({ node, kind: 'withdraw', amount });
    return true;
  }
}
