// Mesh2Play — developed by Serot.Dev — MIT License
/** Justice: reports, verdicts, appeals, and the signed list of who may not play. */
import { canonicalJson } from '@mesh2play/core';
import { verifyValue, signValue } from '@mesh2play/proof';
import { z } from 'zod';
import { fail } from '../errors';
import { JUSTICE_RULES, ownVerdict, banMark, type StoredVerdict, verdictView } from '../justice';
import { optionalText, cleanText, randomHex } from '../text';
import type { BanList, UndoReport, VerdictKind } from '../types';
import type { Hub } from './hub';
import type { StaffHelpers } from './staff';
import type { Account, State } from './state';

export function justiceHelpers({ hubSeed, now, accounts, isBanned, kick, status, wakeSome, log }: State & StaffHelpers) {
  // Who may not play, signed: players pass it on, so it reaches those who cannot ask the hub.
  // Marks, not keys: it tells nothing to whoever does not know a key already. `have`: the time
  // of the list the client has; the names are left out while they are the same.
  let bans: BanList & { since: number } | null = null, bansOld = false;
  const banList = async (have: number) => {
    const seed = await hubSeed, t = now();
    if (!bans || bansOld || t - bans.at >= JUSTICE_RULES.bansMs) {
      const list = [...accounts.values()].filter((a) => isBanned(a)).sort((x, y) => (y.bannedAt ?? 0) - (x.bannedAt ?? 0) || (x.id < y.id ? -1 : 1))
        .flatMap((a) => a.keys.map((k): [string, number] => [banMark(k), a.bannedUntil ?? 0])).slice(0, JUSTICE_RULES.bans).sort(([x], [y]) => (x < y ? -1 : 1));
      const at = Math.max(t, (bans?.at ?? 0) + 1), same = !!bans && canonicalJson(bans.bans) === canonicalJson(list);
      bans = { at, bans: list, sig: signValue(seed, { t: 'm2p.bans', at, bans: list }), since: same ? bans!.since : at };
      bansOld = false;
    }
    const { at, sig, since } = bans;
    return have >= since && have <= at ? { at, sig } : { at, bans: bans.bans, sig };
  };

  /** Bans an account (until a time, or until lifted) or lifts it. */
  const setBan = (who: { actor: string }, a: Account, banned: boolean, until = 0) => {
    a.banned = banned;
    if (banned && until) a.bannedUntil = until;
    else delete a.bannedUntil;
    if (banned) a.bannedAt = now();
    else delete a.bannedAt;
    if (banned) kick(a); // sessions, edge tickets and seats
    else a.sv++;
    bansOld = true;
    // Said in the status, so the players hear of it in seconds (and not from a list made this same millisecond).
    status.bans = Math.max(now(), (bans?.at ?? 0) + 1);
    status.rev++;
    wakeSome();
    log(who, banned ? 'ban' : 'unban', a.id, until ? String(until) : '');
  };

  return { banList, setBan };
}

export function justiceRoutes({
  accounts, keyOwner, route, member, body, eligibleKey, opinions, reputation, rep, justice, now, Peer, banList, qInt, staff, target, log, toUndo, undo,
  setBan, restore, isBanned,
}: Hub): void {
  /** The account a device key or an account id stands for. */
  const accountOf = (player: string): string | undefined => (accounts.has(player) ? player : keyOwner.get(player));

  // What is said of a player: `agree` gives reputation, from accounts with standing (it is conferred
  // from the operator's trusted nodes outward, one opinion per account and node). Anything against
  // it takes nothing: it is kept for the staff, who judge (`POST /v1/admin/verdict`).
  route('POST', '/reports', async (req) => {
    const a = await member(req);
    const { player, kind, detail } = await body(req, z.object({ player: z.string().max(64), kind: z.enum(['agree', 'fault', 'cheating', 'abuse', 'name', 'other']), detail: z.string().max(4000).optional() }));
    const said = optionalText(detail, JUSTICE_RULES.detail) ?? fail(400, 'bad_request');
    const about = accountOf(player);
    if (about === a.id) fail(403, 'forbidden'); // nobody rates themselves
    const standing = a.keys.some(eligibleKey);
    if (kind === 'agree') {
      if (!/^[0-9a-f]{64}$/.test(player)) fail(400, 'bad_request');
      const k = `${a.id}|${player}`, had = opinions.get(k) ?? 0;
      // Only what counts is kept: any account could otherwise write a row for each key it makes up.
      if (standing && about !== undefined) opinions.set(k, 1);
      else opinions.delete(k);
      const next = opinions.get(k) ?? 0;
      if (next !== had) reputation.set(player, Math.min(10_000, rep(player) - had + next));
      return { recorded: next === 1 };
    }
    if (about === undefined) return { recorded: false };
    justice.report({ by: a.id, account: about, kind, detail: said!, at: now(), standing });
    return { recorded: true };
  });

  // Appeals: signed with a device key of the account, as a banned player cannot sign in. It answers
  // with the verdicts about it and why; with `verdict` and `text`, that one is appealed first (once).
  route('POST', '/appeals', async (req) => {
    const b = await body(req, z.object({ key: Peer, at: z.number().int().safe(), sig: z.string().max(256), verdict: z.string().max(32).optional(), text: z.string().max(4000).optional() }));
    const text = b.text === undefined ? undefined : cleanText(b.text, JUSTICE_RULES.text) ?? fail(400, 'bad_request');
    if ((b.verdict === undefined) !== (text === undefined)) fail(400, 'bad_request');
    const signed = { t: 'm2p.appeal', at: b.at, verdict: b.verdict ?? '', text: b.text ?? '' };
    const id = keyOwner.get(b.key);
    if (!id || Math.abs(now() - b.at) > JUSTICE_RULES.signedMs || !verifyValue(b.key, signed, b.sig)) fail(401, 'unauthorized');
    if (b.verdict !== undefined) {
      const v = justice.verdicts.get(b.verdict);
      if (!v || v.account !== id) fail(404, 'not_found');
      if (v!.appeal || v!.status !== 'stands') fail(409, 'conflict');
      v!.appeal = { text: text!, at: now() };
    }
    return { verdicts: justice.list({ account: id! }).map(ownVerdict) };
  });
  route('GET', '/bans', async (_req, url) => banList(qInt(url, 'have', 0)));

  route('GET', '/admin/reports', async (req) => {
    await staff(req, 'judge');
    return { accounts: justice.open() };
  });

  /**
   * What the staff decides about an account: `clean` (its reports go), or what it did, which it
   * reads (`reason`). Its reports go too; one for cheating takes its keys' reputation. With `until`
   * it is banned (0: until lifted), with `undo` what it won is undone (`receipts`, or all `since`).
   */
  route('POST', '/admin/verdict', async (req) => {
    const who = await staff(req, 'judge');
    const b = await body(req, z.object({
      account: z.string().max(36), kind: z.enum(['clean', 'cheating', 'abuse', 'name', 'other']), reason: z.string().max(4000).optional(),
      until: z.number().int().safe().min(0).optional(), undo: z.object({ receipts: z.array(z.string().regex(/^[0-9a-f]{64}$/)).min(1).max(100).optional(), since: z.number().int().safe().min(0).optional() }).optional(),
    }));
    const a = target(who, b.account);
    if (b.kind === 'clean') {
      if (b.until !== undefined || b.undo) fail(400, 'bad_request');
      const closed = justice.close(a.id);
      log(who, 'verdict', a.id, 'clean');
      return { closed };
    }
    const reason = b.reason === undefined ? null : cleanText(b.reason, JUSTICE_RULES.detail);
    if (!reason || (b.until && b.until <= now()) || (b.undo && (b.undo.receipts === undefined) === (b.undo.since === undefined))) fail(400, 'bad_request');
    if (b.until !== undefined) await staff(req, 'ban');
    let report: UndoReport | undefined;
    if (b.undo) {
      await staff(req, 'undo');
      const { wanted, out } = toUndo(who, b.undo.receipts ? { receipts: b.undo.receipts } : { account: a.id, since: b.undo.since });
      if (wanted.some((w) => w.account !== a.id)) fail(400, 'bad_request');
      undo(wanted, out, false, false);
      report = out;
    }
    const points: [string, number][] = [];
    if (b.kind === 'cheating') for (const k of a.keys) {
      const was = rep(k);
      reputation.set(k, was - JUSTICE_RULES.points);
      points.push([k, JUSTICE_RULES.points]);
    }
    if (b.until !== undefined) setBan(who, a, true, b.until);
    const v: StoredVerdict = { id: randomHex(16), account: a.id, kind: b.kind as VerdictKind, reason: reason!, by: who.actor, at: now(), ...(b.until !== undefined ? { until: b.until } : {}), undone: report?.undone.map((x) => x.id) ?? [], status: 'stands', points };
    justice.judge(v);
    const closed = justice.close(a.id);
    log(who, 'verdict', a.id, `${b.kind}: ${reason}`);
    return { verdict: verdictView(v), closed, ...(report ? { undo: report } : {}) };
  });

  route('GET', '/admin/verdicts', async (req, url) => {
    await staff(req, 'judge');
    const account = url.searchParams.get('account');
    return { verdicts: justice.list({ ...(account ? { account } : {}), appealed: url.searchParams.get('appealed') === '1' }).map(verdictView) };
  });

  /**
   * Answers an appeal. Overturned (with no appeal too, if it was wrong): the ban is lifted, and its
   * reputation and what was undone are given back, a hundred receipts at a time (`more`: ask again).
   */
  route('POST', '/admin/appeal', async (req) => {
    const who = await staff(req, 'judge');
    const b = await body(req, z.object({ verdict: z.string().max(32), upheld: z.boolean(), text: z.string().max(4000).optional() }));
    const text = optionalText(b.text, JUSTICE_RULES.text) ?? fail(400, 'bad_request');
    const v = justice.verdicts.get(b.verdict) ?? fail(404, 'not_found');
    const a = target(who, v!.account), more = v!.status === 'overturned' && !b.upheld && v!.undone.length > 0;
    if (!more && (v!.answer || (b.upheld && !v!.appeal))) fail(409, 'conflict');
    // (The newest were undone first: they are the last to be given back.)
    const given = b.upheld ? { restored: [], skipped: [] } : restore(who, v!.undone.slice(-100));
    if (!b.upheld) v!.undone.splice(-100);
    if (!more) {
      v!.answer = { upheld: b.upheld, text: text!, by: who.actor, at: now() };
      if (!b.upheld) {
        v!.status = 'overturned';
        for (const [k, n] of v!.points) reputation.set(k, Math.min(10_000, rep(k) + n));
        // The ban goes, or lasts what the other verdicts that stand say.
        const until = justice.list({ account: a.id }).filter((x) => x.status === 'stands' && x.until !== undefined && (x.until === 0 || x.until > now())).map((x) => x.until || Infinity);
        if (v!.until !== undefined && isBanned(a)) setBan(who, a, until.length > 0, Number.isFinite(Math.max(...until)) ? Math.max(...until) : 0);
      }
      log(who, 'appeal', a.id, `${b.upheld ? 'upheld' : 'overturned'}: ${v!.id}`);
    }
    return { verdict: verdictView(v!), ...given, more: v!.status === 'overturned' && v!.undone.length > 0 };
  });
}
