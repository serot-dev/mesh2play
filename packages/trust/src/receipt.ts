// Mesh2Play — developed by Serot.Dev — MIT License
import { hashValue, signValue, verifyValue } from './crypto';
import { MerkleTree } from './merkle';

/**
 * Receipt of a value change (gold earned, item looted…).
 * Signed by tribunal members; the hub records it only with a quorum.
 */
export interface Receipt {
  /** Free kind: 'loot', 'gold', 'trade', 'exp'… */
  kind: string;
  /** Beneficiary player (public key or character id). */
  player: string;
  /** Change payload (free game data). */
  data: Record<string, unknown>;
  sector: number;
  tick: number;
  /** Checkpoint where it happened (allows auditing it later). */
  checkpoint: string;
  /**
   * Value of the change in your own scale (gold equivalent, rarity…). Decides
   * whether the receipt stays "pending audit" before becoming final.
   */
  value: number;
}

/** A tribunal member's signature on a receipt. */
export interface ReceiptSignature {
  node: string;
  sig: string;
}

/** At least one valid signature, whatever the policy says: `quorum: 0` used to accept unsigned receipts. */
const quorumOf = (members: readonly string[], policy: ReceiptPolicy) =>
  Math.max(1, Number.isFinite(policy.quorum) ? Math.ceil(policy.quorum!) : Math.floor(new Set(members).size / 2) + 1);

/** Id (hash) of a receipt. */
export const receiptId = (r: Receipt): string => hashValue(r);

/** Signs a receipt with a tribunal member key. */
export const signReceipt = (secretKey: string, node: string, r: Receipt): ReceiptSignature => ({
  node,
  sig: signValue(secretKey, r),
});

/** Status of a receipt in the hub. */
export type ReceiptStatus = 'rejected' | 'final' | 'pending_audit';

/** How many signatures a receipt needs, and from which value it is audited. */
export interface ReceiptPolicy {
  /** Minimum valid signatures (default: strict majority of the tribunal). */
  quorum?: number;
  /** From this value up, the receipt stays pending audit (not tradable). */
  auditAboveValue?: number;
}

/**
 * Decides whether a receipt is accepted.
 * - No quorum of valid member signatures → `rejected`.
 * - Quorum and low value → `final` immediately.
 * - Quorum and high value → `pending_audit` until an auditor confirms it.
 */
export function evaluateReceipt(
  r: Receipt,
  sigs: readonly ReceiptSignature[],
  members: readonly string[],
  policy: ReceiptPolicy = {},
): { status: ReceiptStatus; signers: string[] } {
  const allowed = new Set(members);
  const signers = [...new Set(sigs.filter((s) => allowed.has(s.node) && verifyValue(s.node, r, s.sig)).map((s) => s.node))];
  const quorum = quorumOf(members, policy);
  if (signers.length < quorum) return { status: 'rejected', signers };
  if (policy.auditAboveValue !== undefined && r.value >= policy.auditAboveValue) return { status: 'pending_audit', signers };
  return { status: 'final', signers };
}

/** What tribunal members sign for a batch: the Merkle root of its receipts. */
export interface ReceiptBatchHeader {
  t: 'mesh2play-batch';
  root: string;
  count: number;
}

/** Header of a batch (Merkle root over the receipts, in order). */
export function batchHeader(receipts: readonly Receipt[]): ReceiptBatchHeader {
  return { t: 'mesh2play-batch', root: new MerkleTree(receipts).root, count: receipts.length };
}

/** A member signs a whole batch once instead of every receipt. */
export const signBatch = (secretKey: string, node: string, receipts: readonly Receipt[]): ReceiptSignature => ({
  node,
  sig: signValue(secretKey, batchHeader(receipts)),
});

/**
 * Receipt aggregation: one quorum check for N receipts. A tribunal that
 * produces hundreds of receipts per minute sends them in one request with
 * `members.length` signatures, instead of `N × members.length` — the hub's
 * cost per receipt drops to one hash. Each receipt can later be proven part
 * of the signed batch with `MerkleTree.proof`.
 */
export function evaluateBatch(
  receipts: readonly Receipt[],
  sigs: readonly ReceiptSignature[],
  members: readonly string[],
  policy: ReceiptPolicy = {},
): { root: string; statuses: ReceiptStatus[]; signers: string[] } {
  const header = batchHeader(receipts);
  const allowed = new Set(members);
  const signers = [...new Set(sigs.filter((s) => allowed.has(s.node) && verifyValue(s.node, header, s.sig)).map((s) => s.node))];
  const quorum = quorumOf(members, policy);
  const statuses = receipts.map((r): ReceiptStatus =>
    signers.length < quorum ? 'rejected' : policy.auditAboveValue !== undefined && r.value >= policy.auditAboveValue ? 'pending_audit' : 'final',
  );
  return { root: header.root, statuses, signers };
}
