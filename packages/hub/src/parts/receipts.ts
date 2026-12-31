// Mesh2Play — developed by Serot.Dev — MIT License
/** Receipts (Proof-of-Play): sent, audited, kept once; and the ledger of each player. */
import { type Receipt, receiptId, evaluateReceipt, evaluateBatch } from '@mesh2play/proof';
import { z } from 'zod';
import { fail } from '../errors';
import type { ReceiptStatus, LedgerEntry } from '../types';
import { WITNESS_RULES } from '../witness';
import type { Hub } from './hub';
import type { State } from './state';

export type ReceiptsHelpers = ReturnType<typeof receiptsHelpers>;
export function receiptsHelpers({ ledger, now }: State) {
  const enter = (owner: string, id: string) => {
    const list = ledger.byPlayer.get(owner) ?? [];
    ledger.byPlayer.set(owner, list);
    list.push({ seq: ++ledger.seq, id, at: now() });
  };

  return { enter };
}

export function receiptsRoutes({
  o, holdMs, now, receipts, beneficiary, enter, economy, flag, scoreOf, Peer, decide, route, authed, body, witnessOf, known, qStr, eligibleKey, qInt,
  ledger, member, keyOwner, trusted, staff, log,
}: Hub): void {
  /** When what a receipt vouched for by players without standing gives is free: in steps, so an account has few of them. */
  const heldUntil = () => {
    const step = Math.max(1, Math.floor(holdMs / 24));
    return holdMs > 0 ? Math.ceil((now() + holdMs) / step) * step : 0;
  };
  function finalize(id: string, vouched = false) {
    const e = receipts.get(id)!;
    e.status = 'final';
    // Its beneficiary: an account, or one of its device keys (a player as the mesh knows it): the account's.
    const owner = beneficiary(e.r);
    enter(owner, id);
    economy.applyReceipt(id, owner === e.r.player ? e.r : { ...e.r, player: owner }, vouched ? heldUntil() : 0);
    try {
      o.hooks?.onReceiptFinal?.(e.r, id);
    } catch (err) {
      flag({ account: e.r.player, kind: 'hook_error', detail: String(err).slice(0, 200), at: now() });
    }
    scoreOf(id, owner, e.r);
  }

  const Sig = z.object({ node: Peer, sig: z.string().max(256) });
  /** Integers beyond ±(2^53−1) are rounded by JavaScript but exact in PHP: refuse them so every hub and client hashes the same bytes. */
  const safeNumbers = (v: unknown, depth = 0): boolean =>
    depth > 16 ? false
      : typeof v === 'number' ? Number.isFinite(v) && (!Number.isInteger(v) || Number.isSafeInteger(v))
      : Array.isArray(v) ? v.every((x) => safeNumbers(x, depth + 1))
      : v && typeof v === 'object' ? Object.values(v).every((x) => safeNumbers(x, depth + 1)) : true;
  const ReceiptSchema = z.object({
    kind: z.string().max(32), player: z.string().max(128), data: z.record(z.string(), z.unknown()).refine((d) => safeNumbers(d)),
    sector: z.number().int().safe(), tick: z.number().int().safe(), checkpoint: z.string().max(128), value: z.number().int().safe(),
  });

  const Witness = z.object({ draw: z.object({ thing: z.string().regex(WITNESS_RULES.thing), by: z.array(Peer).max(WITNESS_RULES.each), at: z.number().int().safe(), until: z.number().int().safe(), sig: z.string().max(256) }), node: Peer, sig: z.string().max(256) });

  /**
   * Keeps a receipt that was not rejected, and applies it if it is final. A rejected one leaves
   * nothing: anybody could fill the hub with them, or block the good submission of the same one.
   */
  const record = (id: string, r: Receipt, members: string[], { status, vouched }: ReturnType<typeof decide>): ReceiptStatus => {
    if (status !== 'rejected') receipts.set(id, { r, status, members, audits: 0, auditors: new Set() });
    if (status === 'final') finalize(id, vouched);
    return status;
  };

  route('POST', '/receipts', async (req) => {
    await authed(req);
    const { receipts: list } = await body(req, z.object({
      receipts: z.array(z.object({ receipt: ReceiptSchema, signatures: z.array(Sig).max(9), members: z.array(Peer).min(1).max(9), witness: Witness.optional() })).max(50),
    }), 256 * 1024);
    const witnesses = await Promise.all(list.map((x) => witnessOf(x.receipt, x.members, x.witness)));
    const results = list.map(({ receipt, signatures, members }, i) => {
      const id = receiptId(receipt);
      const existing = known(id);
      if (existing) return { id, status: existing.status };
      const ev = evaluateReceipt(receipt, signatures, members, {});
      return { id, status: record(id, receipt, members, decide(receipt, ev.status !== 'rejected', members, ev.signers, witnesses[i])) };
    });
    return { results };
  });

  route('POST', '/receipts/batch', async (req) => {
    await authed(req);
    const { receipts: list, signatures, members } = await body(req, z.object({
      receipts: z.array(ReceiptSchema).min(1).max(500), signatures: z.array(Sig).max(9), members: z.array(Peer).min(1).max(9),
    }), 512 * 1024);
    const ev = evaluateBatch(list, signatures, members, {});
    const results = list.map((receipt, i) => {
      const id = receiptId(receipt);
      const existing = known(id);
      if (existing) return { id, status: existing.status };
      return { id, status: record(id, receipt, members, decide(receipt, ev.statuses[i] !== 'rejected', members, ev.signers)) };
    });
    return { root: ev.root, results };
  });

  route('GET', '/ledger', async (req, url) => {
    const a = await authed(req);
    const player = qStr(url, 'player', 128) ?? a.id;
    // Another player's ledger shows everything they earned and bought: private unless the game opts in.
    // Judges and auditors (trusted keys or enough reputation) may read it: they rebuild a player's state from it.
    if (player !== a.id && !a.keys.includes(player) && !o.publicLedger && !a.keys.some(eligibleKey)) fail(403, 'forbidden');
    const after = Math.max(0, qInt(url, 'after', 0));
    const limit = Math.min(500, Math.max(1, qInt(url, 'limit', 100)));
    const list = ledger.byPlayer.get(player) ?? [];
    let lo = 0, hi = list.length; // first entry with seq > after
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid]!.seq > after) hi = mid;
      else lo = mid + 1;
    }
    const entries: LedgerEntry[] = list.slice(lo, lo + limit).map((l) => ({ seq: l.seq, id: l.id, receipt: receipts.get(l.id)!.r }));
    return { entries, cursor: entries.at(-1)?.seq ?? after, ...(ledger.archivedBefore ? { archivedBefore: ledger.archivedBefore } : {}) };
  });

  route('GET', '/receipts/:hash', async (req, _u, [id]) => {
    await authed(req);
    const e = known(id!) ?? fail(404, 'not_found');
    return { id, status: e!.status };
  });

  route('POST', '/audits', async (req) => {
    const a = await member(req);
    const { receiptId: id, computed } = await body(req, z.object({ receiptId: z.string().max(128), computed: z.string().max(128) }));
    const e = receipts.get(id) ?? fail(404, 'not_found');
    if (e!.members.some((m) => keyOwner.get(m) === a.id) || e!.r.player === a.id) fail(403, 'forbidden'); // no self-auditing
    // Auditors need standing too (or must be operator-trusted when trustedAuditorsOnly is set).
    if (!a.keys.some((k) => (o.trustedAuditorsOnly ? trusted.has(k) : eligibleKey(k)))) fail(403, 'forbidden');
    if (e!.status === 'pending_audit' && !e!.auditors.has(a.id)) {
      e!.auditors.add(a.id); // each account answers once
      const need = o.requiredAudits ?? 1;
      if (computed === e!.r.checkpoint) e!.audits++;
      else {
        e!.mismatches = (e!.mismatches ?? 0) + 1;
        flag({ account: a.id, kind: 'audit_mismatch', detail: id, at: now() });
      }
      // Each dissent must be outvoted: one hostile auditor delays a receipt, it cannot kill or pass it.
      const net = e!.audits - (e!.mismatches ?? 0);
      if (net >= need) finalize(id);
      else if (-net >= need + 1) {
        e!.status = 'disputed';
        flag({ account: e!.r.player, kind: 'disputed_receipt', detail: id, at: now() });
      }
    }
    return { id, status: e!.status };
  });

  route('POST', '/admin/resolve', async (req) => {
    const who = await staff(req, 'resolve');
    const b = await body(req, z.object({ receiptId: z.string().max(128), status: z.enum(['final', 'rejected']) }));
    const e = receipts.get(b.receiptId) ?? fail(404, 'not_found');
    if (e!.status === 'final' || e!.status === 'undone') fail(409, 'conflict');
    if (b.status === 'final') finalize(b.receiptId);
    else e!.status = 'rejected';
    log(who, 'resolve', b.receiptId, b.status);
    return { id: b.receiptId, status: e!.status };
  });
}
