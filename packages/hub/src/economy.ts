// Mesh2Play — developed by Serot.Dev — MIT License
import { canonicalJson } from '@mesh2play/core';
import type { Receipt } from '@mesh2play/proof';
import { refill } from './persist';
import type {
  AssetsView, Bundle, CatalogEntry, ContentEntry, ContentsView, HubErrorCode, ItemView, ListingView, OrderView, Price, Product, ShopEntry, TradeView, UndoReport,
} from './types';

/** Validation patterns shared with the PHP hub. */
export const ECONOMY_RULES = {
  currency: /^[a-z][a-z0-9_]{0,31}$/,
  kind: /^[\w.:-]{1,64}$/,
  uid: /^[\w.:-]{1,128}$/,
  maxAttrsBytes: 2048,
  slot: /^[\w.-]{1,32}$/,
  entitlement: /^[\w.-]{1,64}$/,
  maxEntries: 500,
  maxBundleItems: 50,
  /** Market ids: `global`, `desert`, `zone:3`… */
  market: /^[a-z0-9][a-z0-9_.:-]{0,31}$/,
  /** Auctions last 1 second to 14 days; the next bid is at least 5% (and 1) above the last. */
  auctionMinMs: 1000,
  auctionMaxMs: 14 * 86_400_000,
  bidStepBp: 500,
  /** Largest amount in one operation (grant, price, trade, product): keeps every sum exact. */
  maxAmount: 1_000_000_000_000,
  /** Largest balance (2^53 − 1): beyond it, operations are refused instead of losing precision. */
  maxBalance: Number.MAX_SAFE_INTEGER,
  /** Unpaid orders an account may open in a day. */
  maxPendingOrders: 50,
  /** Longest entitlement in one grant (100 years). */
  maxEntitlementDays: 36_500,
  /** Uid prefixes reserved for the hub (shop, orders, admin grants): receipts cannot use them. */
  reserved: /^(shop|order|admin|gift):/,
};

interface Item {
  uid: string;
  owner: string;
  kind: string;
  attrs: Record<string, unknown>;
  locked: string | null;
  /** On hold until then (ms): used as any other, but it goes to no other player yet. */
  until?: number;
  /**
   * The receipts it is there thanks to: the one that made it, and any that brought it back after it
   * was used up (dropped by one player, picked up by another), so undoing the first follows it.
   */
  src?: string[];
  /** Each time somebody paid for it since, in order. */
  sold?: Sale[];
}

/** An item paid for: by whom, to whom (`by` is paid), what the seller got, the market's fee, and what was bartered. `part`: of a deal with more in it. */
interface Sale {
  by: string;
  to: string;
  currency: Record<string, number>;
  fee?: Record<string, number>;
  items: string[];
  part?: true;
}
/** Receipts and sales an item remembers: past this many sales, it is whoever has it's for good. */
const MAX_SRC = 16, MAX_SALES = 32;

/** What a receipt changed, kept to undo it (`undoDays`). `was`: 0, it had none; null, for good. */
export interface Applied {
  account: string;
  at: number;
  add?: [string, number][];
  paid?: [string, number][];
  made?: string[];
  gone?: Item[];
  mod?: { uid: string; was: Record<string, unknown>; set: Record<string, unknown> }[];
  ent?: [id: string, days: number, was: number | null][];
  /** On a leaderboard: whose score, and the best (or the sum) before it. */
  board?: { name: string; player: string; score: number; was: number | null };
  /** Undone, an item of it stayed with whoever had paid for it: what its first seller lost for it (given back if the receipt is, `restoreReceipt`). */
  kept?: { uid: string; by: string; currency: Record<string, number>; items: Item[] }[];
  done?: true;
}

/** Undone steps, taken back in reverse: what `preview` shows, nothing of it kept. */
export class Journal {
  private readonly steps: (() => void)[] = [];
  /** Before `map`'s entry `key` changes, in any way. */
  touch<K, V>(map: Map<K, V>, key: K): void {
    const had = map.has(key), was = structuredClone(map.get(key));
    this.steps.push(() => void (had ? map.set(key, was as V) : map.delete(key)));
  }
  toggle<T>(set: Set<T>, value: T): void {
    const had = set.has(value);
    this.steps.push(() => void (had ? set.add(value) : set.delete(value)));
  }
  back(): void {
    for (const step of this.steps.splice(0).reverse()) step();
  }
}

/** Options for `Economy`. */
export interface EconomyOptions {
  catalog?: CatalogEntry[];
  /** Market fee in basis points, removed from the economy (default 0). */
  marketFeeBp?: number;
  /** Default lifetime of trade offers in ms (default 10 minutes). */
  tradeTtlMs?: number;
  /**
   * Most items one account may hold (default 100,000; 0 = no limit). Buying in the shop or
   * the market and accepting a trade past it fail with `limit_reached`; what a player earned
   * (receipts), was given by staff or paid for with real money is never refused.
   */
  maxItems?: number;
  /** Open trade offers one account may have sent at once (default 50; 0 = no limit): offers cannot be used to spam or flood. */
  maxOpenTrades?: number;
  /** Open market listings one account may have at once (default 500; 0 = no limit). */
  maxOpenListings?: number;
  /**
   * Rules per currency (any currency not listed: earnable and tradeable).
   * `earnable: false`: receipts can never add it, only the store, staff and exchanges
   * (gems bought with real money). `tradeable: false`: never moves between players
   * (trades, market prices, bids).
   */
  currencies?: Record<string, { earnable?: boolean; tradeable?: boolean }>;
  /** Exchanges the hub does at a fixed rate: `give` of `from` → `get` of `to` (100 silver → 1 gold). */
  exchange?: { from: string; to: string; give: number; get: number }[];
  /**
   * Markets (default: one `global` market, any currency, auctions allowed). Each may limit
   * its currencies, have its own fee and allow auctions or not: a global market, a market
   * per zone, a guild market…
   */
  markets?: Record<string, MarketRule>;
  /**
   * Your own rule for every economy action, called after the hub's own checks and before
   * anything changes. Return nothing to allow it, or an error code (`'wrong_zone'`,
   * `'level_too_low'`…) to refuse it with 409 and that code. It must be quick and must not
   * change anything itself.
   */
  policy?: (e: EconomyAction) => string | null | undefined | void;
  /** How long what a receipt changed is kept, to undo it, in ms (0: never). */
  undoMs?: number;
  now: () => number;
  uuid: () => string;
  fail: (status: number, code: HubErrorCode) => never;
  flag: (account: string, kind: string, detail: string) => void;
  accountExists: (id: string) => boolean;
}

/**
 * Categories are the start of a kind: `weapon` holds `weapon`, `weapon.sword` and
 * `weapon.bow.long`, so kinds named `category.type` give the shop and the market categories and
 * subcategories with no extra configuration.
 */
const inCategory = (kind: string, category?: string): boolean => !category || kind === category || kind.startsWith(`${category}.`);

/** A market's rules. Every field is optional. */
export interface MarketRule {
  /** Currencies prices may be in (default: any tradeable currency). */
  currencies?: string[];
  /** This market's fee in basis points (default: `marketFeeBp`). */
  feeBp?: number;
  /** Auctions allowed (default true). */
  auctions?: boolean;
  /** How much the next bid must beat the last, in basis points (default 500 = 5%; always at least 1). */
  bidStepBp?: number;
  /** Shortest and longest auction in ms (default 1 second and 14 days). */
  auctionMinMs?: number;
  auctionMaxMs?: number;
  /** Longest seller's note in characters (default 200; 0 = no notes). */
  noteMax?: number;
}

/** What `policy` is asked about. Fields that do not apply to an action are left out. */
export interface EconomyAction {
  action: 'shop' | 'list' | 'bid' | 'buy_listing' | 'offer' | 'accept' | 'exchange';
  account: string;
  /** The other account (trades). */
  to?: string;
  market?: string;
  /** The listing, trade or shop sku. */
  ref?: string;
  kind?: string;
  currency?: string;
  amount?: number;
  auction?: boolean;
  /** Trades: the kinds of every item that would move (both sides). */
  kinds?: string[];
  /** Trades: what each side gives. */
  give?: Bundle;
  get?: Bundle;
  /** Exchanges: the currency received. */
  into?: string;
}

/** A listing as stored (auction fields are 0 / null on a fixed-price listing). */
type Listing = Omit<ListingView, 'market' | 'note' | 'auction' | 'status'> & {
  status: ListingView['status'];
  created: number;
  market?: string;
  note?: string;
  ends: number;
  bid: number;
  bidder: string | null;
  buyout: number;
};

/**
 * Ownership of currencies and items, kept as current state (like a bank
 * balance) next to the append-only ledger (like the bank statement).
 * Every lookup is by key; nothing ever scans the ledger.
 *
 * All operations are all-or-nothing: checks first, then writes, with no
 * await in between, so concurrent requests cannot double-spend.
 */
export class Economy {
  private readonly balances = new Map<string, Map<string, number>>();
  private readonly items = new Map<string, Item>();
  private readonly byOwner = new Map<string, Set<string>>();
  private readonly trades = new Map<string, TradeView>();
  private readonly listings = new Map<string, Listing>();
  private readonly contentsOf = new Map<string, ContentsView>();
  private readonly entitlements = new Map<string, Map<string, number | null>>();
  private readonly orders = new Map<string, OrderView>();
  /** Money on hold: `[until, amount]` per account and currency, the first to be free first. */
  private readonly holds = new Map<string, Map<string, [number, number][]>>();
  /** What an account owes (it was undone after it was spent): taken from what it earns. */
  private readonly owed = new Map<string, Map<string, number>>();
  /** What each receipt changed, in order; and which one used up an item another receipt made. */
  private readonly applied = new Map<string, Applied>();
  private readonly used = new Map<string, string>();
  /** While something is undone: what to put back if it was only a preview. */
  private journal: Journal | undefined;
  /** Open offers/listings only, so sweeps and searches never scan history. */
  private readonly openTrades = new Set<string>();
  private readonly openListings = new Set<string>();
  /** Open auctions, so ending them never scans every listing. Rebuilt on load. */
  private readonly openAuctions = new Set<string>();
  /** When the next open auction ends: sweeps only look at auctions once one is due. */
  private auctionDue = Infinity;

  constructor(private readonly o: EconomyOptions) {
    // A broken economy configuration fails at start, not in the middle of a trade.
    for (const r of o.exchange ?? []) {
      if (!ECONOMY_RULES.currency.test(r.from) || !ECONOMY_RULES.currency.test(r.to) || r.from === r.to
        || ![r.give, r.get].every((n) => Number.isSafeInteger(n) && n > 0 && n <= ECONOMY_RULES.maxAmount)) throw new Error(`Invalid exchange ${JSON.stringify(r)}`);
    }
    // Rates that make money from nothing (a → b → a back with more) would be an endless money tap.
    const cur = [...new Set((o.exchange ?? []).flatMap((r) => [r.from, r.to]))];
    const best = cur.map((a) => cur.map((b): number => (a === b ? 1 : 0)));
    for (const r of o.exchange ?? []) {
      const [x, y] = [cur.indexOf(r.from), cur.indexOf(r.to)];
      best[x]![y] = Math.max(best[x]![y]!, r.get / r.give);
    }
    for (let k = 0; k < cur.length; k++) for (let x = 0; x < cur.length; x++) for (let y = 0; y < cur.length; y++) {
      best[x]![y] = Math.max(best[x]![y]!, best[x]![k]! * best[k]![y]!);
    }
    for (let x = 0; x < cur.length; x++) if (best[x]![x]! > 1 + 1e-9) throw new Error(`Exchange rates make ${cur[x]} from nothing: following them in a circle ends with more than it started with`);
    for (const [id, m] of Object.entries(o.markets ?? {})) {
      const int = (v: number | undefined, max: number) => v === undefined || (Number.isSafeInteger(v) && v >= 0 && v <= max);
      if (!ECONOMY_RULES.market.test(id) || !int(m.feeBp, 10_000) || !int(m.bidStepBp, 1_000_000) || !int(m.auctionMinMs, ECONOMY_RULES.auctionMaxMs * 100)
        || !int(m.auctionMaxMs, ECONOMY_RULES.auctionMaxMs * 100) || !int(m.noteMax, 2000)) throw new Error(`Invalid market "${id}"`);
    }
  }

  private currencyRule(c: string): { earnable: boolean; tradeable: boolean } {
    const r = this.o.currencies && Object.hasOwn(this.o.currencies, c) ? this.o.currencies[c]! : {};
    return { earnable: r.earnable !== false, tradeable: r.tradeable !== false };
  }

  private kindsOf(uids: string[]): string[] {
    return uids.map((u) => this.items.get(u)?.kind).filter((k): k is string => k !== undefined);
  }

  /** Your `policy`, if any: a refusal becomes a 409 with your code. */
  private ask(e: EconomyAction): void {
    const r = this.o.policy?.(e);
    if (typeof r === 'string' && r) this.o.fail(409, /^[a-z][a-z0-9_]{0,31}$/.test(r) ? (r as never) : 'forbidden');
  }

  private marketRule(id: string): MarketRule | undefined {
    const m = this.o.markets ?? { global: {} };
    return Object.hasOwn(m, id) ? m[id] : undefined;
  }

  /** What the game needs to show money and markets: currency rules, exchanges, markets. */
  config() {
    return { currencies: this.o.currencies ?? {}, exchange: this.o.exchange ?? [], markets: this.o.markets ?? { global: {} }, marketFeeBp: this.o.marketFeeBp ?? 0 };
  }

  /** Everything that must survive a restart (see `hub.snapshot()`). */
  dump() {
    const { balances, items, byOwner, trades, listings, contentsOf, entitlements, orders, openTrades, openListings, holds, owed, applied, used } = this;
    return { balances, items, byOwner, trades, listings, contentsOf, entitlements, orders, openTrades, openListings, holds, owed, applied, used };
  }

  /** Loads what `dump()` produced (after `parseState`). */
  load(d: Partial<ReturnType<Economy['dump']>>): void {
    const me = this.dump();
    for (const k of Object.keys(me) as (keyof typeof me)[]) refill(me[k] as Map<unknown, unknown>, d[k] as Map<unknown, unknown> | undefined);
    this.openAuctions.clear();
    for (const id of this.openListings) if (this.listings.get(id)?.ends) this.openAuctions.add(id);
    this.auctionDue = [...this.openAuctions].reduce((m, id) => Math.min(m, this.listings.get(id)!.ends), Infinity);
  }

  // ------------------------------------------------------------- helpers

  balance(account: string, name: string): number {
    return this.balances.get(account)?.get(name) ?? 0;
  }

  private add(account: string, name: string, amount: number): void {
    this.journal?.touch(this.balances, account);
    const m = this.balances.get(account) ?? new Map<string, number>();
    m.set(name, (m.get(name) ?? 0) + amount);
    this.balances.set(account, m);
  }

  /** How much of a currency is on hold: spent as any other, but it goes to no other player yet. */
  private held(account: string, name: string): number {
    const t = this.o.now();
    return (this.holds.get(account)?.get(name) ?? []).reduce((n, [until, x]) => (until > t ? n + x : n), 0);
  }

  private hold(account: string, name: string, amount: number, until: number): void {
    if (!amount || until <= this.o.now()) return;
    this.journal?.touch(this.holds, account);
    const m = this.holds.get(account) ?? new Map<string, [number, number][]>();
    const list = (m.get(name) ?? []).filter(([u]) => u > this.o.now());
    const same = list.find(([u]) => u === until);
    if (same) same[1] += amount;
    else list.push([until, amount]);
    m.set(name, list.sort((a, b) => a[0] - b[0]));
    this.holds.set(account, m);
  }

  /** Takes `amount` off what is on hold, the first to be free first. Returns until when the last of it was (0: none). */
  private unhold(account: string, name: string, amount: number): number {
    const m = this.holds.get(account);
    if (!m?.has(name) || amount <= 0) return 0;
    this.journal?.touch(this.holds, account);
    let until = 0;
    const t = this.o.now(), rest: [number, number][] = [];
    for (const [u, n] of m.get(name)!) {
      if (u <= t) continue;
      const k = Math.min(n, amount);
      if (k) until = Math.max(until, u);
      amount -= k;
      if (n > k) rest.push([u, n - k]);
    }
    if (rest.length) m.set(name, rest);
    else m.delete(name);
    if (!m.size) this.holds.delete(account);
    return until;
  }

  /** Spends (checked before): what is free first. Returns until when what it bought stays on hold (0: it does not). */
  private pay(account: string, name: string, amount: number): number {
    this.add(account, name, -amount);
    return this.unhold(account, name, this.held(account, name) - this.balance(account, name));
  }

  /** What an account earns, is paid by another or gets back from a trade or a bid: what it owes first. */
  private earn(account: string, name: string, amount: number, until = 0): void {
    const m = this.owed.get(account), due = Math.min(amount, m?.get(name) ?? 0);
    if (m && due) {
      this.journal?.touch(this.owed, account);
      m.set(name, m.get(name)! - due);
      if (!m.get(name)) m.delete(name);
      if (!m.size) this.owed.delete(account);
    }
    this.add(account, name, amount - due);
    this.hold(account, name, amount - due, until);
  }

  private setOwner(it: Item, owner: string): void {
    this.byOwner.get(it.owner)?.delete(it.uid);
    it.owner = owner;
    const s = this.byOwner.get(owner) ?? new Set<string>();
    s.add(it.uid);
    this.byOwner.set(owner, s);
  }

  /** Refuses a purchase or trade that would take `account` past `maxItems`. */
  private room(account: string, incoming: number, outgoing = 0): void {
    const max = this.o.maxItems ?? 100_000;
    if (max > 0 && incoming > outgoing && (this.byOwner.get(account)?.size ?? 0) + incoming - outgoing > max) this.o.fail(409, 'limit_reached');
  }

  private create(owner: string, uid: string, kind: string, attrs: Record<string, unknown>, more: Pick<Item, 'until' | 'src' | 'sold'> = {}): Item {
    const it: Item = { uid, owner, kind, attrs, locked: null, ...(more.until && more.until > this.o.now() ? { until: more.until } : {}), ...(more.src !== undefined ? { src: more.src } : {}), ...(more.sold ? { sold: more.sold } : {}) };
    this.journal?.touch(this.items, uid);
    this.journal?.touch(this.byOwner, owner);
    this.items.set(uid, it);
    const s = this.byOwner.get(owner) ?? new Set<string>();
    s.add(uid);
    this.byOwner.set(owner, s);
    return it;
  }

  private destroy(it: Item): void {
    this.journal?.touch(this.items, it.uid);
    this.journal?.touch(this.byOwner, it.owner);
    this.journal?.touch(this.contentsOf, it.uid);
    this.items.delete(it.uid);
    this.byOwner.get(it.owner)?.delete(it.uid);
    this.contentsOf.delete(it.uid);
  }

  private itemView(it: Item): ItemView {
    return { uid: it.uid, owner: it.owner, kind: it.kind, attrs: it.attrs, locked: it.locked, ...(it.until && it.until > this.o.now() ? { until: it.until } : {}) };
  }

  /** An item `account` can move right now (owned, not locked, not a furnished container, not on hold). */
  private movable(account: string, uid: string): Item {
    const it = this.items.get(uid);
    if (!it || it.owner !== account) this.o.fail(404, 'not_found');
    if (it!.locked || this.hasContents(uid)) this.o.fail(409, 'item_locked');
    if (it!.until && it!.until > this.o.now()) this.o.fail(409, 'on_hold');
    return it!;
  }

  private hasContents(uid: string): boolean {
    return (this.contentsOf.get(uid)?.entries.length ?? 0) > 0;
  }

  /** Extends (or creates) an entitlement; 0 days = permanent. */
  private entitle(account: string, id: string, days: number): void {
    const m = this.entitlements.get(account) ?? new Map<string, number | null>();
    const cur = m.get(id);
    if (days === 0 || cur === null) m.set(id, null);
    else m.set(id, Math.min(Math.max(cur ?? 0, this.o.now()) + days * 86_400_000, 8_640_000_000_000_000)); // max Date
    this.entitlements.set(account, m);
  }

  /** Validates a grant (receipt data, product or admin grant). Returns null if invalid. */
  private parseGrant(d: unknown, uidPrefix: string): { add: [string, number][]; items: { uid: string; kind: string; attrs: Record<string, unknown> }[]; entitle: [string, number][] } | null {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
    const g = d as { add?: unknown; items?: unknown; entitle?: unknown };
    const add = this.amounts(g.add);
    const entitle = this.amounts(g.entitle, ECONOMY_RULES.entitlement, ECONOMY_RULES.maxEntitlementDays);
    const list = g.items === undefined ? [] : Array.isArray(g.items) ? g.items : null;
    if (!add || !entitle || !list) return null;
    const items: { uid: string; kind: string; attrs: Record<string, unknown> }[] = [];
    for (const [i, raw] of list.entries()) {
      const x = (raw ?? {}) as { uid?: unknown; kind?: unknown; attrs?: unknown };
      if (x.uid !== undefined && typeof x.uid === 'string' && ECONOMY_RULES.reserved.test(x.uid)) return null;
      const uid = x.uid === undefined ? `${uidPrefix}:${i}` : x.uid;
      const attrs = x.attrs === undefined ? {} : x.attrs;
      if (typeof uid !== 'string' || !ECONOMY_RULES.uid.test(uid) || typeof x.kind !== 'string' || !ECONOMY_RULES.kind.test(x.kind)
        || !attrs || typeof attrs !== 'object' || Array.isArray(attrs) || JSON.stringify(attrs).length > ECONOMY_RULES.maxAttrsBytes) return null;
      items.push({ uid, kind: x.kind, attrs: attrs as Record<string, unknown> });
    }
    return { add, items, entitle };
  }

  private amounts(v: unknown, key: RegExp = ECONOMY_RULES.currency, max = ECONOMY_RULES.maxAmount): [string, number][] | null {
    if (v === undefined) return [];
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    const e = Object.entries(v as Record<string, unknown>);
    return e.length <= 32 && e.every(([k, n]) => key.test(k) && Number.isSafeInteger(n) && (n as number) >= 0 && (n as number) <= max) ? (e as [string, number][]) : null;
  }

  /** Whether crediting these amounts keeps every balance exact. */
  private fits(account: string, add: [string, number][]): boolean {
    return add.every(([c, n]) => this.balance(account, c) + n <= ECONOMY_RULES.maxBalance);
  }

  /** `amount × bp / 10000`, rounded down, exact for any safe amount. */
  static fee(amount: number, bp: number): number {
    return Math.floor(amount / 10_000) * bp + Math.floor(((amount % 10_000) * bp) / 10_000);
  }

  /**
   * Applies a validated grant; fails (returns the duplicate uid) without changes if an item uid
   * exists. `src`: the receipt it comes from (what the account owes is taken first), on hold `until`.
   */
  private applyGrant(account: string, g: NonNullable<ReturnType<Economy['parseGrant']>>, from?: { src: string; until: number; gone?: Item[] }): string | null {
    if (!this.fits(account, g.add)) return 'overflow';
    const seen = new Set<string>();
    for (const it of g.items) {
      if (this.items.has(it.uid) || seen.has(it.uid)) return it.uid;
      seen.add(it.uid);
    }
    for (const [c, n] of g.add) if (from) this.earn(account, c, n, from.until);
    else this.add(account, c, n);
    for (const it of g.items) {
      // Used up before, and here again (dropped, and picked up): the same item, with all that happened to it.
      const was = from && (from.gone?.find((x) => x.uid === it.uid) ?? this.applied.get(this.used.get(it.uid) ?? '')?.gone?.find((x) => x.uid === it.uid));
      const src = from && (this.o.undoMs ?? 0) > 0 ? [...(was?.src ?? []), from.src] : undefined;
      this.create(account, it.uid, it.kind, it.attrs, { ...(from ? { until: from.until } : {}), ...(src ? { src: src.length > MAX_SRC ? [src[0]!, ...src.slice(1 - MAX_SRC)] : src } : {}), ...(was?.sold ? { sold: was.sold } : {}) });
    }
    for (const [id, days] of g.entitle) this.entitle(account, id, days);
    return null;
  }

  /** Whether it has these amounts; `free`: to give another player, so none of it on hold. */
  private checkFunds(account: string, currency: Record<string, number> | undefined, free = false): void {
    for (const [c, n] of Object.entries(currency ?? {})) {
      if (this.balance(account, c) < n) this.o.fail(409, 'insufficient');
      if (free && this.balance(account, c) - this.held(account, c) < n) this.o.fail(409, 'on_hold');
    }
  }

  /** When closed trades and listings were last pruned. */
  private prunedAt = 0;

  /** Expires old trade offers (refunding escrow). Called before every economy request. */
  sweep(): void {
    const t = this.o.now();
    // Closed trades and listings are kept 30 days, then dropped: a hub running for years would
    // otherwise keep every sale it ever made in memory and in its snapshot (the PHP hub does the same).
    if (t - this.prunedAt > 3_600_000) {
      this.prunedAt = t;
      const old = t - 30 * 86_400_000;
      for (const [id, tr] of this.trades) if (tr.status !== 'open' && tr.expires < old) this.trades.delete(id);
      for (const [id, l] of this.listings) if (l.status !== 'open' && (l.ends || l.created) < old) this.listings.delete(id);
      // What receipts changed, past what can be undone; and what is no longer on hold.
      for (const [id, u] of this.applied) {
        if (u.at >= t - (this.o.undoMs ?? 0)) break;
        if (!u.kept) this.forget(id); // (undone: what its seller lost may still be given back)
      }
      for (const [account, m] of this.holds) {
        for (const [c, list] of m) if (list.every(([until]) => until <= t)) m.delete(c);
        if (!m.size) this.holds.delete(account);
      }
    }
    for (const id of this.openTrades) {
      const tr = this.trades.get(id)!;
      if (tr.expires < t) {
        this.release(tr);
        tr.status = 'expired';
        this.openTrades.delete(id);
      }
    }
    if (t >= this.auctionDue) {
      let next = Infinity;
      for (const id of this.openAuctions) {
        const l = this.listings.get(id)!;
        if (l.ends <= t) this.settle(l);
        else next = Math.min(next, l.ends);
      }
      this.auctionDue = next;
    }
  }

  // ------------------------------------------------------------ receipts

  /**
   * Applies a final receipt. Conventions (other kinds only go to the ledger):
   * - `grant`:    `data.add` `{ gold: 120 }`, `data.items` `[{ uid?, kind, attrs? }]`, `data.entitle` `{ vip: 30 }`
   * - `consume`:  `data.remove` `{ gold: 50 }` and/or `data.items` `['uid', …]`
   * - `modify`:   `data.items` `[{ uid, attrs: { level: 2, broken: null } }]` (merge; null deletes)
   * - `transact`: any mix in ONE atomic step — `remove`, `destroy` (uids), `modify`, `add`, `items`, `entitle`
   *   (crafting, paid upgrades, NPC trades: nothing is created unless everything is paid)
   * All are all-or-nothing. `player` is the account (the hub gives it the account of a device key). Item uids default to `<receiptId>:<index>`.
   * `until`: what it gives is on hold until then.
   */
  applyReceipt(id: string, r: Receipt, until = 0): void {
    if (!['grant', 'consume', 'modify', 'transact'].includes(r.kind)) return;
    if (!this.o.accountExists(r.player)) return this.o.flag(r.player, 'economy_unknown_player', id);
    const problem = this.transact(r.player, id, this.planOf(r), until);
    if (problem) this.o.flag(r.player, problem, id);
  }

  private planOf(r: Receipt) {
    const d = (r.data ?? {}) as Record<string, unknown>;
    return {
      remove: r.kind === 'consume' || r.kind === 'transact' ? d.remove : undefined,
      destroy: r.kind === 'consume' ? d.items : r.kind === 'transact' ? d.destroy : undefined,
      modify: r.kind === 'modify' ? d.items : r.kind === 'transact' ? d.modify : undefined,
      grant: r.kind === 'grant' || r.kind === 'transact' ? { add: d.add, items: d.items, entitle: d.entitle } : undefined,
    };
  }

  /** Validates everything first, then applies; returns a flag name if nothing was applied. */
  private transact(player: string, id: string, p: { remove?: unknown; destroy?: unknown; modify?: unknown; grant?: { add?: unknown; items?: unknown; entitle?: unknown } }, until = 0, again = false): string | null {
    const remove = this.amounts(p.remove);
    // A uid listed twice counts once (as in PHP): destroying it the second time threw halfway through,
    // after the currencies were taken and before the grant, leaving the account half-changed.
    const destroy = p.destroy === undefined ? [] : Array.isArray(p.destroy) && p.destroy.every((u) => typeof u === 'string') ? [...new Set(p.destroy as string[])] : null;
    const mods = p.modify === undefined ? [] : Array.isArray(p.modify) ? p.modify : null;
    const g = p.grant ? this.parseGrant(Object.fromEntries(Object.entries(p.grant).filter(([, v]) => v !== undefined)), id) : { add: [], items: [], entitle: [] };
    if (!remove || !destroy || !mods || !g) return 'economy_bad_receipt';
    // (Given back after it was undone: an item somebody has by now stays there.)
    if (again) g.items = g.items.filter((it) => !this.items.has(it.uid) || destroy.includes(it.uid));
    // Feasibility: currencies, items to destroy (owned, free, not holding anything), items to modify.
    if (!remove.every(([c, n]) => this.balance(player, c) >= n)) return 'economy_insufficient';
    for (const u of destroy) {
      const it = this.items.get(u);
      if (!it || it.owner !== player || it.locked || this.hasContents(u)) return 'economy_item_unavailable';
    }
    const changes: [Item, Record<string, unknown>][] = [];
    for (const raw of mods) {
      const x = (raw ?? {}) as { uid?: unknown; attrs?: unknown };
      if (!x.attrs || typeof x.attrs !== 'object' || Array.isArray(x.attrs)) return 'economy_bad_receipt';
      const it = typeof x.uid === 'string' ? this.items.get(x.uid) : undefined;
      // Items in a trade or on the market cannot change (the other side agreed to what they saw).
      if (!it || it.owner !== player || destroy.includes(it.uid) || (it.locked && !it.locked.startsWith('in:'))) return 'economy_item_unavailable';
      const next: Record<string, unknown> = { ...it.attrs };
      for (const [k, v] of Object.entries(x.attrs as Record<string, unknown>)) {
        if (v === null) delete next[k];
        else next[k] = v;
      }
      if (JSON.stringify(next).length > ECONOMY_RULES.maxAttrsBytes) return 'economy_bad_receipt';
      changes.push([it, next]);
    }
    const seen = new Set<string>();
    for (const it of g.items) {
      if ((this.items.has(it.uid) && !destroy.includes(it.uid)) || seen.has(it.uid)) return 'economy_duplicate_item';
      seen.add(it.uid);
    }
    if (!this.fits(player, g.add)) return 'economy_overflow';
    if (g.add.some(([c]) => !this.currencyRule(c).earnable)) return 'economy_not_earnable';
    // Apply: pay first, then create. What comes of something on hold is on hold as long.
    const gone = destroy.map((u) => this.items.get(u)!);
    for (const [c, n] of remove) until = Math.max(until, this.pay(player, c, n));
    for (const it of gone) {
      until = Math.max(until, it.until ?? 0);
      this.destroy(it);
    }
    const mod: NonNullable<Applied['mod']> = [];
    for (const [it, next] of changes) {
      const keys = [...new Set([...Object.keys(it.attrs), ...Object.keys(next)])].filter((k) => canonicalJson(it.attrs[k] ?? null) !== canonicalJson(next[k] ?? null));
      const only = (a: Record<string, unknown>) => Object.fromEntries(keys.filter((k) => a[k] !== undefined).map((k) => [k, a[k]]));
      mod.push({ uid: it.uid, was: only(it.attrs), set: only(next) });
      it.attrs = next;
    }
    const had = this.entitlements.get(player);
    const ent = g.entitle.map(([e, days]): [string, number, number | null] => [e, days, had?.get(e) === undefined ? 0 : had.get(e)!]);
    this.applyGrant(player, g, { src: id, until, gone });
    const some = <T>(k: string, list: T[]) => (list.length ? { [k]: list } : {});
    this.note(id, player, { ...some('add', g.add.filter(([, n]) => n)), ...some('paid', remove.filter(([, n]) => n)), ...some('made', g.items.map((x) => x.uid)), ...some('gone', gone), ...some('mod', mod), ...some('ent', ent) });
    if ((this.o.undoMs ?? 0) > 0) for (const it of gone) if (it.src !== undefined) this.used.set(it.uid, id);
    return null;
  }

  /** Keeps what a receipt changed (or more of it), to undo it. */
  note(id: string, account: string, what: Omit<Applied, 'account' | 'at' | 'done'>): void {
    if (!((this.o.undoMs ?? 0) > 0) || !Object.keys(what).length) return;
    const had = this.applied.get(id);
    this.applied.set(id, { ...(had ?? { account, at: this.o.now() }), ...what });
  }

  // --------------------------------------------------------------- undoing

  /**
   * Undoes what a receipt changed. What it gave is taken back, wherever it went since: given away,
   * dropped and picked up, or sold. A sale is undone too, each one since, the last first: the buyer
   * has its money back, from whoever was paid (and the market's fee). If any of them no longer has
   * it, whoever paid keeps the item and the first seller loses what it was paid (`take`: the item is
   * taken all the same, and the buyers get back what there is). Money that is no longer there is
   * owed, and taken from what the account earns next: nothing is ever made from nothing. What it
   * took is given back, and what was made with it is undone too. False when it was undone already.
   */
  undoReceipt(id: string, account: string, take: boolean, out: UndoReport): boolean {
    const u = this.applied.get(id);
    if (u?.done) return false;
    if (u) {
      this.journal?.touch(this.applied, id);
      u.done = true;
    }
    for (const uid of [...(u?.made ?? [])].reverse()) this.takeBack(id, uid, take, out);
    for (const m of [...(u?.mod ?? [])].reverse()) {
      const it = this.items.get(m.uid);
      if (!it || it.owner !== u!.account) {
        out.lost.push(m.uid);
        continue;
      }
      if (it.locked && !it.locked.startsWith('in:')) this.detach(it);
      this.journal?.touch(this.items, it.uid);
      const attrs = { ...it.attrs };
      for (const k of new Set([...Object.keys(m.was), ...Object.keys(m.set)])) {
        if (canonicalJson(attrs[k] ?? null) !== canonicalJson(m.set[k] ?? null)) continue; // changed again since
        if (m.was[k] === undefined) delete attrs[k];
        else attrs[k] = m.was[k];
      }
      it.attrs = attrs;
    }
    for (const g of u?.gone ?? []) {
      if (this.items.has(g.uid)) out.lost.push(g.uid);
      else this.create(u!.account, g.uid, g.kind, g.attrs, g);
      if (this.used.get(g.uid) === id) {
        this.journal?.touch(this.used, g.uid);
        this.used.delete(g.uid);
      }
    }
    for (const [c, n] of u?.paid ?? []) this.add(u!.account, c, Math.min(n, ECONOMY_RULES.maxBalance - this.balance(u!.account, c)));
    for (const [c, n] of u?.add ?? []) this.charge(u!.account, c, n, out);
    for (const [e, days, was] of [...(u?.ent ?? [])].reverse()) this.disentitle(u!.account, e, days, was);
    out.undone.push({ id, account: u?.account ?? account });
    return true;
  }

  /** Drops what is kept to undo a receipt. */
  forget(id: string): void {
    for (const it of this.applied.get(id)?.gone ?? []) if (this.used.get(it.uid) === id) this.used.delete(it.uid);
    this.applied.delete(id);
  }

  /**
   * Gives back what was undone by mistake: the receipt gives again what it gave, as if it came now
   * (an item of it that somebody has by then stays there), and a seller that lost what it was paid
   * for an item that stayed with its buyer has it again. What is owed is paid first. False, and
   * nothing changes, if what it took (which undoing it gave back) is no longer there.
   */
  restoreReceipt(id: string, r: Receipt): boolean {
    const was = this.applied.get(id);
    this.applied.delete(id);
    if (['grant', 'consume', 'modify', 'transact'].includes(r.kind) && this.transact(r.player, id, this.planOf(r), 0, true)) {
      if (was) this.applied.set(id, was);
      return false;
    }
    for (const k of was?.kept ?? []) {
      for (const [c, n] of Object.entries(k.currency)) this.earn(k.by, c, Math.min(n, ECONOMY_RULES.maxBalance - this.balance(k.by, c)));
      for (const it of k.items) if (!this.items.has(it.uid)) this.create(k.by, it.uid, it.kind, it.attrs, it);
    }
    return true;
  }

  /** Runs `fn` with every change to be put back after it (a preview), or kept. */
  journaled<T>(preview: boolean, fn: (j: Journal | undefined) => T): T {
    if (!preview) return fn(undefined);
    const j = (this.journal = new Journal());
    try {
      return fn(j);
    } finally {
      this.journal = undefined;
      j.back();
    }
  }

  /** What was applied, in order (a leaderboard's scores among it). */
  get history(): Map<string, Applied> {
    return this.applied;
  }

  private takeBack(id: string, uid: string, take: boolean, out: UndoReport): void {
    let it = this.items.get(uid);
    if (!it) {
      // Used up by another receipt (a craft): undone with it, unless whoever used it had paid for it and cannot be paid back.
      const by = this.used.get(uid), g = by === undefined ? undefined : this.applied.get(by)?.gone?.find((x) => x.uid === uid);
      if (!g?.src?.includes(id)) return void out.lost.push(uid);
      if (g.sold && !take && !this.canUnsell(g.sold)) return this.keepSold(id, g, g.owner, out);
      this.undoReceipt(by!, g.owner, take, out);
      it = this.items.get(uid);
    }
    // (Gone, or another of the same name, made since.)
    if (!it?.src?.includes(id)) return void out.lost.push(uid);
    if (it.sold && !take && !this.canUnsell(it.sold)) {
      this.journal?.touch(this.items, uid);
      this.keepSold(id, it, it.owner, out);
      delete it.src;
      delete it.sold;
      return;
    }
    out.items.push({ uid, kind: it.kind, owner: it.owner });
    this.detach(it);
    this.destroy(it);
    for (const sale of [...(it.sold ?? [])].reverse()) this.unsell(sale, out);
  }

  /** Whether every one of these sales can be undone whole, the last first: whoever was paid still has it all. */
  private canUnsell(sales: readonly Sale[]): boolean {
    const now = new Map<string, number>(), moved = new Set<string>();
    const has = (a: string, c: string) => now.get(`${a}|${c}`) ?? this.balance(a, c);
    for (const { by, to, currency, fee, items, part } of [...sales].reverse()) {
      if (part) return false;
      for (const [c, n] of Object.entries(currency)) {
        const left = has(by, c) - n;
        if (left < 0) return false;
        now.set(`${by}|${c}`, left);
        const back = has(to, c) + n + (fee?.[c] ?? 0);
        if (back > ECONOMY_RULES.maxBalance) return false;
        now.set(`${to}|${c}`, back);
      }
      for (const x of items) {
        const j = this.items.get(x);
        if (!j || j.owner !== by || j.sold || moved.has(x)) return false;
        moved.add(x);
      }
    }
    return true;
  }

  /** What was paid goes back to whoever paid, as far as whoever got it still has it; the market's fee too, if all of it does. */
  private unsell({ by, to, currency, fee, items }: Sale, out: UndoReport): void {
    for (const [c, n] of Object.entries(currency)) {
      const amount = Math.min(n, this.balance(by, c)), back = amount === n ? (fee?.[c] ?? 0) : 0;
      if (this.balance(to, c) + amount + back > ECONOMY_RULES.maxBalance) continue;
      this.unhold(by, c, amount);
      this.add(by, c, -amount);
      this.add(to, c, amount + back);
      if (amount + back) out.refunds.push({ from: by, to, currency: c, amount, fee: back });
    }
    for (const x of items) {
      const j = this.items.get(x);
      if (!j || j.owner !== by || j.sold) continue;
      this.detach(j);
      this.journal?.touch(this.items, x);
      this.journal?.touch(this.byOwner, by);
      this.journal?.touch(this.byOwner, to);
      this.setOwner(j, to);
    }
  }

  /** An item somebody paid for stays with whoever has it: its first seller loses what it got for it instead. */
  private keepSold(id: string, it: Item, owner: string, out: UndoReport): void {
    const { by, currency, items } = it.sold![0]!;
    out.kept.push({ uid: it.uid, kind: it.kind, owner, seller: by, paid: { currency, items } });
    for (const [c, n] of Object.entries(currency)) this.charge(by, c, n, out);
    const kept = { uid: it.uid, by, currency, items: [] as Item[] }, u = this.applied.get(id);
    if (u) (u.kept ??= []).push(kept);
    for (const x of items) {
      const j = this.items.get(x);
      if (!j || j.owner !== by || j.sold) continue;
      out.items.push({ uid: x, kind: j.kind, owner: by });
      kept.items.push({ ...j, locked: null });
      this.detach(j);
      this.destroy(j);
    }
  }

  /** Takes an amount from an account: what it has, and the rest it owes. */
  private charge(account: string, name: string, amount: number, out: UndoReport): void {
    const taken = Math.min(amount, this.balance(account, name)), due = amount - taken;
    this.unhold(account, name, taken);
    this.add(account, name, -taken);
    if (due) {
      this.journal?.touch(this.owed, account);
      const m = this.owed.get(account) ?? new Map<string, number>();
      m.set(name, Math.min(ECONOMY_RULES.maxBalance, (m.get(name) ?? 0) + due));
      this.owed.set(account, m);
    }
    this.took(out, account, name, taken, due);
  }

  private took(out: UndoReport, account: string, currency: string, taken: number, owed: number): void {
    const row = out.money.find((x) => x.account === account && x.currency === currency);
    if (!row) return void out.money.push({ account, currency, taken, owed });
    row.taken += taken;
    row.owed += owed;
  }

  private disentitle(account: string, id: string, days: number, was: number | null): void {
    const m = this.entitlements.get(account);
    if (!m || !m.has(id) || was === null) return;
    this.journal?.touch(this.entitlements, account);
    const cur = m.get(id)!;
    // For good only thanks to this one: as before it. Else its days less.
    const next = cur === null ? (days === 0 ? was : null) : cur - days * 86_400_000;
    if (next !== null && next <= this.o.now()) m.delete(id);
    else m.set(id, next);
  }

  /** Out of whatever holds it: a trade (cancelled), the market (cancelled, the bid given back), a container. What it contains is out of it too. */
  private detach(it: Item): void {
    const [where, ref] = it.locked ? [it.locked.slice(0, it.locked.indexOf(':')), it.locked.slice(it.locked.indexOf(':') + 1)] : ['', ''];
    if (where === 'trade') {
      const tr = this.trades.get(ref);
      if (tr?.status === 'open') {
        for (const u of tr.give.items ?? []) this.journal?.touch(this.items, u);
        this.journal?.touch(this.trades, ref);
        this.journal?.toggle(this.openTrades, ref);
        this.release(tr);
        tr.status = 'cancelled';
        this.openTrades.delete(ref);
      }
    } else if (where === 'market') {
      const l = this.listings.get(ref);
      if (l?.status === 'open') {
        this.journal?.touch(this.listings, ref);
        this.journal?.toggle(this.openListings, ref);
        this.journal?.toggle(this.openAuctions, ref);
        if (l.bidder) this.earn(l.bidder, l.price.currency, l.bid);
        l.status = 'cancelled';
        this.openListings.delete(ref);
        this.openAuctions.delete(ref);
      }
    } else if (where === 'in') {
      const c = this.contentsOf.get(ref);
      if (c) {
        this.journal?.touch(this.contentsOf, ref);
        this.contentsOf.set(ref, { ...c, version: c.version + 1, entries: c.entries.filter((e) => e.uid !== it.uid) });
      }
    }
    this.journal?.touch(this.items, it.uid);
    it.locked = null;
    for (const e of this.contentsOf.get(it.uid)?.entries ?? []) {
      const inside = this.items.get(e.uid);
      if (inside?.locked !== `in:${it.uid}`) continue;
      this.journal?.touch(this.items, e.uid);
      inside.locked = null;
    }
  }

  /** Remembers that something made by a receipt was paid for. `given`: how many things went for that price (each its part of it). */
  private markSold(it: Item, by: string, to: string, paid: Bundle, given: number, fee?: Record<string, number>): void {
    const items = paid.items ?? [], currency = Object.entries(paid.currency ?? {});
    if (it.src === undefined || (!items.length && !currency.length)) return;
    if ((it.sold?.length ?? 0) >= MAX_SALES) {
      delete it.src;
      delete it.sold;
      return;
    }
    const share = Object.fromEntries(currency.map(([c, n]): [string, number] => [c, Math.floor(n / given)]).filter(([, n]) => n));
    it.sold = [...(it.sold ?? []), { by, to, currency: share, items: given === 1 ? [...items] : [], ...(fee ? { fee } : {}), ...(given > 1 ? { part: true as const } : {}) }];
  }

  /** Admin compensation / support grant (logged as a flag for traceability). */
  adminGrant(account: string, data: unknown): AssetsView {
    if (!this.o.accountExists(account)) this.o.fail(404, 'not_found');
    this.give(account, data, 'admin');
    this.o.flag(account, 'admin_grant', JSON.stringify(data).slice(0, 500));
    return this.assets(account);
  }

  /** How many items it has. */
  itemsOf(account: string): number {
    return this.byOwner.get(account)?.size ?? 0;
  }

  /** Gives an account what the operator decided (support, or a publication's gift). `why`: how its items' uids begin. */
  give(account: string, data: unknown, why: string): void {
    const g = this.parseGrant(data, `${why}:${this.o.uuid()}`) ?? this.o.fail(400, 'bad_request');
    if (this.applyGrant(account, g)) this.o.fail(409, 'conflict');
  }

  /** Whether that can be given to many: it is something, and no item says its uid (each player gets its own). */
  mayGive(data: unknown): boolean {
    const g = this.parseGrant(data, 'gift:0');
    return !!g && g.add.length + g.items.length + g.entitle.length > 0 && g.items.every((x) => x.uid.startsWith('gift:0:'));
  }

  // -------------------------------------------------------------- reading

  assets(account: string, page: { after?: string; limit?: number } = {}): AssetsView {
    const balances: Record<string, number> = {};
    for (const [k, v] of [...(this.balances.get(account) ?? new Map<string, number>())].sort(([a], [b]) => (a < b ? -1 : 1))) if (v > 0) balances[k] = v;
    const limit = Math.min(1000, Math.max(1, page.limit ?? 1000));
    const uids = [...(this.byOwner.get(account) ?? [])].sort().filter((u) => !page.after || u > page.after);
    const items = uids.slice(0, limit).map((u) => this.itemView(this.items.get(u)!));
    const next = uids.length > limit ? items[items.length - 1]!.uid : null;
    const entitlements: Record<string, number | null> = {};
    const t = this.o.now();
    for (const [k, v] of [...(this.entitlements.get(account) ?? new Map<string, number | null>())].sort(([a], [b]) => (a < b ? -1 : 1))) {
      if (v === null || v > t) entitlements[k] = v;
    }
    const held: Record<string, { amount: number; until: number }> = {}, owed: Record<string, number> = {};
    for (const c of [...(this.holds.get(account)?.keys() ?? [])].sort()) {
      const amount = this.held(account, c);
      if (amount) held[c] = { amount, until: Math.max(...this.holds.get(account)!.get(c)!.map(([u]) => u)) };
    }
    for (const [c, n] of [...(this.owed.get(account) ?? new Map<string, number>())].sort(([a], [b]) => (a < b ? -1 : 1))) owed[c] = n;
    return { account, next, balances, items, entitlements, ...(Object.keys(held).length ? { held } : {}), ...(Object.keys(owed).length ? { owed } : {}) };
  }

  // ----------------------------------------------------------------- shop

  /** The shop, optionally one category (`weapon` = every `weapon.*` kind) or one currency. */
  shop(q: { category?: string; currency?: string } = {}): ShopEntry[] {
    return (this.o.catalog ?? [])
      .filter((e) => inCategory(e.kind, q.category) && (!q.currency || e.price.currency === q.currency))
      .map((e) => ({ ...e, available: !e.unique || !this.items.has(`shop:${e.sku}`) }));
  }

  buy(account: string, sku: string): ItemView {
    const e = (this.o.catalog ?? []).find((c) => c.sku === sku) ?? this.o.fail(404, 'not_found');
    if (e.unique && this.items.has(`shop:${e.sku}`)) this.o.fail(409, 'sold_out');
    this.checkFunds(account, { [e.price.currency]: e.price.amount });
    this.room(account, 1);
    this.ask({ action: 'shop', account, ref: sku, kind: e.kind, currency: e.price.currency, amount: e.price.amount });
    const until = this.pay(account, e.price.currency, e.price.amount);
    return this.itemView(this.create(account, e.unique ? `shop:${e.sku}` : `shop:${e.sku}:${this.o.uuid()}`, e.kind, e.attrs ?? {}, { until }));
  }

  // --------------------------------------------------------------- trades

  private validBundle(b: Bundle): void {
    const items = b.items ?? [];
    if (items.length > ECONOMY_RULES.maxBundleItems || new Set(items).size !== items.length) this.o.fail(400, 'bad_request');
    for (const [c, n] of Object.entries(b.currency ?? {})) {
      if (!ECONOMY_RULES.currency.test(c) || !Number.isSafeInteger(n) || n <= 0 || n > ECONOMY_RULES.maxAmount) this.o.fail(400, 'bad_request');
    }
  }

  /** `blocked(from, to)`: either side blocked the other (the offer then looks like one to an unknown account). */
  offer(from: string, to: string, give: Bundle, get: Bundle, ttlMs?: number, blocked?: (from: string, to: string) => boolean): TradeView {
    this.validBundle(give);
    this.validBundle(get);
    for (const c of [...Object.keys(give.currency ?? {}), ...Object.keys(get.currency ?? {})]) if (!this.currencyRule(c).tradeable) this.o.fail(409, 'not_accepted');
    const empty = (b: Bundle) => !(b.items ?? []).length && !Object.keys(b.currency ?? {}).length;
    if (empty(give) && empty(get)) this.o.fail(400, 'bad_request'); // nothing for nothing
    if (to === from || !this.o.accountExists(to) || blocked?.(from, to)) this.o.fail(404, 'not_found');
    const its = (give.items ?? []).map((u) => this.movable(from, u));
    this.checkFunds(from, give.currency, true);
    this.ask({ action: 'offer', account: from, to, give, get, kinds: this.kindsOf([...(give.items ?? []), ...(get.items ?? [])]) });
    const maxT = this.o.maxOpenTrades ?? 50;
    if (maxT > 0) {
      let open = 0;
      for (const tid of this.openTrades) if (this.trades.get(tid)!.from === from && ++open >= maxT) this.o.fail(409, 'limit_reached');
    }
    const id = this.o.uuid();
    for (const it of its) it.locked = `trade:${id}`;
    for (const [c, n] of Object.entries(give.currency ?? {})) this.add(from, c, -n); // escrow
    const tr: TradeView = { id, from, to, give, get, status: 'open', expires: this.o.now() + Math.min(ttlMs ?? this.o.tradeTtlMs ?? 600_000, 86_400_000) };
    this.trades.set(id, tr);
    this.openTrades.add(id);
    return tr;
  }

  private release(tr: TradeView): void {
    for (const u of tr.give.items ?? []) {
      const it = this.items.get(u);
      if (it?.locked === `trade:${tr.id}`) it.locked = null;
    }
    for (const [c, n] of Object.entries(tr.give.currency ?? {})) this.earn(tr.from, c, n);
  }

  private openTrade(id: string): TradeView {
    const tr = this.trades.get(id) ?? this.o.fail(404, 'not_found');
    if (tr.status === 'open' && tr.expires < this.o.now()) this.sweep(); // expired since the last sweep
    if (tr.status === 'expired') this.o.fail(409, 'expired');
    if (tr.status !== 'open') this.o.fail(409, 'conflict');
    return tr;
  }

  accept(account: string, id: string): TradeView {
    const tr = this.openTrade(id);
    if (tr.to !== account) this.o.fail(403, 'forbidden');
    const theirs = (tr.get.items ?? []).map((u) => this.movable(account, u));
    this.checkFunds(account, tr.get.currency, true);
    if (!this.fits(tr.to, Object.entries(tr.give.currency ?? {})) || !this.fits(tr.from, Object.entries(tr.get.currency ?? {}))) this.o.fail(409, 'conflict');
    const gives = (tr.give.items ?? []).length, gets = (tr.get.items ?? []).length;
    this.room(tr.to, gives, gets);
    this.room(tr.from, gets, gives);
    this.ask({ action: 'accept', account, to: tr.from, ref: id, give: tr.get, get: tr.give, kinds: this.kindsOf([...(tr.give.items ?? []), ...(tr.get.items ?? [])]) });
    // from → to: escrowed items and currency
    for (const u of tr.give.items ?? []) {
      const it = this.items.get(u)!;
      it.locked = null;
      this.markSold(it, tr.from, tr.to, tr.get, gives + Object.keys(tr.give.currency ?? {}).length);
      this.setOwner(it, tr.to);
    }
    // to → from
    for (const it of theirs) {
      this.markSold(it, tr.to, tr.from, tr.give, gets + Object.keys(tr.get.currency ?? {}).length);
      this.setOwner(it, tr.from);
    }
    for (const [c, n] of Object.entries(tr.get.currency ?? {})) {
      this.add(tr.to, c, -n);
      this.earn(tr.from, c, n);
    }
    for (const [c, n] of Object.entries(tr.give.currency ?? {})) this.earn(tr.to, c, n);
    tr.status = 'done';
    this.openTrades.delete(id);
    return tr;
  }

  cancelTrade(account: string, id: string): TradeView {
    const tr = this.openTrade(id);
    if (tr.from !== account && tr.to !== account) this.o.fail(403, 'forbidden');
    this.release(tr);
    tr.status = 'cancelled';
    this.openTrades.delete(id);
    return tr;
  }

  myTrades(account: string): TradeView[] {
    return [...this.openTrades].map((id) => this.trades.get(id)!).filter((t) => t.from === account || t.to === account)
      .sort((a, b) => a.expires - b.expires || (a.id < b.id ? -1 : 1)); // same order as the PHP hub
  }

  // --------------------------------------------------------------- market

  /**
   * Lists an item: at a fixed price, or as an auction (`auction.ms` long, with an optional
   * `buyout`), on one market, with an optional note from the seller.
   */
  list(account: string, uid: string, price: Price, o: { market?: string; note?: string; auction?: { ms: number; buyout?: number } } = {}): ListingView {
    if (!ECONOMY_RULES.currency.test(price.currency) || !Number.isSafeInteger(price.amount) || price.amount <= 0 || price.amount > ECONOMY_RULES.maxAmount) this.o.fail(400, 'bad_request');
    const market = o.market ?? 'global';
    if (!ECONOMY_RULES.market.test(market)) this.o.fail(400, 'bad_request');
    const m = this.marketRule(market) ?? this.o.fail(404, 'not_found');
    const a = o.auction;
    if (a && (!Number.isSafeInteger(a.ms) || a.ms < (m!.auctionMinMs ?? ECONOMY_RULES.auctionMinMs) || a.ms > (m!.auctionMaxMs ?? ECONOMY_RULES.auctionMaxMs)
      || (a.buyout !== undefined && (!Number.isSafeInteger(a.buyout) || a.buyout <= price.amount || a.buyout > ECONOMY_RULES.maxAmount)))) this.o.fail(400, 'bad_request');
    if ([...(o.note ?? '')].length > (m!.noteMax ?? 200)) this.o.fail(400, 'bad_request');
    if (!this.currencyRule(price.currency).tradeable || (m!.currencies && !m!.currencies.includes(price.currency)) || (a && m!.auctions === false)) this.o.fail(409, 'not_accepted');
    const it = this.movable(account, uid);
    const maxL = this.o.maxOpenListings ?? 500;
    if (maxL > 0) {
      let open = 0;
      for (const u of this.byOwner.get(account) ?? []) if (this.items.get(u)?.locked?.startsWith('market:') && ++open >= maxL) this.o.fail(409, 'limit_reached');
    }
    this.ask({ action: 'list', account, market, ref: uid, kind: it.kind, currency: price.currency, amount: price.amount, auction: !!a });
    const id = this.o.uuid();
    it.locked = `market:${id}`;
    const l: Listing = { id, seller: account, uid, kind: it.kind, attrs: it.attrs, price, status: 'open', buyer: null, created: this.o.now(),
      market, note: o.note ?? '', ends: a ? this.o.now() + a.ms : 0, bid: 0, bidder: null, buyout: a?.buyout ?? 0 };
    this.listings.set(id, l);
    this.openListings.add(id);
    if (l.ends) {
      this.openAuctions.add(id);
      this.auctionDue = Math.min(this.auctionDue, l.ends);
    }
    return this.listingView(l, account);
  }

  private minBid(l: Listing): number {
    const step = this.marketRule(l.market ?? 'global')?.bidStepBp ?? ECONOMY_RULES.bidStepBp;
    // Split as in fee(): bid × step passes 2^53 for big bids, and the float product was off by one
    // now and then (PHP's 64-bit integers were right).
    return l.bid ? l.bid + Math.max(1, Economy.fee(l.bid, step)) : l.price.amount;
  }

  /** The bidder's account is shown only to the bidder and the seller (auctions are anonymous to others). */
  private listingView(l: Listing, viewer?: string): ListingView {
    return {
      id: l.id, seller: l.seller, uid: l.uid, kind: l.kind, attrs: l.attrs, price: l.price, status: l.status, buyer: l.buyer,
      market: l.market ?? 'global', note: l.note ?? '',
      auction: l.ends ? { endsAt: l.ends, bid: l.bid || null, bidder: viewer !== undefined && (viewer === l.bidder || viewer === l.seller) ? l.bidder : null, buyout: l.buyout || null, minBid: this.minBid(l) } : null,
    };
  }

  /**
   * Open listings, oldest first, a page at a time: `after` is the `next` of the previous page.
   * Without pages, a market with more than 200 open listings never showed a new one to anybody.
   */
  market(q: { viewer?: string; market?: string; type?: 'fixed' | 'auction'; kind?: string; category?: string; currency?: string; minPrice?: number; maxPrice?: number; limit?: number; after?: string }): { listings: ListingView[]; next: string | null } {
    const limit = Math.min(200, Math.max(1, q.limit ?? 50));
    const from = q.after ? this.listings.get(q.after) : undefined;
    if (q.after && !from) this.o.fail(400, 'bad_request');
    const page = [...this.openListings].map((id) => this.listings.get(id)!)
      .filter((l) => (!q.market || (l.market ?? 'global') === q.market) && (!q.type || (q.type === 'auction') === !!l.ends)
        && (!q.kind || l.kind === q.kind) && inCategory(l.kind, q.category)
        && (!q.currency || l.price.currency === q.currency)
        && (q.minPrice === undefined || l.price.amount >= q.minPrice) && (q.maxPrice === undefined || l.price.amount <= q.maxPrice)
        && (!from || l.created > from.created || (l.created === from.created && l.id > from.id)))
      .sort((a, b) => a.created - b.created || (a.id < b.id ? -1 : 1))
      .slice(0, limit + 1);
    return { listings: page.slice(0, limit).map((l) => this.listingView(l, q.viewer)), next: page.length > limit ? page[limit - 1]!.id : null };
  }

  /** One listing (open or not), e.g. to follow an auction you bid on. */
  listing(id: string, viewer?: string): ListingView {
    return this.listingView(this.listings.get(id) ?? this.o.fail(404, 'not_found'), viewer);
  }

  private feeOf(l: Listing): number {
    const bp = this.marketRule(l.market ?? 'global')?.feeBp ?? this.o.marketFeeBp ?? 0;
    return Math.min(10_000, Math.max(0, bp));
  }

  /** Hands the item to the buyer and the money (less the fee) to the seller. */
  private sell(l: Listing, buyer: string, amount: number): void {
    const got = amount - Economy.fee(amount, this.feeOf(l));
    this.earn(l.seller, l.price.currency, got);
    const it = this.items.get(l.uid)!;
    it.locked = null;
    this.markSold(it, l.seller, buyer, { currency: { [l.price.currency]: got } }, 1, amount > got ? { [l.price.currency]: amount - got } : undefined);
    this.setOwner(it, buyer);
    l.status = 'sold';
    l.buyer = buyer;
    this.openListings.delete(l.id);
    this.openAuctions.delete(l.id);
  }

  /** Ends an auction: the highest bid wins (its money was held since the bid); no bids → the item goes back. */
  private settle(l: Listing): void {
    if (l.bidder) return this.sell(l, l.bidder, l.bid);
    const it = this.items.get(l.uid);
    if (it?.locked === `market:${l.id}`) it.locked = null;
    l.status = 'expired';
    this.openListings.delete(l.id);
    this.openAuctions.delete(l.id);
  }

  buyListing(account: string, id: string): ListingView {
    const l = this.listings.get(id) ?? this.o.fail(404, 'not_found');
    if (l.status !== 'open') this.o.fail(409, 'sold_out');
    if (l.ends) {
      if (!l.buyout) this.o.fail(409, 'conflict'); // an auction without a buyout is only won by bidding
      return this.bid(account, id, l.buyout);
    }
    if (l.seller === account) this.o.fail(409, 'conflict');
    this.checkFunds(account, { [l.price.currency]: l.price.amount }, true);
    if (!this.fits(l.seller, [[l.price.currency, l.price.amount]])) this.o.fail(409, 'conflict');
    this.room(account, 1);
    this.ask({ action: 'buy_listing', account, market: l.market ?? 'global', ref: id, kind: l.kind, currency: l.price.currency, amount: l.price.amount });
    this.add(account, l.price.currency, -l.price.amount);
    this.sell(l, account, l.price.amount);
    return this.listingView(l, account);
  }

  /**
   * Bids on an auction. The money is held at once and given back when someone bids more;
   * a bid at or above the buyout wins at the buyout price right away.
   */
  bid(account: string, id: string, amount: number): ListingView {
    const l = this.listings.get(id) ?? this.o.fail(404, 'not_found');
    if (l.status !== 'open') this.o.fail(409, 'sold_out');
    if (!l.ends) this.o.fail(409, 'conflict');
    if (l.seller === account) this.o.fail(409, 'conflict');
    // Past its end, not yet settled (the sweep ran before this request's body was read): too late.
    if (this.o.now() >= l.ends) this.o.fail(409, 'expired');
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > ECONOMY_RULES.maxAmount) this.o.fail(400, 'bad_request');
    const pay = l.buyout && amount >= l.buyout ? l.buyout : amount;
    if (pay < this.minBid(l)) this.o.fail(409, 'too_low');
    const c = l.price.currency;
    const back = l.bidder === account ? l.bid : 0;
    if (this.balance(account, c) + back < pay) this.o.fail(409, 'insufficient');
    if (this.balance(account, c) - this.held(account, c) + back < pay) this.o.fail(409, 'on_hold');
    if (!this.fits(l.seller, [[c, pay]])) this.o.fail(409, 'conflict');
    if (l.bidder !== account) this.room(account, 1);
    this.ask({ action: 'bid', account, market: l.market ?? 'global', ref: id, kind: l.kind, currency: c, amount: pay, auction: true });
    if (l.bidder === account) this.add(account, c, l.bid);
    else if (l.bidder) this.earn(l.bidder, c, l.bid); // the last bidder gets their money back
    this.add(account, c, -pay);
    l.bid = pay;
    l.bidder = account;
    if (l.buyout && pay >= l.buyout) this.sell(l, account, pay);
    return this.listingView(l, account);
  }

  cancelListing(account: string, id: string): ListingView {
    const l = this.listings.get(id) ?? this.o.fail(404, 'not_found');
    if (l.seller !== account) this.o.fail(403, 'forbidden');
    if (l.status !== 'open' || l.bidder) this.o.fail(409, 'conflict'); // an auction with bids runs to the end
    const it = this.items.get(l.uid);
    if (it?.locked === `market:${id}`) it.locked = null;
    l.status = 'cancelled';
    this.openListings.delete(id);
    this.openAuctions.delete(id);
    return this.listingView(l, account);
  }

  /** Exchanges at a configured rate (`amount` of `from`, a multiple of the rule's `give`). */
  exchange(account: string, from: string, to: string, amount: number): { [currency: string]: number } {
    const r = (this.o.exchange ?? []).find((x) => x.from === from && x.to === to) ?? this.o.fail(404, 'not_found');
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > ECONOMY_RULES.maxAmount || amount % r!.give !== 0) this.o.fail(400, 'bad_request');
    const out = (amount / r!.give) * r!.get;
    if (!Number.isSafeInteger(out) || out > ECONOMY_RULES.maxAmount) this.o.fail(400, 'bad_request');
    this.checkFunds(account, { [from]: amount });
    if (!this.fits(account, [[to, out]])) this.o.fail(409, 'conflict');
    this.ask({ action: 'exchange', account, currency: from, amount, into: to });
    const until = this.pay(account, from, amount);
    this.add(account, to, out);
    this.hold(account, to, out, until);
    return { [from]: this.balance(account, from), [to]: this.balance(account, to) };
  }

  // ------------------------------------------------------------- contents

  contents(container: string): ContentsView {
    const it = this.items.get(container) ?? this.o.fail(404, 'not_found');
    const c = this.contentsOf.get(container);
    return c ? { ...c, owner: it!.owner } : { container, owner: it!.owner, version: 0, entries: [] };
  }

  /**
   * Puts owned items inside / onto an owned container: furniture in a house,
   * parts on a car, saddle on a mount, blocks in a base. Contained items are
   * locked (`in:<container>`); a container with contents cannot be traded.
   * Optimistic versioning.
   */
  setContents(account: string, container: string, version: number, entries: ContentEntry[]): ContentsView {
    const c = this.items.get(container);
    if (!c || c.owner !== account) this.o.fail(404, 'not_found');
    if (c!.locked) this.o.fail(409, 'item_locked');
    const cur = this.contents(container);
    if (cur.version !== version) this.o.fail(409, 'conflict');
    const slots = entries.filter((e) => e.slot !== undefined).map((e) => e.slot);
    if (entries.length > ECONOMY_RULES.maxEntries || new Set(entries.map((e) => e.uid)).size !== entries.length || new Set(slots).size !== slots.length) {
      this.o.fail(400, 'bad_request');
    }
    const tag = `in:${container}`;
    const coord = (v: number | undefined) => v === undefined || (Number.isSafeInteger(v) && Math.abs(v) <= 1e6);
    for (const e of entries) {
      if (!coord(e.x) || !coord(e.y) || !coord(e.z) || (e.slot !== undefined && !ECONOMY_RULES.slot.test(e.slot))
        || (e.rot !== undefined && (!Number.isSafeInteger(e.rot) || e.rot < 0 || e.rot > 359))) this.o.fail(400, 'bad_request');
      const it = this.items.get(e.uid);
      if (!it || it.owner !== account || e.uid === container) this.o.fail(404, 'not_found');
      if ((it!.locked && it!.locked !== tag) || this.hasContents(e.uid)) this.o.fail(409, 'item_locked');
    }
    const keep = new Set(entries.map((e) => e.uid));
    for (const old of cur.entries) {
      const it = this.items.get(old.uid);
      if (it && it.locked === tag && !keep.has(old.uid)) it.locked = null;
    }
    for (const e of entries) this.items.get(e.uid)!.locked = tag;
    const clean = entries.map((e) => {
      const out: ContentEntry = { uid: e.uid };
      for (const k of ['slot', 'x', 'y', 'z', 'rot'] as const) if (e[k] !== undefined) (out as unknown as Record<string, unknown>)[k] = e[k];
      return out;
    });
    const next: ContentsView = { container, owner: account, version: version + 1, entries: clean };
    this.contentsOf.set(container, next);
    return next;
  }

  // ---------------------------------------------------------------- store

  /** Creates a pending order for a real-money product (payment happens at the provider). `id`: of a purchase already paid (App Store, Google Play), which is never refused here: `fulfil` tells the staff if it is past the limit. */
  createOrder(account: string, product: Product, provider: string, id?: string): OrderView {
    if (id === undefined) {
      const mine = this.myOrders(account);
      if (product.limit !== undefined && mine.filter((x) => x.product === product.id && x.status === 'fulfilled').length >= product.limit) this.o.fail(409, 'limit_reached');
      // (Nobody opens so many to pay them: they would only fill the hub.)
      if (mine.filter((x) => x.status === 'pending' && x.created > this.o.now() - 86_400_000).length >= ECONOMY_RULES.maxPendingOrders) this.o.fail(409, 'limit_reached');
    }
    const order: OrderView = { id: id ?? this.o.uuid(), account, product: product.id, provider, status: 'pending', amount: product.price.amount, currency: product.price.currency, created: this.o.now() };
    this.orders.set(order.id, order);
    return order;
  }

  order(id: string): OrderView | undefined {
    return this.orders.get(id);
  }

  myOrders(account: string): OrderView[] {
    return [...this.orders.values()].filter((x) => x.account === account).sort((a, b) => a.created - b.created || (a.id < b.id ? -1 : 1));
  }

  /** Marks an order paid and applies its grants, exactly once. Returns false if already handled. */
  fulfil(id: string, product: Product | undefined): boolean {
    const order = this.orders.get(id);
    if (!order || order.status !== 'pending' || !product) return false;
    // Several checkouts may have been opened before paying: the limit is enforced again here.
    if (product.limit !== undefined && this.myOrders(order.account).filter((x) => x.product === product.id && x.status === 'fulfilled').length >= product.limit) {
      order.status = 'over_limit';
      this.o.flag(order.account, 'order_over_limit', id);
      return false;
    }
    const g = this.parseGrant(product.grants, `order:${id}`);
    if (!g || this.applyGrant(order.account, g)) {
      this.o.flag(order.account, 'order_unfulfillable', id);
      return false;
    }
    order.status = 'fulfilled';
    return true;
  }

  /** Records a refund. Value is NOT taken back automatically: your game decides (flag `order_refunded`). */
  refund(id: string): boolean {
    const order = this.orders.get(id);
    if (!order || order.status === 'refunded') return false;
    order.status = 'refunded';
    this.o.flag(order.account, 'order_refunded', id);
    return true;
  }

  /** GDPR erasure: cancels open offers/listings (refunding escrow) and deletes holdings. */
  eraseAccount(account: string): void {
    for (const id of [...this.openTrades]) {
      const tr = this.trades.get(id)!;
      if (tr.from === account || tr.to === account) {
        this.release(tr);
        tr.status = 'cancelled';
        this.openTrades.delete(id);
      }
    }
    for (const id of [...this.openListings]) {
      const l = this.listings.get(id)!;
      if (l.seller === account) {
        if (l.bidder) this.earn(l.bidder, l.price.currency, l.bid); // their bid comes back
        l.status = 'cancelled';
        this.openListings.delete(id);
        this.openAuctions.delete(id);
      } else if (l.bidder === account) {
        l.bid = 0; // the erased bidder's money goes with their account; the auction goes on
        l.bidder = null;
      }
    }
    for (const uid of [...(this.byOwner.get(account) ?? [])]) this.destroy(this.items.get(uid)!);
    this.byOwner.delete(account);
    this.balances.delete(account);
    this.entitlements.delete(account);
    this.holds.delete(account);
    this.owed.delete(account);
    for (const [id, u] of this.applied) if (u.account === account) this.applied.delete(id);
  }

  /** Data export (GDPR): holdings, orders. */
  exportAccount(account: string): { assets: AssetsView; orders: OrderView[]; trades: TradeView[] } {
    const assets = this.assets(account);
    for (let next = assets.next; next !== null; ) { // every page: the export must be complete
      const page = this.assets(account, { after: next });
      assets.items.push(...page.items);
      next = page.next;
    }
    assets.next = null;
    return { assets, orders: this.myOrders(account), trades: [...this.trades.values()].filter((t) => t.from === account || t.to === account) };
  }
}
