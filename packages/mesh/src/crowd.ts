// Mesh2Play — developed by Serot.Dev — MIT License
/** Options for `CrowdShards`. */
export interface CrowdShardsOptions {
  /** Players one shard host simulates and serves (default 60). */
  perShard?: number;
  /**
   * Shrink only when the crowd fits in one shard fewer with this much room to spare (default
   * 0.25: 25 % under), so the count does not flap when players come and go at the edge.
   */
  hysteresis?: number;
  /** Most shard hosts in one area (default 64). Past it, use `TimeDilation` and a lower rate. */
  maxShards?: number;
}

/** What every node needs to agree on who simulates whom: the shard host of each slot (slot 0 is the anchor). */
export interface CrowdLayout {
  shards: string[];
}

/** Rendezvous score of `entity` on slot `slot`: FNV-1a + a Murmur3 finaliser, the same on every platform. */
function score(entity: string, slot: number): number {
  let h = 0x811c9dc5;
  for (const ch of `${entity}|${slot}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Thousands of players in one spot (a siege, a world boss, a festival) cannot be split by
 * area: everyone is within reach of everyone. `CrowdShards` splits them by **who simulates
 * whom** instead. The area gets as many hosts as its crowd needs, one per `perShard` players,
 * growing and shrinking with it:
 *
 * - Each player is simulated by one shard host, and its client connects to that host only.
 *   Players go to **slots** by rendezvous hashing, and each slot has a host. A host that leaves
 *   is replaced in its own slot, so only its players move; a new slot takes about 1 in K
 *   players from the others. Nobody else moves.
 * - Shard hosts send the deltas of their own players to each other, so every host knows the
 *   whole crowd and serves its own clients their view (closest first, `Replicator({ maxUpdates })`).
 *   A host's work is its own players and clients, whatever the size of the crowd.
 * - What is shared (the boss, the gate under siege) belongs to one host, the **anchor**
 *   (`anchor()`, the oldest shard). Hits from players on other shards reach it with
 *   `RemoteActions`, exactly once.
 *
 * As with `ElasticSectors`, one node decides: the area's authority calls `update()` once per
 * epoch with the crowd size and the candidate hosts (players with good connections, in the
 * order your sortition ranks them), and publishes `toJSON()`; everyone else calls `load()`.
 *
 * @example
 * ```ts
 * const crowd = new CrowdShards({ perShard: 60 });
 * const { added, removed } = crowd.update(playersInArena.length, rankedCandidates); // authority, per epoch
 * publish(crowd.toJSON());
 * // everywhere:
 * const host = crowd.ownerOf(player.id);        // who simulates this player
 * const boss = crowd.anchor();                  // who simulates the boss
 * ```
 */
export class CrowdShards {
  private list: string[] = [];
  private readonly per: number;
  private readonly hyst: number;
  private readonly max: number;

  constructor(o: CrowdShardsOptions = {}) {
    this.per = Math.max(1, o.perShard ?? 60);
    this.hyst = Math.min(0.9, Math.max(0, o.hysteresis ?? 0.25));
    this.max = Math.max(1, o.maxShards ?? 64);
  }

  /** The shard host of each slot (the first one is the anchor). */
  get shards(): readonly string[] {
    return this.list;
  }

  /**
   * Recomputes how many hosts the crowd needs and which ones. Hosts already serving keep
   * their slot while they are still candidates; a host that is no longer a candidate is
   * replaced in its slot by the next candidate (in `candidates` order); when the crowd
   * shrinks, the last slots go. `overloaded` means the crowd needs more hosts than there are
   * candidates (or than `maxShards`).
   */
  update(players: number, candidates: readonly string[]): { added: string[]; removed: string[]; overloaded: boolean } {
    const ok = new Set(candidates);
    const before = new Set(this.list);
    const n = Number.isFinite(players) && players > 0 ? players : 0;
    // Grow at once to what the crowd needs; shrink only below the hysteresis line. (Computed,
    // not counted one by one: a crowd of 10⁹ used to take seconds.)
    let k = Math.max(1, this.list.length);
    const grow = Math.ceil(n / this.per);
    const shrinkLine = n / (this.per * (1 - this.hyst)) + 1;
    if (grow > k) k = grow;
    else if (k >= shrinkLine) k = Math.max(1, Math.ceil(shrinkLine) - 1);
    const need = k;
    k = Math.min(k, this.max, candidates.length);
    const spare = candidates.filter((c) => !before.has(c));
    // A host that left is replaced in its own slot: only its players move.
    const slots: (string | null)[] = this.list.map((h) => (ok.has(h) ? h : spare.shift() ?? null));
    // No replacement: the last slot's host fills the hole (that slot's players spread out).
    for (let i = 0; i < slots.length; i++) {
      while (slots[i] === null && slots.length > i) {
        const last = slots.pop()!;
        if (i < slots.length) slots[i] = last;
      }
    }
    const next = slots.filter((h): h is string => h !== null).slice(0, k);
    while (next.length < k && spare.length) next.push(spare.shift()!);
    this.list = next;
    const now = new Set(next);
    return { added: next.filter((h) => !before.has(h)), removed: [...before].filter((h) => !now.has(h)), overloaded: need > k };
  }

  /** The shard host that simulates `entity` (a player id, a pet…). */
  ownerOf(entity: string | number): string {
    return CrowdShards.ownerIn(this.list, entity);
  }

  /** The host for shared things: the boss, the gate, the scoreboard. */
  anchor(): string {
    const a = this.list[0];
    if (a === undefined) throw new Error('CrowdShards: no shards yet (call update or load)');
    return a;
  }

  /** The other shard hosts a host exchanges its players' deltas with. */
  peersOf(host: string): string[] {
    return this.list.filter((h) => h !== host);
  }

  /** Owner of `entity` in a layout (rendezvous hashing over its slots): handy to compare two layouts. */
  static ownerIn(shards: readonly string[], entity: string | number): string {
    if (!shards.length) throw new Error('CrowdShards: no shards');
    const id = String(entity);
    let best = 0, top = -1;
    for (let i = 0; i < shards.length; i++) {
      const s = score(id, i);
      if (s > top) {
        best = i;
        top = s;
      }
    }
    return shards[best]!;
  }

  /** Entities whose host changes from layout `before` to this one: `[entity, from, to]`, for handoffs. */
  moves(before: CrowdLayout, entities: Iterable<string | number>): [entity: string | number, from: string, to: string][] {
    const out: [string | number, string, string][] = [];
    if (!before.shards.length || !this.list.length) return out;
    for (const e of entities) {
      const from = CrowdShards.ownerIn(before.shards, e), to = this.ownerOf(e);
      if (from !== to) out.push([e, from, to]);
    }
    return out;
  }

  toJSON(): CrowdLayout {
    return { shards: [...this.list] };
  }

  load(layout: CrowdLayout): void {
    if (!Array.isArray(layout?.shards) || layout.shards.some((h) => typeof h !== 'string') || new Set(layout.shards).size !== layout.shards.length) {
      throw new Error('CrowdShards: bad layout');
    }
    this.list = layout.shards.slice(0, this.max);
  }
}
