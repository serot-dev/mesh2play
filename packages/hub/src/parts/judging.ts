// Mesh2Play — developed by Serot.Dev — MIT License
/** Judging: who may sign a receipt, how much it is worth, and what is decided about it. */
import { type Receipt, evaluateReceipt } from '@mesh2play/proof';
import { z } from 'zod';
import { fail } from '../errors';
import type { WitnessDraw, ReceiptStatus } from '../types';
import { verifyDraw, WITNESS_RULES } from '../witness';
import type { Hub } from './hub';
import type { State } from './state';

/** Receipt kinds that change holdings (subject to judge rules and value floors). */
const ECONOMY_KINDS = new Set(['grant', 'consume', 'modify', 'transact']);
/** The `sector` of a receipt for a committee's gift: its `checkpoint` says which, and it is kept once, whoever signs it. */
const GIFT_SECTOR = -1;
/** Kinds of the ledger lines that say a receipt was undone, or given back: only the hub writes them. */
export const HUB_KINDS: ReadonlySet<string> = new Set(['undo', 'restore']);
/** What a player may sign for others an hour, in times what one may be given (`committeeValuePerHour`): a group of twenty that all win as much as they may. As the PHP hub. */
const SIGNS = 20;
/** Scores a player may be given an hour by players without standing, on the boards of `committeeBoards`. As the PHP hub. */
const SCORES = 100;
/** Who watched what a receipt gives, from outside its committee. */
export type Witnessed = { readonly account: string; readonly edge: boolean };

export function judgingHelpers({ o, keyOwner, isBanned, accounts, listed, now, flag, edgeKeys, beneficiary, hubPublic, eligibleKey }: State) {
  /** Why a set of members may not judge (null = fine). Beneficiaries never judge themselves. */
  function judgeProblem(members: string[], player: string | null): string | null {
    const owners = new Set<string>();
    for (const m of members) {
      const owner = keyOwner.get(m);
      if (!owner || isBanned(accounts.get(owner)!)) return 'unknown_member';
      if (owners.has(owner)) return 'same_account';
      owners.add(owner);
    }
    if (player !== null && owners.has(player)) return 'self_judging';
    return null;
  }
  const V = { currency: 1, item: 100, entitlementDay: 10, permanentEntitlement: 10_000, modify: 100, ...o.economyValues };
  /** Value an economy receipt really moves (declared value can only raise it). */
  function worth(r: Receipt): number {
    if (!ECONOMY_KINDS.has(r.kind)) return r.value;
    const d = r.data as Record<string, unknown>;
    let v = 0;
    const sum = (m: unknown) => {
      if (m && typeof m === 'object' && !Array.isArray(m)) for (const [c, n] of Object.entries(m)) if (typeof n === 'number') v += n * (V.currencies?.[c] ?? V.currency);
    };
    sum(d.add);
    if (r.kind !== 'consume' && Array.isArray(d.items)) v += d.items.length * V.item;
    if (d.entitle && typeof d.entitle === 'object') for (const n of Object.values(d.entitle)) v += n === 0 ? V.permanentEntitlement : (Number(n) || 0) * V.entitlementDay;
    if (r.kind === 'modify' && Array.isArray(d.items)) v += d.items.length * V.modify;
    if (Array.isArray(d.modify)) v += d.modify.length * V.modify;
    return Math.max(r.value, v);
  }
  /**
   * With receipts signed by players without standing, this hour: what each account was given
   * (`account|hour`), what it signed for others (`account|s|hour`), and whether the staff was told
   * that it was refused something (`account|f|hour`).
   */
  const vouched = new Map<string, number>();
  /** Gifts of committees given (`kind|checkpoint`): each once, for good. */
  const given = new Set<string>();
  /**
   * The account a player's key signs for when it vouches (a committee's receipt, a value it keeps):
   * one of its devices now (not one it retired), of an account that is no guest and not banned.
   */
  const voucher = (k: string) => {
    const acc = accounts.get(keyOwner.get(k) ?? '');
    return acc && !acc.guest && !isBanned(acc) && acc.keys.includes(k) ? acc : undefined;
  };
  /**
   * Signed by players without standing (a committee near a thing): by two accounts at least (a
   * guest's, a banned player's or a retired device's signature counts for none, nor that of one
   * that signed `SIGNS` times the limit this hour), and within what the player may be given an
   * hour; past it, the staff is told once. Counted when it is. They only give (`grant`) or note (a
   * quest step): never take, move or change what a player has, nor put a score on a leaderboard, but
   * on those of `committeeBoards` (`SCORES` an hour, counted apart from loot).
   */
  function vouch(r: Receipt, signers: readonly string[], witness?: Witnessed): boolean {
    // (An edge hub is the owner's own machine: what it saw has no limit.)
    const score = r.kind === 'score';
    const cap = witness?.edge ? Infinity : score ? SCORES : Math.max(o.committeeValuePerHour ?? 0, witness === undefined ? 0 : (o.witnessedValuePerHour ?? 0));
    if (!(cap > 0) || (r.kind !== 'grant' && ECONOMY_KINDS.has(r.kind)) || (score && !(typeof r.data.board === 'string' && listed(o.committeeBoards, r.data.board)))) return false;
    const by = new Set<string>();
    for (const k of signers) {
      const acc = voucher(k);
      if (acc) by.add(acc.id);
    }
    const player = accounts.has(r.player) ? r.player : keyOwner.get(r.player);
    // (A witness is one of the two: of a committee of two, when the other gets it.)
    if (by.size + (witness === undefined ? 0 : 1) < 2 || !by.size || !player) return false;
    if (cap === Infinity) return true;
    const hour = Math.floor(now() / 3_600_000), w = score ? 1 : worth(r);
    const key = (k: string) => `${score ? 'score:' : ''}${k}|${hour}`, used = (k: string) => vouched.get(key(k)) ?? 0, add = (k: string, n: number) => void vouched.set(key(k), used(k) + n);
    const may = (a: string) => used(`${a}|s`) + w <= cap * SIGNS;
    const signs = [...by].filter(may);
    if (used(player) + w > cap || signs.length + (witness === undefined ? 0 : 1) < 2 || !signs.length || (witness !== undefined && !may(witness.account))) {
      if (!used(`${player}|f`)) flag({ account: player, kind: 'gift_over_limit', detail: `${w} ${r.checkpoint}`.slice(0, 500), at: now() });
      add(`${player}|f`, 1);
      return false;
    }
    add(player, w);
    for (const a of [...signs, ...(witness === undefined ? [] : [witness.account])]) add(`${a}|s`, w);
    // Only this hour's counts are kept.
    for (const k of vouched.keys()) if (Number(k.slice(k.lastIndexOf('|') + 1)) < hour) vouched.delete(k);
    return true;
  }
  /**
   * The account of the witness that signed a receipt, if the hub drew it for that thing: no guest,
   * and none of the committee's nor the one that gets it (it is then as if it had not signed).
   */
  async function witnessOf(r: Receipt, members: readonly string[], w: { draw: WitnessDraw; node: string; sig: string } | undefined): Promise<Witnessed | undefined> {
    if (!w || (!((o.witnessedValuePerHour ?? 0) > 0) && !edgeKeys.has(w.node)) || !r.checkpoint.startsWith(`${w.draw.thing}|`) || !w.draw.by.includes(w.node)) return undefined;
    const acc = voucher(w.node);
    if (!acc || beneficiary(r) === acc.id || members.some((m) => keyOwner.get(m) === acc.id)) return undefined;
    if (!verifyDraw(await hubPublic, w.draw, w.draw.thing, now(), WITNESS_RULES.lateMs)) return undefined;
    return evaluateReceipt(r, [{ node: w.node, sig: w.sig }], [w.node], {}).signers.length ? { account: acc.id, edge: edgeKeys.has(w.node) } : undefined;
  }
  /** Final status of one receipt given the quorum result, and whether only players without standing vouch for it (`vouched`: what it gives is on hold; not with a witness). */
  function decide(r: Receipt, quorumOk: boolean, members: string[], signers: readonly string[] = [], witness?: Witnessed): { status: ReceiptStatus; vouched?: true } {
    const rejected = { status: 'rejected' as const };
    // (Only the hub writes that a receipt was undone, or given back.)
    if (HUB_KINDS.has(r.kind)) return rejected;
    // (Its beneficiary's account: one of its device keys is that account too.)
    if (!quorumOk || judgeProblem(members, accounts.has(r.player) ? r.player : (keyOwner.get(r.player) ?? null))) return rejected;
    // Nothing a guest earns is kept: its results never count (nor reach a leaderboard).
    if ((accounts.get(r.player) ?? accounts.get(keyOwner.get(r.player) ?? ''))?.guest) return rejected;
    // Value-moving receipts need judges with standing (fresh Sybil accounts cannot mint), or the
    // players of a committee within what a player may be given with them an hour (`committeeValuePerHour`).
    const standing = members.filter(eligibleKey).length >= Math.floor(members.length / 2) + 1;
    // A committee's gift is given once, to one player: another committee for the same thing (cut from
    // that one, or two players that agree) cannot give it to somebody else.
    const gift = !standing || r.sector === GIFT_SECTOR ? `${r.kind}|${r.checkpoint}` : undefined;
    if (gift !== undefined && given.has(gift)) return rejected;
    if (!standing && !vouch(r, signers, witness)) return rejected;
    if (gift !== undefined) given.add(gift);
    return { status: worth(r) >= (o.auditAboveValue ?? 1000) && !witness?.edge ? 'pending_audit' : 'final', ...(standing || witness !== undefined ? {} : { vouched: true as const }) };
  }

  return { given, voucher, witnessOf, decide };
}

export function judgingRoutes({ rep, eligibleKey, route, authed, staff, body, Peer, trusted, log }: Hub): void {
  const nodeView = (k: string) => ({ key: k, reputation: rep(k), canJudge: eligibleKey(k) });
  route('GET', '/nodes/:hash', async (req, _u, [k]) => {
    await authed(req);
    if (!/^[0-9a-f]{64}$/.test(k!)) fail(404, 'not_found'); // malformed id: no such node (as in PHP)
    return nodeView(k!);
  });

  route('POST', '/admin/trust', async (req) => {
    const who = await staff(req, 'trust');
    const b = await body(req, z.object({ key: Peer, trusted: z.boolean() }));
    if (b.trusted) trusted.add(b.key);
    else trusted.delete(b.key);
    log(who, 'trust', b.key, String(b.trusted));
    return { key: b.key, trusted: b.trusted };
  });
}
