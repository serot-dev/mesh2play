// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Lag compensation for host-authoritative shooters and action games.
 *
 * A player aims at what is on their screen, which is the world a little in
 * the past (latency plus interpolation). The host keeps the last snapshots
 * and checks a shot against the world the shooter saw, so a hit on screen is
 * a hit. How far back a shot may reach is capped (`maxRewind`), so a cheater
 * cannot claim an old tick to hit someone who already took cover.
 *
 * @example
 * ```ts
 * const history = new History<Map<string, { x: number; y: number }>>({ keep: 30, maxRewind: 15 });
 * // every host tick, after simulating:
 * history.record(tick, snapshotPositions(world));
 * // on a shot { seenTick, from, dir } from a player:
 * const seen = history.at(tick, msg.seenTick);   // the world the shooter saw (clamped)
 * if (seen && rayHits(seen.get(target), msg.from, msg.dir)) applyDamage(target);
 * ```
 */
export interface HistoryOptions {
  /** Ticks of snapshots kept (default 30). */
  keep?: number;
  /** Most ticks a shot may rewind (default 15; at 30 Hz that is 500 ms). */
  maxRewind?: number;
}

/** Ring buffer of past world snapshots for lag compensation (rewinding to what a player saw). */
export class History<S> {
  private readonly keep: number;
  private readonly maxRewind: number;
  private readonly ticks: number[] = [];
  private readonly snaps: S[] = [];

  constructor(opts: HistoryOptions = {}) {
    this.keep = Math.max(1, opts.keep ?? 30);
    this.maxRewind = Math.max(0, Math.min(opts.maxRewind ?? 15, this.keep - 1));
  }

  /** Stores the snapshot of `tick` (ticks must grow; an older or repeated tick is ignored). Do not mutate it afterwards. */
  record(tick: number, snapshot: S): void {
    const last = this.ticks[this.ticks.length - 1];
    if (!Number.isFinite(tick) || (last !== undefined && tick <= last)) return; // a NaN tick would never be pruned
    this.ticks.push(tick);
    this.snaps.push(snapshot);
    while (this.ticks.length > 0 && this.ticks[0]! <= tick - this.keep) {
      this.ticks.shift();
      this.snaps.shift();
    }
  }

  /**
   * The snapshot a player saw at `seenTick`, as the host knows it at `now`.
   * The tick is clamped to `[now - maxRewind, now]`: a claim further back
   * (or in the future, or not a number) gets the oldest (or newest) allowed
   * world, never an older one. Returns the latest snapshot at or before that tick.
   */
  at(now: number, seenTick: number): S | undefined {
    const t = Number.isFinite(seenTick) ? Math.min(now, Math.max(now - this.maxRewind, Math.floor(seenTick))) : now;
    for (let i = this.ticks.length - 1; i >= 0; i--) {
      if (this.ticks[i]! > t) continue;
      // With gaps in the record (not every tick stored), the latest one at or before `t` could be
      // older than the rewind allowed: the next one, inside it, is taken then.
      if (this.ticks[i]! < now - this.maxRewind) return i + 1 < this.ticks.length && this.ticks[i + 1]! <= now ? this.snaps[i + 1] : undefined;
      return this.snaps[i];
    }
    return undefined;
  }

  /** How many ticks back a claim was clamped from (0 when it was within range): useful for a warning, never a flag by itself. */
  clampedBy(now: number, seenTick: number): number {
    if (!Number.isFinite(seenTick)) return 0;
    return Math.max(0, now - this.maxRewind - Math.floor(seenTick), Math.floor(seenTick) - now);
  }
}
