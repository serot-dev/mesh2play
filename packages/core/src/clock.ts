// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Hybrid logical clock: a reading close to the wall clock that still orders events by cause, so
 * two screens agree on which of two actions came first without trusting each other's clocks.
 */

/** One reading: milliseconds, a counter for events in the same millisecond, and the device. */
export interface Hlc {
  readonly wall: number;
  readonly count: number;
  readonly node: string;
}

/** The hybrid logical clock of one device. */
export class HybridClock {
  private wall = 0;
  private count = 0;

  constructor(
    readonly node: string,
    private readonly clock: () => number = Date.now,
  ) {}

  /** A reading for a local event: never earlier than any reading this clock gave or received. */
  now(): Hlc {
    const t = Math.floor(this.clock());
    if (t > this.wall) {
      this.wall = t;
      this.count = 0;
    } else this.count++;
    return { wall: this.wall, count: this.count, node: this.node };
  }

  /** Takes in a reading from another device; returns the reading for receiving it. */
  receive(remote: Hlc): Hlc {
    const t = Math.floor(this.clock());
    const wall = Math.max(t, this.wall, remote.wall);
    if (wall === this.wall && wall === remote.wall) this.count = Math.max(this.count, remote.count) + 1;
    else if (wall === this.wall) this.count++;
    else if (wall === remote.wall) this.count = remote.count + 1;
    else this.count = 0;
    this.wall = wall;
    return { wall: this.wall, count: this.count, node: this.node };
  }

  /** Negative, zero or positive as `a` happened before, with or after `b` (the device breaks ties). */
  static compare(a: Hlc, b: Hlc): number {
    return a.wall - b.wall || a.count - b.count || (a.node < b.node ? -1 : a.node > b.node ? 1 : 0);
  }
}
