// Mesh2Play — developed by Serot.Dev — MIT License
/** What survives a restart: the hub's state as text and back, and old receipts put away. */
import { MerkleTree, type Receipt } from '@mesh2play/proof';
import type { Economy } from '../economy';
import type { HubStatus } from '../options';
import { parseState, refill, stringifyState } from '../persist';
import type { RoomBook } from '../rooms';
import type { Hub } from './hub';

export function snapshots({
  accounts, keyOwner, reputation, saves, receipts, loot, offline, boards, friends, guilds, guildOf, flags, trusted, opinions, justice,
  revocations, archivedIds, given, ledger, shared, boxes, mailSeq, characters, offlineLen, status, publications, claims, staffLog, roomBook,
  scored, rep, economy, countMarks,
}: Hub) {
  /** Everything that must survive a restart (signalling and rate limits are ephemeral). */
  const persistent = () => ({
    accounts, keyOwner, reputation, saves, receipts, loot, offline, boards, friends, guilds, guildOf, flags,
    trusted, reports: opinions, said: justice.reports, verdicts: justice.verdicts, revocations, archivedIds, given, ledger: ledger.byPlayer, ledgerSeq: ledger.seq, archivedBefore: ledger.archivedBefore,
    shared, boxes, mailSeq: mailSeq.n, characters, offlineLen, status, publications: publications.list, claims, staffLog, rooms: roomBook.dump(),
  });
  /** Fills a hub just made with a snapshot of another. */
  const load = (saved: string) => {
    const s = parseState<ReturnType<typeof persistent> & { v: number; economy: Parameters<Economy['load']>[0] }>(saved);
    if (s.v !== 1) throw new Error('createHub: unknown snapshot version');
    const me = persistent();
    mailSeq.n = s.mailSeq ?? 0;
    for (const k of ['accounts', 'keyOwner', 'reputation', 'saves', 'receipts', 'loot', 'offline', 'boards', 'friends', 'guilds', 'guildOf', 'flags', 'trusted', 'reports', 'revocations', 'archivedIds', 'shared', 'boxes'] as const)
      refill(me[k] as Map<unknown, unknown>, s[k] as Map<unknown, unknown>);
    if (s.characters) refill(characters, s.characters); // older snapshots have none
    // (An erased account left an empty one before 0.5, which still counted as an account.)
    for (const [id, a] of accounts) if (a.banned && !a.guest && a.email === null && a.hash === null && a.googleSub === null && !a.keys.length) accounts.delete(id);
    // (A score signed for one of a player's devices used to be that device's, apart from the player's others.)
    for (const [name, b] of boards) for (const [key, score] of [...b]) {
      const player = keyOwner.get(key);
      if (player === undefined) continue;
      b.delete(key);
      const v = scored(name, b.get(player) ?? null, score);
      if (v !== null) b.set(player, v);
    }
    for (const g of s.given ?? []) given.add(g);
    if (s.offlineLen) refill(offlineLen, s.offlineLen);
    if (s.said) refill(justice.reports, s.said);
    if (s.verdicts) refill(justice.verdicts, s.verdicts);
    // (Reports used to take reputation with no proof: given back.)
    for (const [k, n] of opinions) if (n <= 0) {
      const node = k.slice(k.indexOf('|') + 1);
      if (n < 0) reputation.set(node, Math.min(10_000, rep(node) - n));
      opinions.delete(k);
    }
    for (const k of Object.keys(status) as (keyof HubStatus)[]) if (s.status?.[k] !== undefined) (status as unknown as Record<string, unknown>)[k] = s.status[k];
    if (s.publications) publications.list = s.publications;
    if (s.claims) refill(claims, s.claims);
    if (s.staffLog) staffLog.push(...s.staffLog);
    roomBook.load(s.rooms as Parameters<RoomBook['load']>[0]); // older snapshots have none
    refill(ledger.byPlayer, s.ledger);
    ledger.seq = s.ledgerSeq;
    ledger.archivedBefore = s.archivedBefore;
    economy.load(s.economy);
    countMarks();
  };

  /** The state as text, for `load`. */
  const snapshot = (): string => stringifyState({ v: 1, ...persistent(), economy: economy.dump() });

  /** Moves final receipts older than `before` (ms) out of memory. */
  const archive = async (before: number): Promise<{ count: number; root: string; ndjson: string; archivedBefore: number }> => {
    const rows: { seq: number; id: string; player: string; at: number; receipt: Receipt }[] = [];
    let maxSeq = ledger.archivedBefore;
    for (const [player, list] of ledger.byPlayer) {
      const keep = list.filter((l) => {
        if (l.at >= before) return true;
        rows.push({ seq: l.seq, id: l.id, player, at: l.at, receipt: receipts.get(l.id)!.r });
        archivedIds.add(l.id);
        receipts.delete(l.id);
        economy.forget(l.id);
        maxSeq = Math.max(maxSeq, l.seq + 1);
        return false;
      });
      if (keep.length) ledger.byPlayer.set(player, keep);
      else ledger.byPlayer.delete(player);
    }
    rows.sort((a, b) => a.seq - b.seq);
    ledger.archivedBefore = maxSeq;
    // Same leaves as `MerkleTree`: anyone can later prove a row belongs to this archive.
    const root = rows.length ? new MerkleTree(rows).root : '';
    return { count: rows.length, root, ndjson: rows.map((r) => JSON.stringify(r)).join('\n'), archivedBefore: maxSeq };
  };

  return { load, snapshot, archive };
}
