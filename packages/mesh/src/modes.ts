// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * The mode ladder: Mesh2Play never stops working because there are too few
 * players. It picks the strongest trust mode the situation allows and
 * degrades gracefully, one rung at a time.
 *
 * | Mode       | When                                   | Who simulates            | Protection                         |
 * |------------|----------------------------------------|--------------------------|------------------------------------|
 * | `tribunal` | ≥ tribunalSize eligible hosts           | VRF-picked tribunal      | quorum + random audits             |
 * | `mixed`    | 1..tribunalSize-1 eligible hosts        | the eligible host(s)     | quorum of what exists + more audits|
 * | `hub`      | several players, no eligible host, hub | one player hosts         | every valuable receipt audited     |
 * | `solo`     | one player, hub reachable              | the player               | sealed loot + attempt chain        |
 * | `offline`  | no hub                                 | the player               | attempt chain, validated on return |
 */
export type MeshMode = 'tribunal' | 'mixed' | 'hub' | 'solo' | 'offline';

/** Facts about a sector or match used to choose its mesh mode. */
export interface ModeInput {
  /** Players in the sector/match. */
  players: number;
  /** Nodes eligible to host (enough reputation, not playing there, good RTT). */
  eligibleHosts: number;
  hubReachable: boolean;
  /** Tribunal size (default 3). */
  tribunalSize?: number;
}

/** Rules that follow from the chosen mesh mode. */
export interface ModePolicy {
  mode: MeshMode;
  /** How many nodes co-sign each checkpoint. */
  quorum: number;
  /** Probability (basis points) that a receipt is audited by an outsider. */
  auditRateBp: number;
  /** Loot must come from hub-sealed seeds (cannot be rerolled). */
  sealedLoot: boolean;
  /** Actions are recorded in a hash-chained attempt log. */
  attemptChain: boolean;
  /** Valuable results are provisional until the hub/tribunal confirms them. */
  provisional: boolean;
}

/** Picks the strongest safe mode for the current situation. */
export function chooseMode(i: ModeInput): ModePolicy {
  const size = i.tribunalSize ?? 3;
  if (!i.hubReachable && i.eligibleHosts < size) {
    return { mode: 'offline', quorum: 1, auditRateBp: 10_000, sealedLoot: false, attemptChain: true, provisional: true };
  }
  if (i.eligibleHosts >= size) {
    return { mode: 'tribunal', quorum: Math.floor(size / 2) + 1, auditRateBp: 500, sealedLoot: false, attemptChain: false, provisional: false };
  }
  if (i.eligibleHosts > 0) {
    // One outside host is one other player's word, and with two players in two sectors each is
    // the other's only judge (two friends, or one person with two accounts, sign for each
    // other): its results stay provisional until the hub's audit confirms them.
    return { mode: 'mixed', quorum: Math.floor(i.eligibleHosts / 2) + 1, auditRateBp: 3000, sealedLoot: true, attemptChain: i.eligibleHosts === 1, provisional: i.eligibleHosts === 1 };
  }
  if (i.players > 1) {
    return { mode: 'hub', quorum: 1, auditRateBp: 10_000, sealedLoot: true, attemptChain: true, provisional: true };
  }
  return { mode: 'solo', quorum: 1, auditRateBp: 10_000, sealedLoot: true, attemptChain: true, provisional: true };
}

/**
 * Hysteresis around `chooseMode`: only switches when the new mode has been
 * stable for `holdMs`, so a flapping connection does not thrash migrations.
 * Downgrades caused by losing the hub or all hosts are applied immediately.
 */
export class ModeController {
  private current: ModePolicy;
  private candidate: MeshMode | null = null;
  private since = 0;

  constructor(initial: ModeInput, private readonly holdMs = 5000) {
    this.current = chooseMode(initial);
  }

  get policy(): ModePolicy {
    return this.current;
  }

  /** Feeds a new observation. Returns the new policy when the mode changed. */
  update(i: ModeInput, now: number): ModePolicy | null {
    const next = chooseMode(i);
    if (next.mode === this.current.mode) {
      this.candidate = null;
      this.current = next; // quorum may change inside the same mode
      return null;
    }
    const rank: Record<MeshMode, number> = { tribunal: 4, mixed: 3, hub: 2, solo: 1, offline: 0 };
    // Going down is urgent when the current mode can no longer work: no hub, no host, or fewer
    // hosts than its quorum (nothing could be co-signed while waiting for the 5 s to pass).
    const urgent = rank[next.mode] < rank[this.current.mode]
      && (next.mode === 'offline' || i.eligibleHosts === 0 || ((this.current.mode === 'tribunal' || this.current.mode === 'mixed') && i.eligibleHosts < this.current.quorum));
    if (!urgent) {
      if (this.candidate !== next.mode) {
        this.candidate = next.mode;
        this.since = now;
        return null;
      }
      if (now - this.since < this.holdMs) return null;
    }
    this.candidate = null;
    this.current = next;
    return next;
  }
}
