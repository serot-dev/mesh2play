// Mesh2Play — developed by Serot.Dev — MIT License
import { Rng, canonicalJson, seedFrom } from '@mesh2play/core';
import { sha256 } from './crypto';

/**
 * Sealed loot: the random seed of a chest/boss/drop comes from the hub
 * (`POST /loot/reveal`, seed = HMAC(secret, account|boxId)) and is the same
 * every time it is asked for. Reloading, reconnecting or replaying the fight
 * gives the exact same drop — save-scumming is pointless.
 *
 * @example
 * ```ts
 * const { seed } = await hub.revealLoot(`boss:${bossId}:${killTick}`);
 * const rng = sealedRng(seed);
 * const item = rng.pick(table);
 * ```
 */
export function sealedRng(seed: string, ...label: (string | number)[]): Rng {
  if (!/^[0-9a-f]{64}$/.test(seed)) throw new Error('sealedRng: seed must be 64 hex chars');
  return new Rng(seedFrom('sealed', seed, ...label));
}

/** One entry of an attempt chain. */
export interface AttemptEntry {
  /** Position from 0. */
  i: number;
  /** Hash of the previous entry (or the checkpoint for i = 0). */
  prev: string;
  /** Game tick of the action. */
  tick: number;
  /** The action/input. */
  action: unknown;
  /** State hash after applying it (optional, makes audits faster). */
  state?: string;
}

/**
 * Hash-chained log of what a player does while solo or offline. Every
 * action is chained to the previous one, starting from the last confirmed
 * checkpoint. When the player reconnects, only the head hash is sent to the
 * hub (`POST /offline/sync`): if the same checkpoint ever produces two
 * different heads, the player replayed a session (e.g. retried a boss
 * until the drop was good, or restored a backup) and is flagged. The full
 * log can be replayed by a tribunal to validate the results.
 */
export class AttemptChain {
  private entries: AttemptEntry[] = [];
  private headHash: string;

  constructor(readonly checkpoint: string) {
    this.headHash = checkpoint;
  }

  /** Appends an action and returns the new head hash. */
  append(tick: number, action: unknown, state?: string): string {
    const last = this.entries[this.entries.length - 1];
    if (!Number.isSafeInteger(tick) || tick < 0) throw new Error('AttemptChain: a tick is a whole number ≥ 0');
    if (last && tick < last.tick) throw new Error('AttemptChain: ticks must not go back');
    const e: AttemptEntry = { i: this.entries.length, prev: this.headHash, tick, action, ...(state ? { state } : {}) };
    // Hash first: an action that cannot be hashed (NaN, a function) used to be stored anyway with
    // the head left behind, and the saved log could never be loaded again.
    const h = AttemptChain.hashEntry(e);
    this.entries.push(e);
    this.headHash = h;
    return h;
  }

  get head(): string {
    return this.headHash;
  }

  get length(): number {
    return this.entries.length;
  }

  /** Tick of the last entry (0 when empty). */
  get lastTick(): number {
    return this.entries[this.entries.length - 1]?.tick ?? 0;
  }

  /** Serializable log (store it locally: IndexedDB, file…). */
  toJSON(): { checkpoint: string; entries: AttemptEntry[] } {
    return { checkpoint: this.checkpoint, entries: this.entries.slice() };
  }

  /** What to send to the hub's `/offline/sync`. */
  syncRequest(): { checkpoint: string; head: string; length: number } {
    return { checkpoint: this.checkpoint, head: this.headHash, length: this.entries.length };
  }

  static hashEntry(e: AttemptEntry): string {
    return sha256(canonicalJson(e as never));
  }

  /** Restores and verifies a stored log. Throws if any link was altered. */
  static fromJSON(data: { checkpoint: string; entries: AttemptEntry[] }): AttemptChain {
    const c = new AttemptChain(data.checkpoint);
    for (const e of data.entries) {
      if (e.i !== c.entries.length || e.prev !== c.headHash) throw new Error(`AttemptChain: broken link at ${e.i}`);
      c.append(e.tick, e.action, e.state);
    }
    return c;
  }

  /** Verifies a log against an expected head (as reported to the hub). */
  static verify(data: { checkpoint: string; entries: AttemptEntry[] }, head: string): boolean {
    try {
      return AttemptChain.fromJSON(data).head === head;
    } catch {
      return false;
    }
  }
}
