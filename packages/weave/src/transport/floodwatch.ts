// Mesh2Play — developed by Serot.Dev — MIT License
/** Options for `FloodWatch`. */
export interface FloodWatchOptions {
  /** Share of expected packets lost that counts as bad (default 0.5). */
  threshold?: number;
  /** Consecutive bad windows before tripping (default 2; with 1 s windows, 2 s). */
  windows?: number;
  /** Peers that must be bad at once: a flood hits this player's line, so every peer suffers (default 0.6). */
  share?: number;
}

/**
 * Tells a player that its own line is being flooded. Call `sample()` once per window
 * (e.g. every second) with, per peer, how many packets were expected (they send
 * at a known rate) and how many arrived. One peer with a bad connection never
 * trips it; most peers losing packets at once, for a couple of windows, does.
 * Report it to the hub with `HubClient.reportAttacked()`: three players attacked
 * after the same account signalled them point to it. What this player leads needs
 * nothing from you: a committee replaces a leader whose ticks come late.
 */
export class FloodWatch {
  private bad = 0;
  constructor(private readonly o: FloodWatchOptions = {}) {}

  /** Returns true once the flood is confirmed (and keeps returning true while it lasts). */
  sample(peers: Iterable<{ expected: number; received: number }>): boolean {
    let n = 0, hit = 0;
    for (const p of peers) {
      if (p.expected <= 0) continue;
      n++;
      if (1 - Math.min(p.received, p.expected) / p.expected >= (this.o.threshold ?? 0.5)) hit++;
    }
    // A player with one or two peers cannot tell a flood from a peer's bad wifi.
    this.bad = n >= 3 && hit >= n * (this.o.share ?? 0.6) ? this.bad + 1 : 0;
    return this.bad >= (this.o.windows ?? 2);
  }
}
