// Mesh2Play — developed by Serot.Dev — MIT License
import { concatBytes, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { canonicalJson } from '@mesh2play/core';
import { sha256 } from './crypto';

// Domain separation: a leaf can never be confused with an inner node.
const leafHash = (data: string) => sha256(concatBytes(Uint8Array.of(0x00), utf8ToBytes(data)));
const nodeHash = (l: string, r: string) => sha256(concatBytes(Uint8Array.of(0x01), hexToBytes(l), hexToBytes(r)));

/** One step of a Merkle proof. */
export interface MerkleStep {
  /** Sibling hash. */
  hash: string;
  /** `true` if the sibling is on the left. */
  left: boolean;
}

/**
 * Merkle tree over any list of serializable values.
 * Lets a phone check ONE entity of a sector with a tiny proof instead of
 * downloading and replaying the whole state.
 *
 * Odd nodes are promoted unchanged (no duplication, avoiding the classic
 * duplicate-leaf ambiguity).
 *
 * @example
 * ```ts
 * const tree = new MerkleTree(entities);
 * const proof = tree.proof(3);
 * verifyMerkleProof(tree.root, entities[3], proof); // true
 * ```
 */
export class MerkleTree {
  /** Levels from leaves (0) to root. */
  private levels: string[][];

  constructor(values: readonly unknown[]) {
    let level = values.map((v) => leafHash(canonicalJson(v)));
    this.levels = [level];
    while (level.length > 1) {
      const next: string[] = [];
      for (let i = 0; i < level.length; i += 2) next.push(i + 1 < level.length ? nodeHash(level[i]!, level[i + 1]!) : level[i]!);
      this.levels.push(next);
      level = next;
    }
  }

  /** Root hash ('' for an empty tree). */
  get root(): string {
    return this.levels.at(-1)![0] ?? '';
  }

  /** Number of leaves. */
  get size(): number {
    return this.levels[0]!.length;
  }

  /** Proof that the leaf at `index` belongs to the tree. */
  proof(index: number): MerkleStep[] {
    if (index < 0 || index >= this.size) throw new RangeError(`Leaf out of range: ${index}`);
    const out: MerkleStep[] = [];
    for (let l = 0; l < this.levels.length - 1; l++) {
      const level = this.levels[l]!;
      const sib = index ^ 1;
      if (sib < level.length) out.push({ hash: level[sib]!, left: sib < index });
      index >>= 1;
    }
    return out;
  }
}

/** Checks that `value` is in the tree with root `root`. */
export function verifyMerkleProof(root: string, value: unknown, proof: readonly MerkleStep[]): boolean {
  try {
    let h = leafHash(canonicalJson(value));
    for (const s of proof) h = s.left ? nodeHash(s.hash, h) : nodeHash(h, s.hash);
    return h === root;
  } catch {
    return false;
  }
}

/** Snapshot shape accepted by {@link snapshotLeaves} (e.g. an `@mesh2play/game` `WorldSnapshot`). */
export interface SnapshotLike {
  tick: number;
  components: Record<string, [number, unknown][]>;
}

/**
 * Turns a world snapshot into Merkle leaves: one leaf with the metadata
 * (tick, rng…) followed by one leaf per entity `[id, {component: data}]`, sorted by id.
 */
export function snapshotLeaves(snap: SnapshotLike): unknown[] {
  const byEntity = new Map<number, Record<string, unknown>>();
  for (const name of Object.keys(snap.components).sort()) {
    for (const [e, data] of snap.components[name]!) {
      const row = byEntity.get(e) ?? {};
      // defineProperty: a component called "__proto__" is a key like any other, not a prototype.
      Object.defineProperty(row, name, { value: data, enumerable: true, writable: true, configurable: true });
      byEntity.set(e, row);
    }
  }
  // Every other field (tick, rng, nextId…) goes into the metadata leaf.
  const meta: Record<string, unknown> = { ...(snap as SnapshotLike & Record<string, unknown>) };
  delete meta.components;
  return [meta, ...[...byEntity.entries()].sort((a, b) => a[0] - b[0])];
}

/** Merkle root of a world snapshot: use it as `Checkpoint.state`. */
export const snapshotMerkleRoot = (snap: SnapshotLike): string => new MerkleTree(snapshotLeaves(snap)).root;
