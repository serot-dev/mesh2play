// Mesh2Play — developed by Serot.Dev — MIT License
import { batchHeader, verifyValue, type Receipt, type ReceiptBatchHeader, type ReceiptSignature } from '@mesh2play/trust';

/** Options for `ReceiptBatcher`. */
export interface ReceiptBatcherOptions {
  /** Tribunal members (public keys). */
  members: string[];
  /** Flush when this many receipts are waiting (default 200, hub max 500). */
  maxSize?: number;
  /** …or when the oldest has waited this long, in ms (default 10 000). */
  maxWaitMs?: number;
}

/** A sealed batch collecting member signatures. */
export interface PendingBatch {
  receipts: Receipt[];
  header: ReceiptBatchHeader;
  signatures: ReceiptSignature[];
}

/**
 * Receipt aggregation inside a tribunal. Receipts produced by the sector
 * are queued; when the batch is full or old enough it is sealed, each
 * member signs the header once (`signBatch`) and, as soon as a majority
 * has signed, the batch is ready for `hub.submitBatch`. This turns
 * `N × members` signature checks on the hub into `members`.
 *
 * Every member runs the same deterministic simulation, so they produce the
 * same receipts in the same order and the same Merkle root.
 */
export class ReceiptBatcher {
  private queue: Receipt[] = [];
  private firstAt = -1;
  private readonly sealed = new Map<string, PendingBatch>();

  constructor(private readonly o: ReceiptBatcherOptions) {}

  add(r: Receipt, now: number): void {
    if (this.queue.length === 0) this.firstAt = now;
    this.queue.push(r);
  }

  get waiting(): number {
    return this.queue.length;
  }

  /** Seals the queue into a batch when it is due (or when `force`). */
  seal(now: number, force = false): PendingBatch | null {
    const full = this.queue.length >= (this.o.maxSize ?? 200);
    const old = this.queue.length > 0 && now - this.firstAt >= (this.o.maxWaitMs ?? 10_000);
    if (!this.queue.length || !(force || full || old)) return null;
    const receipts = this.queue.splice(0, Math.min(this.queue.length, this.o.maxSize ?? 200));
    this.firstAt = this.queue.length ? now : -1;
    const b: PendingBatch = { receipts, header: batchHeader(receipts), signatures: [] };
    this.sealed.set(b.header.root, b);
    // A batch that never gets its quorum (members gone) is not kept for ever: the oldest goes.
    if (this.sealed.size > 64) this.sealed.delete(this.sealed.keys().next().value!);
    return b;
  }

  /** Adds a member's signature (from gossip). Returns the batch once it has a quorum. */
  addSignature(root: string, sig: ReceiptSignature): (PendingBatch & { members: string[] }) | null {
    const b = this.sealed.get(root);
    if (!b || !this.o.members.includes(sig.node) || b.signatures.some((s) => s.node === sig.node)) return null;
    if (!verifyValue(sig.node, b.header, sig.sig)) return null;
    b.signatures.push(sig);
    if (b.signatures.length < Math.floor(new Set(this.o.members).size / 2) + 1) return null; // as `evaluateBatch` counts
    this.sealed.delete(root);
    return { ...b, members: this.o.members };
  }
}
