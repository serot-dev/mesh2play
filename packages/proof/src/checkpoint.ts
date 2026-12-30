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
