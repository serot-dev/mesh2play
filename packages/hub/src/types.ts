// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * The hub HTTP contract (v1). Every hub implementation — the TypeScript
 * reference, the PHP one for cPanel, or yours — speaks exactly this.
 * All bodies are JSON. Authenticated calls send `Authorization: Bearer <token>`.
 */
import type { Receipt, ReceiptSignature } from '@mesh2play/proof';
import type { EdgeInfo } from './edges';

/** Stable error codes returned as `{ error: code }` with a 4xx status. */
export type HubErrorCode =
  | 'bad_request' | 'unauthorized' | 'forbidden' | 'not_found' | 'conflict' | 'too_large' | 'rate_limited'
  | 'invalid_email' | 'too_short' | 'too_long' | 'too_common' | 'email_taken' | 'name_taken' | 'device_limit' | 'tab_limit' | 'invalid_credentials'
  | 'locked' | 'banned' | 'google_disabled' | 'google_invalid' | 'google_taken' | 'bad_signature'
  | 'insufficient' | 'item_locked'
  /** 409: given a short while ago by players without standing (`committeeHoldSeconds`): it can be used, but not go to another player yet. */
  | 'on_hold'
  | 'sold_out' | 'expired' | 'limit_reached' | 'provider_unavailable'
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
  /** The signalling room already holds as many players as the hub allows (`maxRoomPeers`, `roomLimits`), or a room has no spectator place left. */
  | 'room_full'
  /** 403: the room's owner locked it, or banned this account from it. */
  | 'room_locked' | 'room_banned' | 'elsewhere'
  /** Client side (status 0): the hub did not answer within `HubClientOptions.timeoutMs`. */
  | 'timeout'
  /** 503 from the PHP hub when its database is down, or (client side) any 5xx that is not JSON, e.g. a proxy's 502 page: retry later. */
  | 'unavailable'
  /** Client side: a 2xx answer that is not JSON (something other than the hub answered). */
  | 'bad_response'
  /** Client side: the hub has no `GET /v1/key`, so it has no rooms with seats: it is older than 0.5 and must be updated. */
  | 'hub_outdated';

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
   * until it adds an email and a password, or its Google account (`POST /v1/auth/upgrade`).
   */
  guest: boolean;
  /** It signs in with a password: a guest, and one made with Google, have none (to delete it, say, nothing to type). */
  hasPassword: boolean;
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

/** An account as the staff sees it (`GET /v1/admin/account`). */
export interface AdminAccountView {
  account: AccountView;
  /** Banned until then (0: until lifted); null: not banned. */
  bannedUntil: number | null;
  /** Muted until then; null: not muted. */
  mutedUntil: number | null;
  balances: Record<string, number>;
  /** How many items it has. */
  items: number;
  /** What is said of it and nobody has judged yet, and what was decided (only for staff with `judge`). */
  reports?: ReportsAbout | null;
  verdicts?: Verdict[];
}

/** An account in the staff's list (`GET /v1/admin/accounts`). */
export interface AdminAccountRow {
  id: string;
  email: string | null;
  /** When it was made (ms; 0: not known, on a Node hub from before 0.6). */
  created: number;
  guest: boolean;
  roles: string[];
  /** The names of its characters, the oldest first. */
  characters: string[];
  /** Banned until then (0: until lifted); null: not banned. */
  bannedUntil: number | null;
  /** Muted until then; null: not muted. */
  mutedUntil: number | null;
}

/** An edge hub the hub lists, and how it is doing (`GET /v1/admin/edges`). */
export interface EdgeStatus extends EdgeInfo {
  /** Whether it is in the game now. */
  up: boolean;
  /** When it last asked the hub something (ms); null: never, or not since a Node hub was started. */
  seen: number | null;
  /** When the one running now began to ask for players (ms); null: it has asked for none lately. */
  since: number | null;
  /** Players in a room through it, and the rooms they are in. */
  players: number;
  rooms: number;
  /** How many ask for players with its key at once: more than one, and you did not start both, is somebody with its secret. */
  copies: number;
}

/** `GET /v1/status`: what every player should see, from either hub. */
export interface HubStatusView {
  /** Grows on every change (polls and `/health` carry it as `st`). */
  rev: number;
  /** In maintenance: only allowed accounts and roles get in; everyone else gets 503 `maintenance`. */
  maintenance: boolean;
  /** The maintenance message ('' when not in maintenance). */
  message: string;
  /** The newest client version ('' if not set): an older client should reload or update. */
  clientVersion: string;
  /** When something was last published, changed or withdrawn (`GET /v1/publications`; 0: never). */
  published: number;
  /** When somebody was last banned, or a ban lifted (`GET /v1/bans`; 0: never). */
  bans: number;
  /** The ways in besides an email and a password: as a guest, and with Google (the hub's OAuth client id, for Google's button). Not from hubs before 0.5. */
  signIn?: { guests: boolean; google?: string };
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
  /** Its room, when the poll asked for two (`also`). */
  room?: string;
}

/** Cloud save. `T` is the shape your game stores (not validated by the hub: check it). */
export interface SaveView<T = Record<string, unknown>> {
  version: number;
  data: T;
}

/** Status of a submitted Proof-of-Play receipt. */
export type ReceiptStatus = 'final' | 'pending_audit' | 'rejected' | 'disputed' | 'undone';

/** A Proof-of-Play receipt sent to the hub with its signatures. */
export interface ReceiptSubmission {
  receipt: Receipt;
  signatures: ReceiptSignature[];
  /** Those that sign it (public keys). All must be registered, non-banned keys. */
  members: string[];
  /** For what a shared thing gave (`checkpoint`: `<draw.thing>|<gift>`): a witness the hub drew, and its signature of the receipt. */
  witness?: { draw: WitnessDraw; node: string; sig: string };
}

/** Players the hub drew to watch a shared thing from outside its committee (`POST /v1/signal/witness`). */
export interface WitnessDraw {
  thing: string;
  /** Their device keys: the first that can, watches (none: nobody to draw now). */
  by: string[];
  at: number;
  until: number;
  sig: string;
}

/** Receipt aggregation: one quorum signature set for many receipts. */
export interface ReceiptBatchSubmission {
  receipts: Receipt[];
  /** Members' signatures over `batchHeader(receipts)` (see `signBatch`). */
  signatures: ReceiptSignature[];
  members: string[];
}

/** What an edge hub asks for its players, all in one request (`HubClient.edgeRelay`; limits: `EDGE_RULES`). */
export interface EdgeRelay {
  /** 32 hex characters this edge hub made up when it started: its players' signals go to whoever has it. */
  run: string;
  /** The `cursor` of the last answer (0 at first). */
  after: number;
  /** Seconds the hub may hold the request until a signal comes, if it can. */
  wait?: number;
  /** Players in a room: they come in, or stay 60 s more. `after`: also the signals that wait for it past that id. */
  enter?: { pass: string; peer: string; room: string; tab: string; info: string; after?: number }[];
  leave?: { peer: string; room: string }[];
  send?: { pass: string; from: string; to: string; room: string; data: string }[];
  /** Rooms to read: who is there. */
  rooms?: string[];
}

/** The answer to an `EdgeRelay`, each list in the order it was asked. */
export interface EdgeRelayAnswer {
  entered: ({ mail: number; messages?: { id: number; from: string; data: string }[] } | { error: string; status: number })[];
  sent: ({ id: number } | { error: string; status: number })[];
  rooms: { peers: string[]; notes: string[]; n: number }[];
  /** Signals for players that are in through this edge hub. One may come again: they are told apart by `id`. */
  messages: { id: number; room: string; to: string; from: string; data: string }[];
  cursor: number;
  longPoll?: boolean;
  /** The revision of the hub's status. */
  st: number;
}

/** What the hub decided about a submitted receipt. */
export interface ReceiptResult {
  id: string;
  status: ReceiptStatus;
}

/** A mesh node (device key) as the hub sees it: its reputation, and whether what it signs counts as a judge's. */
export interface NodeView {
  key: string;
  reputation: number;
  canJudge: boolean;
}

/**
 * What a report says of a player: `agree`, that a node did its work well (reputation, from accounts
 * with standing); `fault`, that most of a committee found something wrong with its leader (sent by
 * `World`); the rest, what a player tells the staff of another.
 */
export type ReportKind = 'agree' | 'fault' | 'cheating' | 'abuse' | 'name' | 'other';

/** What is said of an account and nobody has judged yet (`GET /v1/admin/reports`). */
export interface ReportsAbout {
  account: string;
  total: number;
  /** Those by accounts with standing. */
  standing: number;
  /** How many of each kind. */
  kinds: Record<string, number>;
  /** When the last came. */
  at: number;
  /** The last five. */
  latest: { by: string; kind: ReportKind; detail: string; at: number; standing: boolean }[];
  /** Verdicts about this account that stand. */
  verdicts: number;
}

/** What an account was found doing. */
export type VerdictKind = 'cheating' | 'abuse' | 'name' | 'other';

/** The staff's answer to an appeal: whether the verdict stays. */
export interface AppealAnswer {
  upheld: boolean;
  text: string;
  /** Who answered ('' for the player it is about). */
  by: string;
  at: number;
}

/** What the staff decided about an account, and what came of it (`POST /v1/admin/verdict`). */
export interface Verdict {
  id: string;
  account: string;
  kind: VerdictKind;
  /** The player reads it. */
  reason: string;
  /** Who decided: `token` or an account ('' for the player it is about). */
  by: string;
  at: number;
  /** Banned with it until then (0: until lifted); absent: not banned. */
  until?: number;
  /** How many receipts it undid and has not given back (they are, if it is overturned). */
  undone: number;
  status: 'stands' | 'overturned';
  appeal?: { text: string; at: number };
  answer?: AppealAnswer;
}

/** Who may not play, signed by the hub, for players to pass on to each other (`GET /v1/bans`). */
export interface BanList {
  /** When the hub signed it: of two lists, the later one holds. */
  at: number;
  /** The mark of each banned device key (`banMark`), and until when (0: until lifted). */
  bans: [mark: string, until: number][];
  sig: string;
}

/** What giving back what was undone did (`POST /v1/admin/restore`). */
export interface RestoreReport {
  restored: { id: string; account: string }[];
  /** Not undone, already archived (`too_old`), not there, or what it took is no longer there to take (`unavailable`: a craft whose materials were spent since). */
  skipped: { id: string; reason: 'not_undone' | 'too_old' | 'not_found' | 'unavailable' }[];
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

/** Current random beacon of the hub (to draw judges nobody can predict): one value a minute, a new chain each week. */
export interface BeaconView {
  /** The week of the chain (weeks since 1970): a `BeaconVerifier` serves for one. */
  season: number;
  /** The minute of the season, from 1. */
  epoch: number;
  value: string;
  commitment: string;
}

/** One row of a leaderboard. */
export interface LeaderboardEntry {
  /** The account, whichever of its devices it played on. */
  player: string;
  score: number;
  /** The name of its first character, if it has one. */
  name?: string;
}

/** A leaderboard, best first; those with the same score one after another, always in the same order. */
export interface LeaderboardView {
  entries: LeaderboardEntry[];
  /** The player that asks: its score and its place (1: the first), though it is not among `entries`. */
  mine?: { score: number; place: number };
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
  /** On hold until then (ms): it can be used, but goes to no other player yet (`committeeHoldSeconds`). */
  until?: number;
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
  /** Of the balances, how much is on hold (it can be spent, but not go to another player yet), and when the last of it is free. */
  held?: Record<string, { amount: number; until: number }>;
  /** What the account owes: something undone after it was spent. Taken from what it earns next. */
  owed?: Record<string, number>;
}

/** What undoing receipts did, or would do (`preview`). */
export interface UndoReport {
  /** The receipts undone: those asked for, newest first, and those that used up something they made. */
  undone: { id: string; account: string }[];
  /** Items taken, and from whom. */
  items: { uid: string; kind: string; owner: string }[];
  /** Sales undone with them, the last first: what each buyer got back from whoever it had paid, and the market's fee. */
  refunds: { from: string; to: string; currency: string; amount: number; fee: number }[];
  /** Items somebody had paid for that could not be paid back whole: they stay with their owner, and the first seller loses what it was paid. */
  kept: { uid: string; kind: string; owner: string; seller: string; paid: { currency: Record<string, number>; items: string[] } }[];
  /** Money taken from each account (refunds apart), and what it now owes (it had spent it). */
  money: { account: string; currency: string; taken: number; owed: number }[];
  /** Leaderboard entries as they are now (null: none). */
  boards: { board: string; player: string; score: number | null }[];
  /** Items that could not be put back as they were (gone, or another player's now). */
  lost: string[];
  skipped: { id: string; reason: 'not_found' | 'not_final' | 'undone' | 'too_old' }[];
  /** More of the account's receipts since then are left: ask again. */
  more: boolean;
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

// ------------------------------------------------------------ publications

/**
 * What the staff publishes for the players: `news` (something to read), `event` (something that
 * happens from one time to another, with its own settings), `config` (settings of the game) and
 * `notice` (a line everybody sees now).
 */
export type PublicationType = 'news' | 'event' | 'config' | 'notice';

/** A text, or one for each language (`{ en: 'Hello', es: 'Hola' }`; the others read the English one, or the first in order). */
export type Texts = string | Readonly<Record<string, string>>;

/**
 * Who a publication is for (everybody without it): every condition given must hold. It is worked
 * out by each player's game, and the publication itself can be read by anyone: never a secret.
 */
export interface Audience {
  /** The player's language: `'es'` is also `'es-MX'`. */
  languages?: readonly string[];
  devices?: readonly ('phone' | 'tablet' | 'computer')[];
  /** The game's version: `'1.4'` is also `'1.4.2'`. */
  versions?: readonly string[];
  /** Roles of the account (`tester`). */
  roles?: readonly string[];
  /** Worlds of the game (`joinWorld({ world })`). */
  worlds?: readonly string[];
  /** What only the game knows of its player (`country:es`, `level:50`), any of them. */
  tags?: readonly string[];
  /** This share of the accounts, 0 to 100, always the same ones: raising it only adds players. */
  percent?: number;
}

/** What the staff publishes (`HubClient.adminPublish`). */
export interface NewPublication {
  /** Publishing the same id again changes it (a new version). */
  id: string;
  type: PublicationType;
  /** When it starts, ms (default: now). An `event` or a `config` starts a minute after it is published at the earliest. */
  from?: number;
  /** When it ends, ms (an `event` always has it; the others may last until withdrawn). */
  until?: number;
  audience?: Audience;
  title?: Texts;
  body?: Texts;
  /** Your game's own data: the settings of an `event` or a `config`, a picture's address, a link. */
  content?: Readonly<Record<string, unknown>>;
  /** What each account may claim once while it lasts (`claimGift`). */
  gift?: Grant;
}

export interface Publication extends NewPublication {
  /** 1, and one more each time it is published again. */
  version: number;
  from: number;
}

/**
 * Everything published now, starting within the hour or ended a moment ago, signed by the hub
 * (`GET /v1/publications`): players pass it on. Check it with `verifyPublications`.
 */
export interface Publications {
  /** When it was made (the hub's time, ms): the newer one is the good one. */
  at: number;
  /** When something else will be in it, if anything waits. */
  next?: number;
  list: Publication[];
  sig: string;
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

/** Who may enter a room: anyone (`public`), whoever has its code or a link (`private`), the owner's friends, the owner's guild, or only those invited by name. */
export type RoomVisibility = 'public' | 'private' | 'friends' | 'guild' | 'invite';

/** A kind of room, set by the game owner (`HubOptions.roomTypes`, `room_types` in PHP). Room creators choose within it. */
export interface RoomType {
  /** Most players (1 to 10,000). */
  max: number;
  /** Most spectators, apart from the players (default 0). Spectators watch: they do not act. */
  spectators?: number;
  /** Visibilities a creator may pick; the first is the default. */
  visibility: readonly RoomVisibility[];
  /** Guests without an account may enter (default true). */
  guests?: boolean;
  /** Seconds a seat is kept for a player who stopped renewing it (default 60, 5 to 3600). */
  holdSeconds?: number;
  /** Player places kept for staff and players invited by name (default 0). */
  reserved?: number;
  /** Kept on the hub when empty, with its owner, settings and bans (a guild hall, a player's world). */
  persistent?: boolean;
}

/**
 * Permission to be in a room, signed by the hub with its Ed25519 key (`GET /v1/key`). Players in a
 * room accept only whoever brings a valid one (`verifySeat`). Valid 10 minutes; renewed every 20 s.
 */
export interface Seat {
  t: 'seat';
  room: string;
  account: string;
  /** The player's key: its id in the mesh. */
  player: string;
  as: 'player' | 'spectator';
  at: number;
  until: number;
  sig: string;
}

/** A kicked player's seats issued before `before` are void. Signed by the hub; peers pass it on. */
export interface Revocation {
  t: 'revoke';
  room: string;
  player: string;
  before: number;
  sig: string;
}

export interface RoomMember {
  account: string;
  player: string;
  as: 'player' | 'spectator';
  since: number;
  /** Has not renewed its seat for 30 s: reconnecting, its seat kept for `holdSeconds`. */
  away: boolean;
}

/** A room as its members see it. */
export interface RoomView {
  id: string;
  /** Six characters to type or say (no 0/O, 1/I). */
  code: string;
  type: string;
  visibility: RoomVisibility;
  /** The owner's account: kicks, locks, edits settings, hands the room over. */
  owner: string;
  max: number;
  spectators: number;
  reserved: number;
  locked: boolean;
  persistent: boolean;
  settings: Record<string, unknown>;
  /** Raised on every change. */
  rev: number;
  /** Oldest first. */
  members: RoomMember[];
  invited: string[];
  /** Players on the waiting list. */
  waiting: number;
  /** Recent kicks, to pass on to peers. */
  revoked: Revocation[];
}

/** A public room in `GET /v1/rooms?type=…`. */
export interface RoomSummary {
  id: string;
  code: string;
  type: string;
  players: number;
  spectators: number;
  max: number;
  settings: Record<string, unknown>;
}

/** Inside a room: what it looks like and this player's seat. */
export interface RoomEntry {
  room: RoomView;
  seat: Seat;
}

/** Joining a room: a seat, or a place on its waiting list (ask again every few seconds). */
export type RoomJoin = RoomEntry | { waiting: { room: string; position: number } };

/** An invite link's token: put it in your game's address; `rooms.join` takes it. */
export interface RoomLink {
  link: string;
  until: number;
  /** Uses left; null: unlimited until it expires. */
  uses: number | null;
}

/** A room as staff see it in `GET /v1/admin/rooms`. */
export interface AdminRoomView extends RoomSummary {
  visibility: RoomVisibility;
  owner: string;
  locked: boolean;
  persistent: boolean;
  created: number;
  waiting: number;
}
