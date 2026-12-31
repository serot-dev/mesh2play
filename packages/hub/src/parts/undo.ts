// Mesh2Play — developed by Serot.Dev — MIT License
/** Undoing final receipts with all they caused, and giving them back. */
import { canonicalJson } from '@mesh2play/core';
import { type Receipt, receiptId } from '@mesh2play/proof';
import { z } from 'zod';
import type { Applied } from '../economy';
import { fail } from '../errors';
import type { UndoReport, RestoreReport } from '../types';
import type { Hub } from './hub';
import { HUB_KINDS } from './judging';
import type { LeaderboardsHelpers } from './leaderboards';
import type { ReceiptsHelpers } from './receipts';
import type { StaffHelpers } from './staff';
import type { State } from './state';

export function undoHelpers({
  o, receipts, enter, economy, scored, boards, boardTop, flag, now, beneficiary, ledger, archivedIds, accounts, target, scoreOf, undoMs,
}: State & StaffHelpers & LeaderboardsHelpers & ReceiptsHelpers) {
  /** The hub's own ledger line: a receipt (`data.receipt`) was undone, or given back (`restore`); `tick`, how many times before. */
  const hubLine = (kind: string, id: string, player: string) => {
    for (let tick = 0; ; tick++) {
      const line: Receipt = { kind, player, data: { receipt: id }, sector: 0, tick, checkpoint: '', value: 0 }, lineId = receiptId(line);
      if (receipts.has(lineId)) continue;
      receipts.set(lineId, { r: line, status: 'final', members: [], audits: 0, auditors: new Set() });
      return enter(player, lineId);
    }
  };

  /**
   * Undoes final receipts, the newest first, with all they caused (`Economy.undoReceipt`), and
   * their scores. The ledger keeps them, and says they were undone. `preview`: nothing changes.
   */
  function undo(wanted: { id: string; account: string }[], out: UndoReport, take: boolean, preview: boolean) {
    economy.journaled(preview, (j) => {
      for (const { id, account } of wanted) if (!out.undone.some((x) => x.id === id)) economy.undoReceipt(id, account, take, out);
      // Leaderboards: each entry as if those scores had never been.
      const touched = new Set(out.undone.map(({ id }) => economy.history.get(id)?.board).filter((b) => b !== undefined).map((b) => canonicalJson([b.name, b.player])));
      if (touched.size) {
        const of = new Map<string, { id: string; e: Applied }[]>([...touched].map((k) => [k, []]));
        for (const [id, e] of economy.history) if (e.board) of.get(canonicalJson([e.board.name, e.board.player]))?.push({ id, e });
        for (const list of of.values()) {
          const { name, player } = list[0]!.e.board!;
          let v = list[0]!.e.board!.was;
          for (const { id, e } of list) {
            j?.touch(economy.history, id);
            e.board!.was = v;
            if (!e.done) v = scored(name, v, e.board!.score);
          }
          const b = boards.get(name) ?? new Map<string, number>();
          j?.touch(b, player);
          if (v === null) b.delete(player);
          else b.set(player, v);
          boardTop.delete(name);
          out.boards.push({ board: name, player, score: v });
        }
      }
    });
    if (preview) return;
    for (const { id, account } of out.undone) {
      const e = receipts.get(id);
      if (!e) continue;
      e.status = 'undone';
      hubLine('undo', id, account);
      try {
        o.hooks?.onReceiptUndone?.(e.r, id);
      } catch (err) {
        flag({ account, kind: 'hook_error', detail: String(err).slice(0, 200), at: now() });
      }
    }
  }

  /** Undone receipts, the oldest first: each gives again what it gave (`Economy.restoreReceipt`), score too, and says so in the ledger. Nothing changes if one of them is not for `who` to touch. */
  function restore(who: { all: boolean }, ids: readonly string[]): RestoreReport {
    const out: RestoreReport = { restored: [], skipped: [] };
    const wanted: { id: string; account: string; seq: number }[] = [];
    for (const id of new Set(ids)) {
      const e = receipts.get(id), account = e && beneficiary(e.r);
      const line = account === undefined ? undefined : ledger.byPlayer.get(account)?.find((l) => l.id === id);
      const reason = !e ? (archivedIds.has(id) ? 'too_old' : 'not_found') : e.status !== 'undone' || !line ? 'not_undone' : !accounts.has(account!) ? 'not_found' : undefined;
      if (reason) out.skipped.push({ id, reason });
      else {
        target(who, account!);
        wanted.push({ id, account: account!, seq: line!.seq });
      }
    }
    for (const { id, account } of wanted.sort((x, y) => x.seq - y.seq)) {
      const e = receipts.get(id)!;
      if (!economy.restoreReceipt(id, account === e.r.player ? e.r : { ...e.r, player: account })) {
        out.skipped.push({ id, reason: 'unavailable' });
        continue;
      }
      scoreOf(id, account, e.r);
      e.status = 'final';
      hubLine('restore', id, account);
      out.restored.push({ id, account });
      try {
        o.hooks?.onReceiptFinal?.(e.r, id);
      } catch (err) {
        flag({ account, kind: 'hook_error', detail: String(err).slice(0, 200), at: now() });
      }
    }
    return out;
  }

  /** The receipts to undo: those listed, or every one an account got since a time (a hundred, the newest first), and which cannot be. */
  const toUndo = (who: { all: boolean }, b: { receipts?: string[] | undefined; account?: string | undefined; since?: number | undefined }) => {
    const out: UndoReport = { undone: [], items: [], refunds: [], kept: [], money: [], boards: [], lost: [], skipped: [], more: false };
    const oldest = now() - undoMs;
    const wanted: { id: string; account: string; seq: number }[] = [];
    if (b.account !== undefined) {
      target(who, b.account);
      const list = (ledger.byPlayer.get(b.account) ?? []).filter((l) => l.at >= Math.max(b.since!, oldest) && receipts.get(l.id)!.status === 'final' && !HUB_KINDS.has(receipts.get(l.id)!.r.kind)).reverse();
      out.more = list.length > 100;
      wanted.push(...list.slice(0, 100).map((l) => ({ id: l.id, account: b.account!, seq: l.seq })));
    } else {
      for (const id of new Set(b.receipts)) {
        const e = receipts.get(id), account = e && beneficiary(e.r);
        const line = account === undefined ? undefined : ledger.byPlayer.get(account)?.find((l) => l.id === id);
        const reason = !e || HUB_KINDS.has(e.r.kind) ? (archivedIds.has(id) ? 'too_old' : 'not_found') : e.status === 'undone' ? 'undone' : e.status !== 'final' || !line ? 'not_final' : line.at < oldest ? 'too_old' : undefined;
        if (reason) {
          out.skipped.push({ id, reason });
          continue;
        }
        if (accounts.has(account!)) target(who, account!);
        wanted.push({ id, account: account!, seq: line!.seq });
      }
      wanted.sort((x, y) => y.seq - x.seq);
    }
    return { wanted, out };
  };

  return { undo, restore, toUndo };
}

export function undoRoutes({ route, staff, body, justice, toUndo, undo, log, restore }: Hub): void {
  /**
   * Undoes final receipts and all they caused: those listed, or every one an account got since a
   * time (a hundred at a time, the newest first). `preview` says what it would do; with `verdict`,
   * they are given back if that verdict is overturned.
   */
  route('POST', '/admin/undo', async (req) => {
    const who = await staff(req, 'undo');
    const b = await body(req, z.object({
      receipts: z.array(z.string().regex(/^[0-9a-f]{64}$/)).min(1).max(100).optional(), account: z.string().max(36).optional(), since: z.number().int().safe().min(0).optional(),
      take: z.boolean().optional(), preview: z.boolean().optional(), verdict: z.string().max(32).optional(),
    }));
    if ((b.receipts === undefined) === (b.account === undefined) || (b.account === undefined) !== (b.since === undefined)) fail(400, 'bad_request');
    const v = b.verdict === undefined ? undefined : justice.verdicts.get(b.verdict) ?? fail(404, 'not_found');
    if (v && v.status !== 'stands') fail(409, 'conflict');
    const { wanted, out } = toUndo(who, b);
    if (v && wanted.some((w) => w.account !== v.account)) fail(400, 'bad_request');
    undo(wanted, out, b.take === true, b.preview === true);
    if (v && !b.preview) v.undone.push(...out.undone.map((x) => x.id));
    if (!b.preview && out.undone.length) log(who, 'undo', b.account ?? out.undone[0]!.account, `${out.undone.length} receipts${b.take ? ', sold items too' : ''}`);
    return out;
  });

  /** Gives back what was undone by mistake: each receipt gives again what it gave, as if it came now. */
  route('POST', '/admin/restore', async (req) => {
    const who = await staff(req, 'undo');
    const b = await body(req, z.object({ receipts: z.array(z.string().regex(/^[0-9a-f]{64}$/)).min(1).max(100) }));
    const out = restore(who, b.receipts);
    if (out.restored.length) log(who, 'restore', out.restored[0]!.account, `${out.restored.length} receipts`);
    return out;
  });
}
