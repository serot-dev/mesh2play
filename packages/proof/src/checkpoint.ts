// Mesh2Play — developed by Serot.Dev — MIT License
import { hashValue, signValue, verifyValue } from './crypto';

/**
 * Fingerprint of a sector's state at a tick, chained to the previous one.
 * Tampering with the past breaks every later link.
 */
export interface Checkpoint {
  sector: number;
  tick: number;
  /** Hash (or Merkle root, see {@link snapshotMerkleRoot}) of the full state at that tick. */
  state: string;
  /** SHA-256 of the actions applied since the previous checkpoint. */
  inputs: string;
  /** Id of the previous checkpoint ('' for the first one). */
  prev: string;
}

/** Id (hash) of a checkpoint. */
export const checkpointId = (c: Checkpoint): string => hashValue(c);

/**
 * Chain of checkpoints of a sector.
 *
 * @example
 * ```ts
 * const chain = new CheckpointChain(sectorId);
 * chain.append(world.tick, world.snapshot(), inputsSinceLast);
 * CheckpointChain.verify(chain.items); // true
 * ```
 */
export class CheckpointChain {
  readonly items: Checkpoint[] = [];

  constructor(readonly sector: number) {}

  /** Last id of the chain ('' if empty). */
  get head(): string {
    const last = this.items.at(-1);
    return last ? checkpointId(last) : '';
  }

  /**
   * Appends a checkpoint from a state and actions.
   * @param state the snapshot (hashed with SHA-256) or an already computed root string.
   */
  append(tick: number, state: unknown, inputs: unknown[]): Checkpoint {
    const last = this.items.at(-1);
    if (last && tick <= last.tick) throw new Error('Checkpoint ticks must increase');
    const cp: Checkpoint = {
      sector: this.sector,
      tick,
      state: typeof state === 'string' ? state : hashValue(state),
      inputs: hashValue(inputs),
      prev: this.head,
    };
    this.items.push(cp);
    return cp;
  }

  /** Checks that a list of checkpoints is correctly chained. */
  static verify(items: readonly Checkpoint[]): boolean {
    let prev = items[0]?.prev ?? '';
    let tick = -Infinity;
    for (const c of items) {
      if (c.prev !== prev || c.tick <= tick) return false;
      prev = checkpointId(c);
      tick = c.tick;
    }
    return true;
  }
}

/** A checkpoint signed by a node (its vote). */
export interface SignedCheckpoint {
  checkpoint: Checkpoint;
  node: string;
  sig: string;
}

/** Signs a checkpoint with a node key. */
export const signCheckpoint = (secretKey: string, node: string, checkpoint: Checkpoint): SignedCheckpoint => ({
  checkpoint,
  node,
  sig: signValue(secretKey, checkpoint),
});

/** Checks the signature of a signed checkpoint. */
export const verifyCheckpoint = (s: SignedCheckpoint): boolean => verifyValue(s.node, s.checkpoint, s.sig);
