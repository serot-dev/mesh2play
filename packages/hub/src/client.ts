// Mesh2Play — developed by Serot.Dev — MIT License
import { toHex } from '@mesh2play/core';
import { signValue, verifyValue, type KeyPair } from '@mesh2play/proof';
import type { MarketRule } from './economy';
import { edgeHello, type EdgeInfo } from './edges';
import { JUSTICE_RULES } from './justice';
import { PUBLICATION_RULES } from './publications';
import type {
  ReceiptBatchSubmission, WitnessDraw, EdgeRelay, EdgeRelayAnswer, WorldView, LedgerEntry,
  AssetsView, Bundle, ContentEntry, ContentsView, Grant, ItemView, ListingView, OrderView, Price, Product, ShopEntry, TradeView, UndoReport,
  AccountView, AuthResponse, BeaconView, FriendView, GuildView, HubErrorCode, LeaderboardView, LootReveal,
  NodeView, OfflineSyncRequest, OfflineSyncResult, ReceiptResult, ReceiptSubmission, SaveView, SignalMessage, HubStatusView, OnlineView,
  AdminAccountRow, AdminAccountView, EdgeStatus, AdminRoomView, BanList, NewPublication, Publication, Publications, ReportKind, ReportsAbout, RestoreReport, Verdict, VerdictKind, Revocation, RoomEntry, RoomJoin, RoomLink, RoomSummary, RoomView, RoomVisibility, Seat,
} from './types';

/** Admin calls: the admin token, or (undefined) the signed-in staff account's own session. */
const adm = (t: string | undefined): Record<string, string> => (t ? { 'x-admin-token': t } : {});

/** Error thrown by {@link HubClient} with the hub's stable error code. */
export class HubError extends Error {
  /** `more`: what the hub says with the code (`banned`: `account`, the one that is). */
  constructor(readonly code: HubErrorCode | string, readonly status: number, readonly more: Readonly<Record<string, unknown>> = {}) {
    super(`Hub error ${status}: ${code}`);
  }
}

/** Options for `HubClient`. */
export interface HubClientOptions {
  /** Base URL, e.g. `https://api.mygame.com` (the hub serves `/v1/...`). */
  url: string;
  /** Session token (set automatically after login). */
  token?: string;
  /** fetch implementation (default: global fetch). */
  fetch?: typeof fetch;
  /**
   * Called once when a request fails with 401; returns a fresh token and the
   * request is retried.
   */
  refreshToken?: () => Promise<string>;
  /** This tab's id for the device and tab limits (default: a new random id per client). */
  tab?: string;
  /**
   * Gives up on a request after this many ms (default 30,000; long polls get their wait on top),
   * with `HubError('timeout', 0)`: a hub that never answers (a dead mobile network) no longer
   * leaves the call hanging for ever. 0 = no limit.
   */
  timeoutMs?: number;
}

/** Message a device signs to prove it owns a key it registers. */
export const keyProof = (accountId: string) => ({ t: 'mesh2play-key', account: accountId });

/** A path segment: `:` stays as is (spaces and keys use it, and the hubs match the raw path). */
const seg = (s: string) => encodeURIComponent(s).replace(/%3A/gi, ':');

/**
 * Typed client for any Mesh2Play hub (TypeScript or PHP).
 *
 * @example
 * ```ts
 * const hub = new HubClient({ url: 'https://api.mygame.com' });
 * await hub.login('ana@mail.com', 'a-good-password');
 * await hub.registerKey(device.secretKey, device.publicKey);
 * const peers = await hub.announce('sector-12', device.publicKey);
 * ```
 */
export class HubClient {
  token?: string;
  /** This tab or window of the game: each one takes its own seat (`maxTabsPerDevice`). */
  readonly tab: string;
  private readonly url: string;
  private readonly f: typeof fetch;
  private readonly refresh?: () => Promise<string>;
  private readonly timeoutMs: number;
  /** The refresh in flight: twenty calls failing at once with an expired token share one. */
  private refreshing: Promise<string> | null = null;

  constructor(o: HubClientOptions) {
    this.url = o.url.replace(/\/$/, '');
    this.token = o.token;
    this.f = o.fetch ?? ((...a) => fetch(...a));
    this.refresh = o.refreshToken;
    this.timeoutMs = o.timeoutMs ?? 30_000;
    this.tab = o.tab ?? toHex(crypto.getRandomValues(new Uint8Array(6)));
  }

  /** Low-level call. Throws {@link HubError} on non-2xx. */
  async call<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
    const sent = this.token;
    try {
      return await this.once<T>(method, path, body, headers);
    } catch (e) {
      // Only an expired or revoked session is worth a refresh: a wrong password is a 401 too.
      if (!(e instanceof HubError && e.status === 401 && e.code === 'unauthorized' && this.refresh)) throw e;
      // Another call may already have refreshed while this one was in flight: then retry with its token.
      if (this.token === sent) {
        this.refreshing ??= this.refresh().finally(() => (this.refreshing = null));
        this.token = await this.refreshing;
      }
      return this.once<T>(method, path, body, headers);
    }
  }

  private async once<T>(method: string, path: string, body: unknown, headers: Record<string, string>): Promise<T> {
    // A long poll (`wait=20`) is allowed its wait on top of the usual limit.
    const ms = this.timeoutMs > 0 ? this.timeoutMs + Number(/[?&]wait=(\d{1,3})(?:&|$)/.exec(path)?.[1] ?? (body as { wait?: number } | undefined)?.wait ?? 0) * 1000 : 0;
    const ctl = ms > 0 && typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), ms) : null;
    let res: Response, text: string;
    try {
      res = await this.f(`${this.url}/v1${path}`, {
        method,
        headers: {
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
          ...headers,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        // Leaving a room is often the last thing a page does: let the browser finish sending it.
        ...(path === '/signal/leave' || /^\/rooms\/[0-9a-f]{16}\/leave$/.test(path) ? { keepalive: true } : {}),
        ...(ctl ? { signal: ctl.signal } : {}),
      });
      text = await res.text();
    } catch (e) {
      if (ctl?.signal.aborted) throw new HubError('timeout', 0);
      throw e;
    } finally {
      if (timer) clearTimeout(timer);
    }
    let json: { error?: string } & Record<string, unknown>;
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      // Not the hub talking: a proxy's or host's HTML error page (502, 504…), or a cut-off body.
      // A proxy or web server answering on the hub's behalf (Apache refuses an encoded slash with its
      // own 404 page, nginx a big body with its 413 page): the status still says what happened.
      const byStatus: Record<number, string> = { 400: 'bad_request', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found', 413: 'too_large', 429: 'rate_limited' };
      throw new HubError(res.ok ? 'bad_response' : res.status >= 500 ? 'unavailable' : byStatus[res.status] ?? 'unknown', res.ok ? 502 : res.status);
    }
    if (!res.ok) {
      const { error, ...more } = json;
      throw new HubError(error ?? 'unknown', res.status, more);
    }
    return json as T;
  }

  health() {
    return this.call<{ ok: true; version: string; time: number; st: number }>('GET', '/health');
  }

  /** Maintenance, the newest client version and when something was last published. No sign-in needed. */
  status() {
    return this.call<HubStatusView>('GET', '/status');
  }

  // ---------- Accounts ----------
  async register(email: string, password: string): Promise<AuthResponse> {
    const r = await this.call<AuthResponse>('POST', '/auth/register', { email, password });
    this.token = r.token;
    return r;
  }
  async login(email: string, password: string): Promise<AuthResponse> {
    const r = await this.call<AuthResponse>('POST', '/auth/login', { email, password });
    this.token = r.token;
    return r;
  }
  /**
   * Plays as a guest: an account with no email or password, on hubs with `guests` on (else
   * `guests_disabled`). It plays online like anyone, but the hub keeps nothing it earns until it
   * calls `upgrade` (saves, the economy and receipts answer `guest`).
   */
  async guest(): Promise<AuthResponse> {
    const r = await this.call<AuthResponse>('POST', '/auth/guest', {});
    this.token = r.token;
    return r;
  }
  /** Comes in as an edge hub the hub lists (`HubOptions.edges`), by its key: `@mesh2play/edge` does it. */
  async signInAsEdge(secretKey: string, key: string, at = Date.now()): Promise<AuthResponse> {
    const r = await this.call<AuthResponse>('POST', '/auth/edge', { key, at, sig: signValue(secretKey, edgeHello(await this.hubKey(), at)) });
    this.token = r.token;
    return r;
  }
  /** Turns this guest into a full account with an email and a password: the same account, from now on kept. */
  async upgrade(email: string, password: string): Promise<AuthResponse> {
    const r = await this.call<AuthResponse>('POST', '/auth/upgrade', { email, password });
    this.token = r.token;
    return r;
  }
  /** The same with Google's button (its `credential`); 409 `google_taken` if that Google user has an account here already. */
  async upgradeWithGoogle(credential: string): Promise<AuthResponse> {
    const r = await this.call<AuthResponse>('POST', '/auth/upgrade', { credential });
    this.token = r.token;
    return r;
  }
  async loginWithGoogle(credential: string): Promise<AuthResponse> {
    const r = await this.call<AuthResponse>('POST', '/auth/google', { credential });
    this.token = r.token;
    return r;
  }
  me() {
    return this.call<AccountView>('GET', '/me');
  }
  /** Registers this device's Ed25519 key, proving possession with a signature. */
  async registerKey(secretKey: string, publicKey: string): Promise<AccountView> {
    const me = await this.me();
    return this.call<AccountView>('POST', '/keys', { publicKey, proof: signValue(secretKey, keyProof(me.id)) });
  }

  // ---------- Signalling (first contact between peers) ----------
  /**
   * Enters `room` (or stays in it) and returns who else is there, most recently active first (50 at
   * most), and the public part of each one's note (`notes`, in the same order: device, network and
   * place on the Netmap). `info`: a short note on this player's device and connections
   * (`describeConnections` in @mesh2play/weave); staff see all of it, other players its public part.
   */
  announce(room: string, peer: string, info?: string) {
    // `n`: how many are in the room, this player too (hubs from before 0.5 do not say).
    return this.call<{ peers: string[]; notes?: string[]; n?: number }>('POST', '/signal/announce', { room, peer, tab: this.tab, ...(info ? { info } : {}) });
  }
  /**
   * The STUN/TURN servers to pass to WebRTC (`PeerLinks({ rtc: { iceServers } })`), as the hub is
   * configured (`iceServers`, `turn`). Empty when the hub has none: use your own default then (a
   * public STUN). TURN credentials from `turn` expire after `ttl` seconds: ask again for new rooms.
   * `edges`: the game's edge hubs, if it has any (`World` links with the nearest), and `pass`: what
   * this player gives its edge hub so that it may ask the hub for it, good for 15 minutes.
   */
  iceServers() {
    return this.call<{ iceServers: { urls: string[]; username?: string; credential?: string }[]; ttl: number; edges?: EdgeInfo[]; pass?: string }>('GET', '/ice');
  }
  /**
   * Takes this device's key out of a room at once (otherwise it lapses 60 s after the last poll), so
   * its place is free and room lists are right. Sent with `keepalive`, so it still goes out while
   * the page is closing. `HubSignaler.stop()` sends it for you.
   */
  leave(room: string, peer: string) {
    return this.call<Record<string, never>>('POST', '/signal/leave', { room, peer });
  }
  signal(room: string, from: string, to: string, data: string) {
    return this.call<{ id: number }>('POST', '/signal/send', { room, from, to, data });
  }
  /**
   * Reports that `peer` (one of your keys) is being flooded. Needs standing; the hub
   * correlates reports with who signalled whom and flags a likely attacker for the operator.
   */
  reportAttacked(peer: string) {
    return this.call<{ recorded: boolean }>('POST', '/signal/attacked', { peer });
  }
  /**
   * Signals waiting for `peer` in `room` after `after` (an id), and keeps it present there. With
   * `waitSeconds`, a hub that supports long-polling holds the request until a message arrives
   * (`longPoll: true`). With
   * `also`, another room it is already in, polled in the same request: its messages too (each with
   * its `room`, one cursor for both) and its presence kept; the answer says `also: true` (hubs
   * from before 0.5, or a room it is not in, answer for `room` alone).
   */
  poll(room: string, peer: string, after = 0, waitSeconds = 0, o: { mail?: boolean; info?: string; also?: string } = {}) {
    return this.call<{ messages: SignalMessage[]; cursor: number; longPoll?: boolean; mail?: number; st?: number; also?: boolean }>(
      'GET', `/signal/poll?room=${encodeURIComponent(room)}&peer=${encodeURIComponent(peer)}&after=${after}${waitSeconds > 0 ? `&wait=${Math.ceil(waitSeconds)}` : ''}${o.mail ? '&mail=1' : ''}${o.info ? `&info=${encodeURIComponent(o.info)}` : ''}${o.also ? `&also=${encodeURIComponent(o.also)}` : ''}&tab=${this.tab}`,
    );
  }

  /** Everything an edge hub asks for its players, in one request (`@mesh2play/edge` does it): signed in with `signInAsEdge`. */
  edgeRelay(ask: EdgeRelay) {
    return this.call<EdgeRelayAnswer>('POST', '/edge/relay', ask);
  }

  // ---------- Progress ----------
  /** Loads the cloud save. `T` is only a type hint: validate data you rely on. */
  load<T = Record<string, unknown>>() {
    return this.call<SaveView<T>>('GET', '/save');
  }
  /** Saves with optimistic concurrency: pass the version you loaded. 409 `conflict` if someone saved in between. */
  save(version: number, data: unknown) {
    return this.call<SaveView>('PUT', '/save', { version, data });
  }

  // ---------- Characters ----------
  /** The account's characters, oldest first, and how many it may have (`maxCharacters`). */
  characters() {
    return this.call<{ characters: CharacterView[]; max: number }>('GET', '/characters');
  }
  /** New character. 409 `name_taken` (names are unique on the hub, any case), `limit_reached` at the cap. */
  createCharacter(name: string) {
    return this.call<CharacterView>('POST', '/characters', { name: name.normalize('NFC') });
  }
  renameCharacter(id: string, name: string) {
    return this.call<CharacterView>('POST', `/characters/${encodeURIComponent(id)}/rename`, { name: name.normalize('NFC') });
  }
  /** Deletes the character and its save; its name is free again. */
  deleteCharacter(id: string) {
    return this.call<{ ok: true }>('DELETE', `/characters/${encodeURIComponent(id)}`);
  }
  /** A character's own save, with the same versions as `load`/`save`. */
  loadCharacter<T = Record<string, unknown>>(id: string) {
    return this.call<SaveView<T>>('GET', `/characters/${encodeURIComponent(id)}/save`);
  }
  saveCharacter(id: string, version: number, data: unknown) {
    return this.call<SaveView>('PUT', `/characters/${encodeURIComponent(id)}/save`, { version, data });
  }

  // ---------- Proof-of-Play ----------
  submitReceipts(receipts: ReceiptSubmission[]) {
    return this.call<{ results: ReceiptResult[] }>('POST', '/receipts', { receipts });
  }
  /**
   * Players the hub draws, among the computers present in a signalling `room` (the game's mesh), to
   * watch a shared `thing` (1 to 64 ASCII characters, no spaces) for the members of its committee: checked with
   * `verifyDraw`. `World` does it.
   */
  drawWitnesses(room: string, thing: string) {
    return this.call<WitnessDraw>('POST', '/signal/witness', { room, thing });
  }
  /** Submits many receipts signed once as a batch (see `signBatch`). */
  submitBatch(batch: ReceiptBatchSubmission) {
    return this.call<{ root: string; results: ReceiptResult[] }>('POST', '/receipts/batch', batch);
  }

  receipt(id: string) {
    return this.call<ReceiptResult>('GET', `/receipts/${id}`);
  }
  /** An auditor reports the checkpoint root it computed for a pending receipt. */
  auditAnswer(receiptId: string, computed: string) {
    return this.call<ReceiptResult>('POST', '/audits', { receiptId, computed });
  }
  node(key: string) {
    return this.call<NodeView>('GET', `/nodes/${key}`);
  }
  /**
   * Says something of a player (its device key or its account): `agree`, that a node did its work well
   * (reputation, if this account has standing), or what it did, for the staff to judge. A report
   * takes nothing from anybody; saying the same again replaces it.
   */
  report(player: string, kind: ReportKind, detail = '') {
    return this.call<{ recorded: boolean }>('POST', '/reports', { player, kind, detail });
  }
  /**
   * The verdicts about the account of this device key, and why; with `appeal`, that one is appealed
   * first (once). Signed with the key, so a banned player, who cannot sign in, can use it; `at` is
   * the hub's time (5 minutes off at most).
   */
  verdicts(key: KeyPair, appeal?: { verdict: string; text: string }, at = Date.now()) {
    const signed = { t: 'm2p.appeal', at, verdict: appeal?.verdict ?? '', text: appeal?.text.trim() ?? '' };
    return this.call<{ verdicts: Verdict[] }>('POST', '/appeals', { key: key.publicKey, at, sig: signValue(key.secretKey, signed), ...(appeal ? { verdict: appeal.verdict, text: signed.text } : {}) });
  }
  /** Who may not play, signed by the hub (check it with `verifyBans`, ask it with `bannedBy`). `have`, the last one: the names are not sent again while they are the same. */
  async bans(have?: BanList): Promise<BanList> {
    const { at, sig, bans } = await this.call<Omit<BanList, 'bans'> & Partial<BanList>>('GET', `/bans${have ? `?have=${have.at}` : ''}`);
    return { at, sig, bans: bans ?? have?.bans ?? [] };
  }
  /**
   * What the staff published, signed by the hub (check it with `verifyPublications`; `Published`
   * does all of it). `have`, the last one: the list is not sent again while it is the same.
   */
  async publications(have?: Publications): Promise<Publications> {
    const { list, ...rest } = await this.call<Omit<Publications, 'list'> & Partial<Publications>>('GET', `/publications${have ? `?have=${have.at}` : ''}`);
    return { ...rest, list: list ?? have?.list ?? [] };
  }
  /** Claims the gift of a publication: once per account (`given` false: it had it already). Not for guests. */
  claimGift(id: string) {
    return this.call<{ id: string; given: boolean }>('POST', '/publications/claim', { id });
  }
  /** The publications whose gift this account claimed. */
  claimedGifts() {
    return this.call<{ ids: string[] }>('GET', '/publications/claimed');
  }
  beacon() {
    return this.call<BeaconView>('GET', '/beacon');
  }

  // ---------- Solo / offline ----------
  /** Seed of a loot box. Use stable ids (`boss:7`, `chest:forest:17`): the seed only changes after `claimLoot`. */
  revealLoot(boxId: string) {
    return this.call<LootReveal>('POST', '/loot/reveal', { boxId });
  }

  /** Marks the revealed roll as taken (`n` from `revealLoot`); the next opening gets a new seed. */
  claimLoot(boxId: string, n: number) {
    return this.call<{ boxId: string; n: number }>('POST', '/loot/claim', { boxId, n });
  }
  offlineSync(req: OfflineSyncRequest) {
    return this.call<OfflineSyncResult>('POST', '/offline/sync', req);
  }

  // ---------- Social ----------
  /** Worlds configured on the hub, with players online (server picker). */
  worlds() {
    return this.call<{ worlds: WorldView[] }>('GET', '/worlds');
  }

  /**
   * Final receipts credited to a player (default: me), in order. Rebuild
   * valuable state (gold, items, XP) from this, never from the cloud save.
   */
  ledger(o: { player?: string; after?: number; limit?: number } = {}) {
    const q = new URLSearchParams();
    if (o.player) q.set('player', o.player);
    if (o.after) q.set('after', String(o.after));
    if (o.limit) q.set('limit', String(o.limit));
    return this.call<{ entries: LedgerEntry[]; cursor: number; archivedBefore?: number }>('GET', `/ledger?${q}`);
  }

  // ----- economy -----

  /** Balances and items of an account (default: me). Indexed lookup, instant at any scale. */
  assets(account?: string, page: { after?: string; limit?: number } = {}) {
    const q = new URLSearchParams();
    if (account) q.set('account', account);
    if (page.after) q.set('after', page.after);
    if (page.limit) q.set('limit', String(page.limit));
    return this.call<AssetsView>('GET', `/assets${q.size ? `?${q}` : ''}`);
  }

  /** Everything the hub stores about me (GDPR art. 15/20). */
  exportMe() {
    return this.call<Record<string, unknown>>('GET', '/me/export');
  }

  /** Deletes my account (GDPR art. 17): personal data erased, holdings removed, sessions revoked. */
  deleteMe(password?: string) {
    return this.call<{ deleted: true }>('DELETE', '/me', { confirm: 'DELETE', ...(password ? { password } : {}) });
  }

  /** The game's shop (prices come from the hub configuration); `category` keeps one category (`weapon` = every `weapon.*` kind), `currency` one currency. */
  shop(q: { category?: string; currency?: string } = {}) {
    const p = new URLSearchParams();
    if (q.category) p.set('category', q.category);
    if (q.currency) p.set('currency', q.currency);
    const qs = p.toString();
    return this.call<{ entries: ShopEntry[] }>('GET', `/shop${qs ? `?${qs}` : ''}`);
  }

  /** Buys a catalog entry: currency debited and item created atomically. */
  buy(sku: string) {
    return this.call<ItemView>('POST', '/shop/buy', { sku });
  }

  /** Open trade offers sent or received. */
  trades() {
    return this.call<{ trades: TradeView[] }>('GET', '/trades');
  }

  /** Offers a trade; what you give is held in escrow until accepted, cancelled or expired. */
  offerTrade(t: { to: string; give: Bundle; get: Bundle; ttlMs?: number }) {
    return this.call<TradeView>('POST', '/trades', t);
  }

  acceptTrade(id: string) {
    return this.call<TradeView>('POST', `/trades/${encodeURIComponent(id)}/accept`, {});
  }

  cancelTrade(id: string) {
    return this.call<TradeView>('POST', `/trades/${encodeURIComponent(id)}/cancel`, {});
  }

  /**
   * Open listings, oldest first; pass the `next` of a page as `after` for the next one (`null`: last page).
   * `market` picks one market (a zone's, the global one…), `type` fixed prices or auctions.
   */
  market(q: { market?: string; type?: 'fixed' | 'auction'; kind?: string; category?: string; currency?: string; minPrice?: number; maxPrice?: number; limit?: number; after?: string } = {}) {
    const p = new URLSearchParams();
    if (q.market) p.set('market', q.market);
    if (q.type) p.set('type', q.type);
    if (q.kind) p.set('kind', q.kind);
    if (q.category) p.set('category', q.category);
    if (q.currency) p.set('currency', q.currency);
    if (q.minPrice !== undefined) p.set('minPrice', String(q.minPrice));
    if (q.maxPrice !== undefined) p.set('maxPrice', String(q.maxPrice));
    if (q.limit) p.set('limit', String(q.limit));
    if (q.after) p.set('after', q.after);
    return this.call<{ listings: ListingView[]; next: string | null }>('GET', `/market?${p}`);
  }

  /**
   * Lists an item for sale; it is locked until sold or cancelled. `market` (default `global`),
   * a `note` from the seller, and `auction: { ms, buyout? }` to auction it from `price` up.
   */
  sell(uid: string, price: Price, o: { market?: string; note?: string; auction?: { ms: number; buyout?: number } } = {}) {
    return this.call<ListingView>('POST', '/market', { uid, price, ...o });
  }

  /** One listing, open or not (follow an auction you bid on). */
  listing(id: string) {
    return this.call<ListingView>('GET', `/market/${encodeURIComponent(id)}`);
  }

  /** Bids on an auction; the money is held until someone bids more (then it comes back) or you win. */
  bid(id: string, amount: number) {
    return this.call<ListingView>('POST', `/market/${encodeURIComponent(id)}/bid`, { amount });
  }

  /** Exchanges currencies at a rate the hub configured (100 silver → 1 gold). */
  exchange(from: string, to: string, amount: number) {
    return this.call<{ balances: Record<string, number> }>('POST', '/exchange', { from, to, amount });
  }

  /** Public: currency rules, exchanges and markets, to show money and markets in the game. */
  economyConfig() {
    return this.call<{
      currencies: Record<string, { earnable?: boolean; tradeable?: boolean }>;
      exchange: { from: string; to: string; give: number; get: number }[];
      markets: Record<string, MarketRule>;
      marketFeeBp: number;
    }>('GET', '/economy');
  }

  buyListing(id: string) {
    return this.call<ListingView>('POST', `/market/${encodeURIComponent(id)}/buy`, {});
  }

  cancelListing(id: string) {
    return this.call<ListingView>('POST', `/market/${encodeURIComponent(id)}/cancel`, {});
  }

  /** Items inside / attached to a container (house, car, mount, base, chest). Readable by any player. */
  contents(container: string) {
    return this.call<ContentsView>('GET', `/assets/${encodeURIComponent(container)}/contents`);
  }

  /** Puts your items inside / onto your container (optimistic `version`). */
  setContents(container: string, version: number, entries: ContentEntry[]) {
    return this.call<ContentsView>('PUT', `/assets/${encodeURIComponent(container)}/contents`, { version, entries });
  }

  // ----- real-money store -----

  /** Products sold for real money and the payment providers enabled on this hub. */
  store() {
    return this.call<{ products: Product[]; providers: string[] }>('GET', '/store');
  }

  /** Starts a purchase. With Stripe, open `url` (payment page); with `custom`, your payment backend confirms the order. */
  checkout(product: string, provider: 'stripe' | 'custom' = 'stripe') {
    return this.call<{ order: OrderView; url: string | null }>('POST', '/store/checkout', { product, provider });
  }

  /** My orders (pending, fulfilled, refunded). */
  orders() {
    return this.call<{ orders: OrderView[] }>('GET', '/store/orders');
  }

  /** Resolves a disputed or pending receipt by hand (admin token). */
  adminResolve(adminToken: string | undefined, receiptId: string, status: 'final' | 'rejected') {
    return this.call<{ id: string; status: string }>('POST', '/admin/resolve', { receiptId, status }, adm(adminToken));
  }

  /**
   * Undoes final receipts with all they caused: those listed (100 at most), or every one an
   * account got since a time (ms; 100 at a time, `more` says there are more). `preview` changes
   * nothing: what it would do. Items somebody else paid for stay with them and the seller loses
   * what it was paid; `take` takes those too. `verdict`: given back if it is overturned. Permission `undo`.
   */
  adminUndo(adminToken: string | undefined, what: ({ receipts: string[] } | { account: string; since: number }) & { preview?: boolean; take?: boolean; verdict?: string }) {
    return this.call<UndoReport>('POST', '/admin/undo', what, adm(adminToken));
  }

  /** Gives back what was undone by mistake: each receipt (100 at most) gives again what it gave. Permission `undo`. */
  adminRestore(adminToken: string | undefined, receipts: string[]) {
    return this.call<RestoreReport>('POST', '/admin/restore', { receipts }, adm(adminToken));
  }

  /** What is said of whom and nobody has judged yet, those with most reports by accounts with standing first. Permission `judge`. */
  adminReports(adminToken?: string) {
    return this.call<{ accounts: ReportsAbout[] }>('GET', '/admin/reports', undefined, adm(adminToken));
  }

  /**
   * What the staff decides about an account: `clean`, or what it did and why (it reads `reason`).
   * Its reports go. For `cheating` its keys lose their reputation; `until` bans it (a time, or 0:
   * until lifted; permission `ban` too), `undo` takes back what it won (permission `undo` too;
   * if its report says there is `more`, go on with `adminUndo` and this `verdict`).
   */
  adminVerdict(adminToken: string | undefined, verdict: { account: string } & ({ kind: 'clean' } | { kind: VerdictKind; reason: string; until?: number; undo?: { receipts: string[] } | { since: number } })) {
    return this.call<{ verdict?: Verdict; closed: number; undo?: UndoReport }>('POST', '/admin/verdict', verdict, adm(adminToken));
  }

  /** Verdicts, the newest first: of one account, or those whose appeal nobody answered. Permission `judge`. */
  adminVerdicts(adminToken?: string, filter: { account?: string; appealed?: boolean } = {}) {
    const q = new URLSearchParams({ ...(filter.account ? { account: filter.account } : {}), ...(filter.appealed ? { appealed: '1' } : {}) }).toString();
    return this.call<{ verdicts: Verdict[] }>('GET', `/admin/verdicts${q ? `?${q}` : ''}`, undefined, adm(adminToken));
  }

  /**
   * Answers an appeal. Not upheld: the ban is lifted, and its reputation and what was undone are
   * given back, 100 receipts at a time (while it says `more`, call it again). Permission `judge`.
   */
  adminAppeal(adminToken: string | undefined, verdict: string, upheld: boolean, text = '') {
    return this.call<{ verdict: Verdict; more: boolean } & RestoreReport>('POST', '/admin/appeal', { verdict, upheld, text }, adm(adminToken));
  }

  /** Support / compensation: gives currencies, items or entitlements to an account (admin token). */
  adminGrant(adminToken: string | undefined, accountId: string, grant: Grant) {
    return this.call<AssetsView>('POST', '/admin/grant', { accountId, grant }, adm(adminToken));
  }

  /** A leaderboard: its best `limit` (100 at most) with their names, and where this player is. */
  leaderboard(id: string, limit = 20) {
    return this.call<LeaderboardView>('GET', `/leaderboards/${encodeURIComponent(id)}?limit=${limit}`);
  }
  friends() {
    return this.call<{ friends: FriendView[] }>('GET', '/friends');
  }
  /** A value of a shared space (a chunk, a building…): `version` 0 and `data` null if it does not exist yet. */
  sharedGet(space: string, key: string) {
    return this.call<{ version: number; data: unknown }>('GET', `/shared/${seg(space)}/${seg(key)}`);
  }
  /**
   * Writes a value if `version` is the current one (0 for a new key), else 409 `conflict`: read again and retry.
   * `player:<your id>` spaces are yours; the rest need standing (judges, your servers). In a
   * space of the hub's `committeeSpaces`, `signed` (two accounts' keys at least, none a guest's, each
   * signing `{ t: 'm2p.shared', space, key, version, data }`) lets a player without standing write it.
   */
  sharedPut(space: string, key: string, version: number, data: unknown, signed?: readonly (readonly [string, string])[]) {
    return this.call<{ version: number; data: unknown }>('PUT', `/shared/${seg(space)}/${seg(key)}`, { version, data, ...(signed ? { signed } : {}) });
  }
  /** Keys of a space in order with their versions, 100 at a time: pass back `cursor` to go on. */
  sharedList(space: string, after = '', limit = 100) {
    return this.call<{ entries: { key: string; version: number }[]; cursor: string }>('GET', `/shared/${seg(space)}?after=${encodeURIComponent(after)}&limit=${limit}`);
  }
  /** Sends a message to a friend, kept until read (500 characters, 30 days, 30 a minute). */
  sendMessage(accountId: string, text: string) {
    return this.call<{ id: number }>('POST', '/messages', { to: accountId, text });
  }
  /** Sends a message to your guild (clan). */
  sendGuildMessage(text: string) {
    return this.call<{ id: number }>('POST', '/messages', { guild: true, text });
  }
  /** Sends a message to your party (group). */
  sendPartyMessage(text: string) {
    return this.call<{ id: number }>('POST', '/messages', { party: true, text });
  }
  /** Sends a message to a public channel the hub offers (`chatChannels`: `'global'` by default). */
  sendChannelMessage(channel: string, text: string) {
    return this.call<{ id: number }>('POST', '/messages', { channel, text });
  }
  /**
   * Messages to you, your guild and your party, plus the public `channels` you ask for, after
   * `after`, oldest first; pass back `cursor` next time. Lines from players you blocked are left out.
   */
  messages(after = 0, channels: string[] = []) {
    return this.call<{ messages: MailView[]; cursor: number }>('GET', `/messages?after=${after}${channels.length ? `&channels=${encodeURIComponent(channels.join(','))}` : ''}`);
  }
  /**
   * Queues for a match: `size` players in `queue` (e.g. 'arena-2v2', 'dungeon:crypt'), close in
   * `skill`. Poll {@link matchStatus} every few seconds; when it says `matched`, take a seat in its
   * room with {@link matchRoom}. `World.rooms.match` does all of it. With `min`, whoever is there
   * is enough, `min` at least, once the first of them has waited `waitSeconds` (default 30, 600 at most).
   */
  findMatch(queue: string, size: number, skill?: number, o: { party?: boolean; min?: number; waitSeconds?: number } = {}) {
    return this.call<MatchView>('POST', '/match', { queue, size, ...(skill !== undefined ? { skill } : {}), ...(o.min !== undefined ? { min: o.min } : {}), ...(o.waitSeconds !== undefined ? { waitSeconds: o.waitSeconds } : {}), ...(o.party ? { party: true } : {}) });
  }
  /** Creates a party (you lead it; up to `max` players, default 5). You leave any party you were in. */
  createParty(max?: number) {
    return this.call<PartyView>('POST', '/party', max !== undefined ? { max } : {});
  }
  /** Your party (or null) and the party invites waiting for you. */
  party() {
    return this.call<{ party: PartyView | null; invites: { party: string; from: string }[] }>('GET', '/party');
  }
  /** Leader only: invites a player (10 minutes). */
  inviteToParty(accountId: string) {
    return this.call<{ ok: true }>('POST', '/party/invite', { to: accountId });
  }
  /** Joins a party you were invited to (leaving yours). */
  joinParty(id: string) {
    return this.call<PartyView>('POST', '/party/join', { id });
  }
  leaveParty() {
    return this.call<{ ok: true }>('POST', '/party/leave', {});
  }
  /** Leader only. */
  kickFromParty(accountId: string) {
    return this.call<PartyView>('POST', '/party/kick', { member: accountId });
  }
  /** Leader only: hands the lead to another member. */
  promoteInParty(accountId: string) {
    return this.call<PartyView>('POST', '/party/lead', { member: accountId });
  }
  /** Where your ticket stands (polling keeps it alive: 30 s without a poll and it leaves the queue). */
  matchStatus() {
    return this.call<MatchView>('GET', '/match');
  }
  /** Leaves the queue. */
  cancelMatch() {
    return this.call<{ ok: true }>('DELETE', '/match');
  }
  // ---------- Rooms with seats ----------
  /** The hub's Ed25519 public key (hex), to check seats and kicks with `verifySeat`. Asked once. */
  async hubKey(): Promise<string> {
    return (this.#hubKey ??= this.call<{ key: string }>('GET', '/key').then((r) => r.key).catch((e: unknown) => {
      this.#hubKey = undefined;
      // A hub without this route is one from before rooms with seats: say so, not "not found".
      throw e instanceof HubError && e.status === 404 ? new HubError('hub_outdated', 404) : e;
    }));
  }
  #hubKey?: Promise<string>;
  /** Creates a room of a type the hub allows (`roomTypes`); you are its owner and get the first seat. `peer`: the key you play with. */
  createRoom(peer: string, o: { type: string; visibility?: RoomVisibility; max?: number; spectators?: number; settings?: Record<string, unknown>; invite?: string[] }) {
    return this.call<RoomEntry>('POST', '/rooms', { ...o, peer, tab: this.tab });
  }
  /**
   * Enters a room by its code or an invite link's token. When it is full, a place on its waiting
   * list: ask again every few seconds (the place lapses 20 s after the last ask) until you get a seat.
   */
  joinRoom(peer: string, by: { code: string } | { link: string }, as: 'player' | 'spectator' = 'player') {
    return this.call<RoomJoin>('POST', '/rooms/join', { ...by, as, peer, tab: this.tab });
  }
  /**
   * A seat in the room of the match this account was put in (`matchStatus` says `matched`): made by
   * the first of its players that asks, for them alone. Within 2 minutes of the match.
   */
  matchRoom(peer: string, type: string) {
    return this.call<RoomJoin>('POST', '/rooms/match', { type, peer, tab: this.tab });
  }
  /** Quick play: the fullest public room of `type` with a place (and the same `mode` setting), or a new one. */
  quickPlay(peer: string, type: string, mode?: string) {
    return this.call<RoomJoin>('POST', '/rooms/quick', { type, peer, tab: this.tab, ...(mode !== undefined ? { mode } : {}) });
  }
  /** Public rooms of `type` with someone in them and not locked, fullest first (at most 50). `filter`: settings that must match. */
  rooms(type: string, filter: Readonly<Record<string, string | number | boolean>> = {}) {
    const q = [`type=${encodeURIComponent(type)}`, ...Object.entries(filter).map(([k, v]) => `s.${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)];
    return this.call<{ rooms: RoomSummary[] }>('GET', `/rooms?${q.join('&')}`);
  }
  /** A room you are in. */
  room(id: string) {
    return this.call<{ room: RoomView }>('GET', `/rooms/${id}`);
  }
  /**
   * Renews your seat (every 20 s): kept while you renew and `holdSeconds` after; 404 once it lapsed or
   * the room closed, 409 `elsewhere` once your account entered it on another device or in another tab.
   */
  renewSeat(id: string, peer: string) {
    return this.call<RoomEntry>('POST', `/rooms/${id}/seat`, { peer, tab: this.tab });
  }
  /** Leaves a room at once (or its waiting list): the place is free for the next one. Sent with `keepalive`, so it still goes out while a page closes. */
  leaveRoom(id: string) {
    return this.call<Record<string, never>>('POST', `/rooms/${id}/leave`, { tab: this.tab });
  }
  /** Owner: takes a player out (by its key or account) and voids its seat; pass the revocation on to the others. */
  kickFromRoom(id: string, player: string, ban = false) {
    return this.call<{ revoked: Revocation }>('POST', `/rooms/${id}/kick`, { player, ban });
  }
  /** Owner: nobody new enters a locked room. */
  lockRoom(id: string, locked = true) {
    return this.call<{ room: RoomView }>('POST', `/rooms/${id}/lock`, { locked });
  }
  /** Owner: hands the room to another player in it. */
  transferRoom(id: string, player: string) {
    return this.call<{ room: RoomView }>('POST', `/rooms/${id}/transfer`, { player });
  }
  /** Owner: replaces the room's settings (a JSON object of at most 4 KiB: mode, map, language…). */
  updateRoom(id: string, settings: Record<string, unknown>) {
    return this.call<{ room: RoomView }>('POST', `/rooms/${id}/settings`, { settings });
  }
  /** Owner: lets these accounts in whatever the visibility, on reserved places too. */
  inviteToRoom(id: string, accounts: string[]) {
    return this.call<{ room: RoomView }>('POST', `/rooms/${id}/invite`, { accounts });
  }
  /** An invite link's token (any member of a public or private room; the owner of the others). Default: a day, unlimited uses. */
  roomLink(id: string, o: { uses?: number; expiresIn?: number } = {}) {
    return this.call<RoomLink>('POST', `/rooms/${id}/link`, o);
  }
  /** Every room on the hub, oldest first. Permission `rooms`. */
  adminRooms(adminToken?: string, type?: string) {
    return this.call<{ rooms: AdminRoomView[] }>('GET', `/admin/rooms${type ? `?type=${encodeURIComponent(type)}` : ''}`, undefined, adm(adminToken));
  }
  /** Closes a room at once. Permission `rooms`. */
  adminCloseRoom(adminToken: string | undefined, room: string) {
    return this.call<Record<string, never>>('POST', '/admin/rooms/close', { room }, adm(adminToken));
  }

  /** Invites a friend to a room (only friends; a new invite replaces the previous one; lasts 10 minutes). */
  invite(accountId: string, room: string) {
    return this.call<{ ok: true }>('POST', '/invites', { to: accountId, room });
  }
  /** Invites received from friends, newest first. Poll it while a menu is open (every 10–20 s is plenty). */
  invites() {
    return this.call<{ invites: { from: string; room: string; at: number }[] }>('GET', '/invites');
  }
  /** Dismisses the invite from that friend (also after joining). */
  dismissInvite(accountId: string) {
    return this.call<{ ok: true }>('DELETE', `/invites/${encodeURIComponent(accountId)}`);
  }
  requestFriend(accountId: string) {
    return this.call<{ friends: FriendView[] }>('POST', `/friends/${accountId}`);
  }
  /** Renews a session that is still valid: a fresh token (already applied), for another `sessionTtl`. */
  async renewSession() {
    const r = await this.call<AuthResponse>('POST', '/auth/renew', {});
    this.token = r.token;
    return r;
  }

  /** Ends every session of this account on every device (use after a lost device or a suspected leak). */
  logoutEverywhere() {
    return this.call<{ ok: true }>('POST', '/auth/logout-all', {});
  }
  /** Changes the password; every other session ends. Returns a fresh token for this device (already applied). */
  async changePassword(password: string, newPassword: string) {
    const r = await this.call<AuthResponse>('POST', '/auth/password', { password, newPassword });
    this.token = r.token;
    return r;
  }
  /** Blocks an account: no requests from it, and it cannot tell it was blocked. Undo with `removeFriend`. */
  blockFriend(accountId: string) {
    return this.call<{ friends: FriendView[] }>('POST', `/friends/${accountId}/block`);
  }
  /**
   * Redeems an in-app purchase. iOS: the StoreKit 2 `jwsRepresentation`;
   * Android: the Play product id and purchase token. Set the purchase's
   * `appAccountToken` / `obfuscatedAccountId` to the account id before buying.
   */
  redeemPurchase(p: { provider: 'apple'; transaction: string } | { provider: 'google'; product: string; token: string }) {
    return this.call<OrderView>('POST', '/store/iap', p);
  }
  removeFriend(accountId: string) {
    return this.call<{ friends: FriendView[] }>('DELETE', `/friends/${accountId}`);
  }
  createGuild(name: string) {
    return this.call<GuildView>('POST', '/guilds', { name: name.normalize('NFC') }); // "José" with a separate accent becomes the usual one
  }
  joinGuild(id: string) {
    return this.call<GuildView>('POST', `/guilds/${id}/join`);
  }
  leaveGuild(id: string) {
    return this.call<{ ok: true }>('POST', `/guilds/${id}/leave`);
  }
  guild(id: string) {
    return this.call<GuildView>('GET', `/guilds/${id}`);
  }

  // ---------- Admin ----------
  /** Marks a node key as a judge/auditor the operator trusts (it gets standing). Admin token. */
  adminTrust(adminToken: string | undefined, key: string, trusted: boolean) {
    return this.call<{ key: string; trusted: boolean }>('POST', '/admin/trust', { key, trusted }, adm(adminToken));
  }
  /** Bans (until a time in ms, or until lifted) or lifts a ban. Permission `ban`. */
  adminBan(adminToken: string | undefined, accountId: string, banned: boolean, until?: number) {
    return this.call<AccountView>('POST', '/admin/ban', { accountId, banned, ...(until ? { until } : {}) }, adm(adminToken));
  }
  /** Mutes an account's messages until a time (ms); 0 lifts it. Permission `mute`. */
  adminMute(adminToken: string | undefined, accountId: string, until: number) {
    return this.call<{ id: string; mutedUntil: number }>('POST', '/admin/mute', { accountId, until }, adm(adminToken));
  }
  /** Ends every session of an account now (it may sign in again). Permission `kick`. */
  adminKick(adminToken: string | undefined, accountId: string) {
    return this.call<{ ok: true }>('POST', '/admin/kick', { accountId }, adm(adminToken));
  }
  /** Sets an account's roles ('admin', 'gm', 'moderator', 'tester'…). Permission `roles`. */
  adminRoles(adminToken: string | undefined, accountId: string, roles: string[]) {
    return this.call<AccountView>('POST', '/admin/roles', { accountId, roles }, adm(adminToken));
  }
  /**
   * Maintenance and the newest client version (see `HubStatusView`). Permission `maintenance`.
   * Maintenance takes everyone not allowed out at once (503 `maintenance` on their next request).
   */
  adminStatus(adminToken: string | undefined, change: {
    maintenance?: boolean; message?: string; allowRoles?: string[]; allowAccounts?: string[]; clientVersion?: string;
  }) {
    return this.call<HubStatusView>('POST', '/admin/status', change, adm(adminToken));
  }
  /** Who asks, by the admin token or its own session, and what it may do (`*`: everything). */
  adminMe(adminToken?: string) {
    return this.call<{ actor: string; may: string[] }>('GET', '/admin/me', undefined, adm(adminToken));
  }
  /** An account, by its id, one of its keys or its email. Any permission over accounts; its reports and verdicts, with `judge`. */
  adminAccount(adminToken: string | undefined, q: string) {
    return this.call<AdminAccountView>('GET', `/admin/account?q=${encodeURIComponent(q)}`, undefined, adm(adminToken));
  }
  /**
   * The accounts, the newest first, a page at a time (pass the previous page's `next` as `after`): all, or
   * those whose email, id or character's name starts with `q` (or with that device key), with a role
   * (`is: 'roles'`), banned or muted. Permission `accounts` (`roles`, for those with a role).
   */
  adminAccounts(adminToken?: string, filter: { q?: string; is?: 'roles' | 'banned' | 'muted'; after?: string; limit?: number } = {}) {
    const q = Object.entries(filter).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    return this.call<{ accounts: AdminAccountRow[]; next: string | null }>('GET', `/admin/accounts${q ? `?${q}` : ''}`, undefined, adm(adminToken));
  }
  /** The roles the hub knows and what each may do (`*`: everything). Permission `roles`. */
  adminRoleList(adminToken?: string) {
    return this.call<{ roles: Record<string, string[]> }>('GET', '/admin/roles', undefined, adm(adminToken));
  }
  /** The edge hubs the hub lists (`edges`), and how each one is doing. Permission `flags`. */
  adminEdges(adminToken?: string) {
    return this.call<{ edges: EdgeStatus[] }>('GET', '/admin/edges', undefined, adm(adminToken));
  }
  /**
   * Publishes news, an event, settings or a notice, or a new version of one (the same `id`): the one
   * before goes on until this one starts. Permission `announce` (`config` for settings), and `grant` with a gift.
   */
  adminPublish(adminToken: string | undefined, p: NewPublication) {
    return this.call<Publication>('POST', '/admin/publications', p, adm(adminToken));
  }
  /** Ends a publication: at once, or in a minute an event or a setting (every screen at the same tick). */
  adminWithdraw(adminToken: string | undefined, id: string) {
    return this.call<{ id: string }>('DELETE', `/admin/publications/${seg(id)}`, undefined, adm(adminToken));
  }
  /** What goes on, what waits and the last that ended, with how many claimed each gift. Permission `announce` or `config`. */
  adminPublications(adminToken?: string) {
    return this.call<{ publications: (Publication & { claimed?: number })[] }>('GET', '/admin/publications', undefined, adm(adminToken));
  }
  /**
   * Who is online on this hub, a page at a time (pass the previous page's `next` as `after`): each
   * player present in a room, its account and what it says about its device and connections.
   * Admin token or staff with `flags`.
   */
  adminOnline(adminToken?: string, after?: string, limit?: number) {
    const q = [after ? `after=${encodeURIComponent(after)}` : '', limit ? `limit=${limit}` : ''].filter(Boolean).join('&');
    return this.call<OnlineView>('GET', `/admin/online${q ? `?${q}` : ''}`, undefined, adm(adminToken));
  }
  /** What staff did, newest first. Permission `flags`. */
  adminLog(adminToken?: string) {
    return this.call<{ log: { at: number; actor: string; action: string; target: string; detail: string }[] }>('GET', '/admin/log', undefined, adm(adminToken));
  }
  adminFlags(adminToken?: string) {
    return this.call<{ flags: { account: string; kind: string; detail: string; at: number }[] }>(
      'GET', '/admin/flags', undefined, adm(adminToken),
    );
  }
}

/** How far apart the hub's clock and a player's may be when checking seats (60 s). */
const SEAT_SKEW_MS = 60_000;

/**
 * Whether `seat` lets `player` into `room`: signed by the hub with `hubKey`, for that room and
 * player, and not expired (60 s of clock difference allowed). Players accept only peers that bring
 * one, so the hub's limits and kicks hold even when a neighbour introduces someone.
 */
export function verifySeat(hubKey: string, seat: unknown, room: string, player: string, now = Date.now()): seat is Seat {
  if (!seat || typeof seat !== 'object') return false;
  const s = seat as Partial<Seat>;
  if (s.t !== 'seat' || s.room !== room || s.player !== player || typeof s.sig !== 'string' || typeof s.account !== 'string') return false;
  if (s.as !== 'player' && s.as !== 'spectator') return false;
  if (typeof s.at !== 'number' || typeof s.until !== 'number' || s.until + SEAT_SKEW_MS < now || s.at - SEAT_SKEW_MS > now) return false;
  const { sig, ...body } = s;
  return verifyValue(hubKey, body, sig);
}

/** Whether a list of who may not play was signed by the hub (`GET /v1/bans`), whoever brought it. */
export function verifyBans(hubKey: string, list: unknown): list is BanList {
  const x = list as Partial<BanList> | null;
  if (!x || typeof x !== 'object' || typeof x.at !== 'number' || typeof x.sig !== 'string' || !Array.isArray(x.bans) || x.bans.length > JUSTICE_RULES.bans) return false;
  if (!x.bans.every((b) => Array.isArray(b) && b.length === 2 && typeof b[0] === 'string' && /^[0-9a-f]{32}$/.test(b[0]) && typeof b[1] === 'number')) return false;
  return verifyValue(hubKey, { t: 'm2p.bans', at: x.at, bans: x.bans }, x.sig);
}

/** Whether what is published was signed by the hub (`GET /v1/publications`), whoever brought it. */
export function verifyPublications(hubKey: string, doc: unknown): doc is Publications {
  const x = doc as Partial<Publications> | null;
  if (!x || typeof x !== 'object' || typeof x.at !== 'number' || typeof x.sig !== 'string' || !Array.isArray(x.list) || x.list.length > PUBLICATION_RULES.kept) return false;
  const { at, next, list, sig } = x;
  return verifyValue(hubKey, { t: 'm2p.published', at, ...(next !== undefined ? { next } : {}), list }, sig);
}

/** Whether `r` is a kick from `room` signed by the hub: seats of `r.player` issued before `r.before` are void. */
export function verifyRevocation(hubKey: string, r: unknown, room: string): r is Revocation {
  if (!r || typeof r !== 'object') return false;
  const x = r as Partial<Revocation>;
  if (x.t !== 'revoke' || x.room !== room || typeof x.player !== 'string' || typeof x.before !== 'number' || typeof x.sig !== 'string') return false;
  const { sig, ...body } = x;
  return verifyValue(hubKey, body, sig);
}

/** A matchmaking ticket, as the hub reports it. `room`: the match's name (its players' signalling room, for a game that opens its own links). */
export type MatchView =
  | { status: 'none' }
  | { status: 'waiting'; queue: string; size: number; waiting: number; since: number }
  | { status: 'matched'; queue: string; room: string; players: string[] };

/** A message kept by the hub: to you (`to`), your guild, your party, or a public channel. */
export interface MailView { id: number; from: string; to?: string; guild?: string; party?: string; channel?: string; text: string; at: number }

/** One of the account's characters (`HubClient.characters`). */
export interface CharacterView { id: string; name: string; created: number }

/** A party: `room` is where its members connect (`HubSignaler`). */
export interface PartyView { id: string; leader: string; members: string[]; max: number; room: string }
