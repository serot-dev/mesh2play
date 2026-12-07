// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * The hub HTTP contract (v1). Every hub implementation — the TypeScript
 * reference, the PHP one for cPanel, or yours — speaks exactly this.
 * All bodies are JSON. Authenticated calls send `Authorization: Bearer <token>`.
 */
import type { Receipt, ReceiptSignature } from '@mesh2play/trust';

/** Version of the hub HTTP API, the prefix of every route (`/v1/...`). */
export const HUB_API_VERSION = 'v1';

/** Stable error codes returned as `{ error: code }` with a 4xx status. */
export type HubErrorCode =
  | 'bad_request' | 'unauthorized' | 'forbidden' | 'not_found' | 'conflict' | 'too_large' | 'rate_limited'
  | 'invalid_email' | 'too_short' | 'too_long' | 'too_common' | 'email_taken' | 'name_taken' | 'device_limit' | 'tab_limit' | 'invalid_credentials'
  | 'locked' | 'banned' | 'google_disabled' | 'google_invalid' | 'bad_signature'
  | 'insufficient' | 'item_locked' | 'sold_out' | 'expired' | 'limit_reached' | 'provider_unavailable'
  | 'invalid_purchase'
  /** 500: something failed inside the hub (it is in the server's log, never in the answer). */
  | 'internal'
  /** PHP hub not set up yet (503: run install.php) or on a PHP older than 8.3 (500). */
  | 'not_installed' | 'php_8.3_required' | 'php_64bit_required'
  /** 503: the server is in maintenance (read `GET /v1/status` for the message). */
  | 'maintenance'
  /** 403: a moderator muted this account for a while. */
  | 'muted'
  /** 409: this currency cannot be used here (not tradeable, or not accepted on that market). */
  | 'not_accepted'
  /** 409: a bid below the auction's `minBid`. */
  | 'too_low'
  /** Guests (`HubOptions.guests`): 400 not enabled on this hub, 503 the hub has as many as it allows, 403 a guest cannot do this (it keeps nothing until it upgrades), 409 upgrading an account that is not a guest. */
  | 'guests_disabled' | 'guests_full' | 'guest' | 'not_guest'
  /** The signalling room already holds as many players as the hub allows (`maxRoomPeers`, `roomLimits`). */
  | 'room_full'
  /** Client side (status 0): the hub did not answer within `HubClientOptions.timeoutMs`. */
  | 'timeout'
  /** 503 from the PHP hub when its database is down, or (client side) any 5xx that is not JSON, e.g. a proxy's 502 page: retry later. */
  | 'unavailable'
  /** Client side: a 2xx answer that is not JSON (something other than the hub answered). */
  | 'bad_response';

/** An account as the hub returns it. */
export interface AccountView {
  id: string;
  email: string | null;
  /** Registered device public keys (Ed25519, hex). */
  keys: string[];
  banned: boolean;
  /** Staff and other roles ('admin', 'gm', 'moderator', 'tester', 'creator'…), sorted. */
  roles: string[];
  /**
   * A guest account (`POST /v1/auth/guest`): plays online, but the hub keeps nothing it earns
   * until it adds an email and a password (`POST /v1/auth/upgrade`).
   */
  guest: boolean;
}

/** A page of `GET /v1/admin/online`: who is in a room on this hub now, by room and key. */
export interface OnlineView {
  /** Players present on this hub now (all pages). */
  total: number;
  players: {
    room: string;
    peer: string;
    /** The account the key belongs to (null if it was erased meanwhile). */
    account: string | null;
    guest: boolean;
    /** What the player says about its device and connections (`describeConnections`), '' if nothing. */
    info: string;
  }[];
  /** Pass as `after` for the next page; null on the last one. */
  next: string | null;
}

/** `GET /v1/status`: what every player should see, from either hub. */
export interface HubStatusView {
  /** Grows on every change (polls and `/health` carry it as `st`). */
  rev: number;
  /** In maintenance: only allowed accounts and roles get in; everyone else gets 503 `maintenance`. */
  maintenance: boolean;
  /** The maintenance message ('' when not in maintenance). */
  message: string;
  /** A notice for everyone ('' for none), shown until `noticeUntil` (0 = until cleared). */
  notice: string;
  noticeUntil: number;
  /** The newest client version ('' if not set): an older client should reload or update. */
  clientVersion: string;
}

/** Answer to a successful login or registration: the session token and the account. */
export interface AuthResponse {
  token: string;
  account: AccountView;
}

/** A signalling message waiting in a room (WebRTC offers, answers, candidates). */
export interface SignalMessage {
  id: number;
  from: string;
  data: string;
}

/** Cloud save. `T` is the shape your game stores (not validated by the hub: check it). */
export interface SaveView<T = Record<string, unknown>> {
  version: number;
  data: T;
}

/** Status of a submitted Proof-of-Play receipt. */
export type ReceiptStatus = 'final' | 'pending_audit' | 'rejected' | 'disputed';

/** A Proof-of-Play receipt sent to the hub with its tribunal signatures. */
export interface ReceiptSubmission {
  receipt: Receipt;
  signatures: ReceiptSignature[];
  /** Tribunal members (public keys). All must be registered, non-banned keys. */
  members: string[];
}

/** Receipt aggregation: one quorum signature set for many receipts. */
export interface ReceiptBatchSubmission {
  receipts: Receipt[];
  /** Members' signatures over `batchHeader(receipts)` (see `signBatch`). */
  signatures: ReceiptSignature[];
  members: string[];
}

/** Short-lived ticket accepted by edge hubs for signalling. */
export interface EdgeTicket {
  ticket: string;
  /** Unix seconds. */
  expires: number;
}

/** What the hub decided about a submitted receipt. */
export interface ReceiptResult {
  id: string;
  status: ReceiptStatus;
}

/** A mesh node (device key) as the hub sees it: reputation and whether it may host. */
export interface NodeView {
  key: string;
  reputation: number;
  canHost: boolean;
}

/** Seed the hub reveals for a sealed loot box, so every peer rolls the same loot. */
export interface LootReveal {
  boxId: string;
  /** How many times this box was claimed before (the seed changes only after a claim). */
  n: number;
  /** Seed for the loot roll (hex). Same until claimed: retrying, reloading or renaming nothing re-rolls it. */
  seed: string;
}

/** Offline session sent to the hub when the player gets back online. */
export interface OfflineSyncRequest {
  /** Checkpoint (state hash) the offline session started from. */
  checkpoint: string;
  /** Head of the hash-chained attempt log. */
  head: string;
  /** Number of entries in the chain. */
  length: number;
  /** When an earlier sync's answer was lost: the head and length sent then… */
  from?: { head: string; length: number };
  /** …and the entries added since (at most 5,000), so the hub can check this session continues it. */
  entries?: unknown[];
}

/** What the hub decided about an offline session. */
export interface OfflineSyncResult {
  accepted: boolean;
  /** `true` when another, different session was already submitted from the same checkpoint. */
  flagged: boolean;
  /** How many distinct sessions this account submitted from that checkpoint. */
  branches: number;
}

/** Current random beacon of the hub (used to pick tribunals nobody can predict). */
export interface BeaconView {
  epoch: number;
  value: string;
  commitment: string;
}

/** One row of a leaderboard. */
export interface LeaderboardEntry {
  player: string;
  score: number;
}

/** A world (shard/realm) the game offers, from the hub's configuration. */
export interface WorldConfig {
  /** Room prefix: rooms named `${id}` or `${id}:…` belong to this world. */
  id: string;
  name: string;
  /** Free-form region tag shown to players (e.g. 'eu', 'na', 'global'). */
  region?: string;
  /** Soft cap shown as "full" (the game decides what to do). */
  capacity?: number;
}

/** A world (virtual server) with its live population. */
export interface WorldView extends WorldConfig {
  /** Players announced in this world's rooms on this hub right now. */
  online: number;
  full: boolean;
}

/** A final receipt credited to a player, in the order it became final. */
export interface LedgerEntry {
  seq: number;
  id: string;
  receipt: Receipt;
}

/** A guild as the hub returns it. */
export interface GuildView {
  id: string;
  name: string;
  owner: string;
  members: string[];
}

/** A friend-list entry and its status. */
export interface FriendView {
  account: string;
  /** `blocked` is only ever shown to the account that blocked. */
  status: 'pending_in' | 'pending_out' | 'friends' | 'blocked';
}

export type { Receipt, ReceiptSignature };

// ----------------------------------------------------------------- economy

/** An owned item (sword, potion, house plot, sofa…). */
export interface ItemView {
  uid: string;
  owner: string;
  kind: string;
  attrs: Record<string, unknown>;
  /** Why it cannot move right now: `trade:<id>`, `market:<id>`, `in:<container>` — or null. */
  locked: string | null;
}

/** Current holdings of an account: answered from indexed tables, never by scanning the ledger. */
export interface AssetsView {
  account: string;
  /** Pass as `after` to get the next page of items (null = last page). */
  next: string | null;
  /** Currencies and counters (gold, gems, xp…), never negative. */
  balances: Record<string, number>;
  items: ItemView[];
  /** Active entitlements (memberships, passes, unlocks): id → expiry in Unix ms, or null if permanent. */
  entitlements: Record<string, number | null>;
}

/** A price in a currency, in its smallest unit. */
export interface Price {
  currency: string;
  amount: number;
}

/** A shop entry from the hub configuration (prices cannot be changed by clients). */
export interface CatalogEntry {
  sku: string;
  kind: string;
  price: Price;
  attrs?: Record<string, unknown>;
  /** Only one can ever exist (a numbered house plot); the first buyer gets it. */
  unique?: boolean;
}

/** A shop product and whether it can be bought right now. */
export interface ShopEntry extends CatalogEntry {
  available: boolean;
}

/** One side of a trade. */
export interface Bundle {
  items?: string[];
  currency?: Record<string, number>;
}

/** A trade offer between two players. */
export interface TradeView {
  id: string;
  from: string;
  to: string;
  /** What `from` gives (held in escrow while the offer is open). */
  give: Bundle;
  /** What `from` wants from `to`. */
  get: Bundle;
  status: 'open' | 'done' | 'cancelled' | 'expired';
  /** Unix ms. */
  expires: number;
}

/** A market listing. */
export interface ListingView {
  id: string;
  seller: string;
  uid: string;
  kind: string;
  attrs: Record<string, unknown>;
  price: Price;
  /** `expired`: an auction that ended without bids (the item went back to the seller). */
  status: 'open' | 'sold' | 'cancelled' | 'expired';
  buyer: string | null;
  /** The market it is on (`global` unless the game uses several). */
  market: string;
  /** The seller's note ('' for none). */
  note: string;
  /** Null for a fixed price; for an auction, the start price is `price`. `bidder` is shown only to the bidder and the seller. */
  auction: { endsAt: number; bid: number | null; bidder: string | null; buyout: number | null; minBid: number } | null;
}

/**
 * One item inside or attached to another (composition). The same model covers
 * furniture in a house (`x`, `y`, `rot`), parts of a car or a mount (`slot`:
 * "engine", "saddle"), blocks of a base (`x`, `y`, `z`), or a chest (no fields).
 */
export interface ContentEntry {
  uid: string;
  /** Named slot, unique within the container ("engine", "head", "wheel.fl"). */
  slot?: string;
  x?: number;
  y?: number;
  z?: number;
  /** Degrees, 0–359. */
  rot?: number;
}

/** Contents of a container (chest, house, bank…) and its version. */
export interface ContentsView {
  container: string;
  owner: string;
  version: number;
  entries: ContentEntry[];
}

// ------------------------------------------------------------ real-money store

/** What a purchase or an admin grant gives. */
export interface Grant {
  add?: Record<string, number>;
  items?: { kind: string; attrs?: Record<string, unknown> }[];
  /** Entitlement id → days (0 = permanent). Buying again extends the expiry. */
  entitle?: Record<string, number>;
}

/** A product sold for real money (from the hub configuration). */
export interface Product {
  id: string;
  name: string;
  /** Amount in minor units (cents) and ISO currency, e.g. `{ amount: 499, currency: 'eur' }`. */
  price: { amount: number; currency: string };
  grants: Grant;
  /** Maximum purchases per account (e.g. 1 for a starter pack). */
  limit?: number;
  /** App Store product id that buys this product (in-app purchase on iOS/macOS). */
  apple?: string;
  /** Google Play product id that buys this product. */
  google?: string;
  /** Google Play: `subscription` for auto-renewing products (default `product`). */
  googleType?: 'product' | 'subscription';
}

/** A real-money purchase order and its status. */
export interface OrderView {
  id: string;
  account: string;
  product: string;
  provider: string;
  /** `over_limit`: paid but the product's purchase limit was already reached — refund it (admin flag). */
  status: 'pending' | 'fulfilled' | 'refunded' | 'over_limit';
  amount: number;
  currency: string;
  created: number;
}
