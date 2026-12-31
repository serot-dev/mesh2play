// Mesh2Play — developed by Serot.Dev — MIT License
/** What `createHub` takes. */
import type { Receipt } from '@mesh2play/proof';
import type { GoogleIdentity } from './auth/google';
import type { EconomyOptions } from './economy';
import type { EdgeInfo } from './edges';
import type { StoreOptions } from './payments';
import type { TurnProvider } from './turn';
import type { RoomType, WorldConfig, CatalogEntry, HubErrorCode } from './types';

/** Options of the reference hub. */
export interface HubOptions {
  /** Secret (≥ 32 chars) for session tokens, loot seeds and the beacon. */
  secret: string;
  /** Token for `/v1/admin/*` (header `x-admin-token`). Without it, only staff accounts can use admin routes. */
  adminToken?: string;
  /**
   * Staff roles → what they may do on `/v1/admin/*` with their own session. Permissions:
   * `grant`, `resolve`, `undo` (and give back), `judge` (reports, verdicts and appeals), `trust`,
   * `ban`, `mute`, `kick`, `flags` (also the staff log), `rooms`, `announce` (publish news, notices
   * and events; a gift also needs `grant`), `config` (publish the game's settings),
   * `maintenance` (also the client version), `roles`, or `*` for all. Roles without permissions
   * (`tester`, `creator`…) still count for maintenance access and for your game.
   * Default: `admin: ['*']`, `gm`: `grant`, `resolve`, `undo`, `judge`, `kick`, `announce`, `maintenance`,
   * `flags`, `rooms`; `moderator`: `ban`, `judge`, `mute`, `kick`, `flags`, `rooms`.
   */
  staffRoles?: Record<string, string[]>;
  /** Most items one account may hold (default 100,000; 0 = no limit); see `EconomyOptions.maxItems`. */
  maxItems?: number;
  /**
   * Leaderboards where the lowest score wins (lap and time-trial times, fewest moves): board
   * names, or prefixes ending in `*` (`'laps.*'`). Every other board keeps each player's highest.
   */
  lowerIsBetter?: string[];
  /**
   * Leaderboards that add up (kills, points over a season): each final `score` receipt adds its
   * score, a whole number from 1 to 10^12 (any other adds nothing), and a total never passes
   * 2^53 − 1. Board names, or prefixes ending in `*` (`'kills.*'`); highest first, unless also in
   * `lowerIsBetter`.
   */
  sumBoards?: string[];
  /**
   * Leaderboards a committee may put scores on (a race's times, signed by those who ran it): a
   * `score` receipt signed as its loot is, by two accounts at least besides its player's (a `gives`
   * of kind `'score'`), a hundred an hour for each player at most, apart from `committeeValuePerHour`.
   * Board names, or prefixes ending in `*`. Default none: scores need judges with standing. Players
   * that agree can sign one another's: give it only to boards whose places are worth nothing else.
   */
  committeeBoards?: string[];
  /**
   * Shared spaces a committee writes (`'sleep'`: what a `World` thing nobody keeps slept with):
   * there a player without standing may write a value signed by the keys of two accounts at least,
   * none a guest nor banned, each signing `{ t: 'm2p.shared', space, key, version, data }`. The same
   * trust as committee loot: give it only to spaces whose values are not worth more than that.
   */
  committeeSpaces?: string[];
  /**
   * Days a value of a committee space is kept after it was last written (default 90; 0: for good).
   * Then it reads as never written, so things nobody has come back to do not fill the space (100,000
   * keys). `World` writes a sleeping thing again when players wake it, after a week.
   */
  committeeKeepDays?: number;
  /** Open trade offers / market listings per account (default 50 / 500; 0 = no limit). */
  maxOpenTrades?: number;
  /** Members one guild may have (default 500; 0 = no limit): `/me` and `GET /guilds/:id` list them all. */
  guildMaxMembers?: number;
  maxOpenListings?: number;
  /** Rules per currency (`earnable`, `tradeable`); see `EconomyOptions.currencies`. */
  currencies?: EconomyOptions['currencies'];
  /** Fixed-rate exchanges between currencies; see `EconomyOptions.exchange`. */
  exchange?: EconomyOptions['exchange'];
  /** Markets (default: one `global`); see `EconomyOptions.markets`. */
  markets?: EconomyOptions['markets'];
  /**
   * Chat limits: longest message (default 500 characters, at most 4000), messages a sender may
   * send a minute (30), messages kept per box (200, at most 2000) and for how long (30 days, at most 365).
   */
  chatLimits?: { maxLength?: number; perMinute?: number; keep?: number; keepDays?: number };
  /** Your own rule for shop purchases, listings, bids, trades and exchanges; see `EconomyOptions.policy`. */
  economyPolicy?: EconomyOptions['policy'];
  /**
   * Guest accounts (off without this option). A guest starts at once, with no email or password
   * (`POST /v1/auth/guest`), and plays online like anyone: characters, rooms, matchmaking,
   * friends, parties, messages. Nothing a guest earns is kept by the hub until it adds an email and
   * a password (`POST /v1/auth/upgrade`): cloud saves, the economy (shop, trades, market, exchange,
   * store, loot), shared spaces and founding a guild answer 403 `guest`, receipts for a guest are
   * rejected (so guests never reach the leaderboards), and guests cannot audit. A guest unused for
   * `ttlDays` (default 7) is deleted with everything it had, and its character names are freed.
   * `perIpPerHour` (default 5) and `max` (default 100,000 guests at once) keep anyone from making
   * them by the thousand. Both hubs.
   */
  guests?: { ttlDays?: number; perIpPerHour?: number; max?: number };
  /**
   * Most players present in one signalling room at once (default 64). A player who is not in the room
   * yet is refused with `room_full` (on announce, and on a poll that would bring it back) until
   * someone leaves.
   */
  maxRoomPeers?: number;
  /**
   * Other limits by the start of the room name (the longest prefix wins), over `maxRoomPeers`. Without
   * yours, a game's mesh (`m:`) and its open world (`w:`) hold 1,000 players each, and a room with
   * seats (`r:`) as many as the biggest of `roomTypes` has, spectators too (64 at least). E.g.
   * `{ 'w:': 5000 }`.
   */
  roomLimits?: Record<string, number>;
  /**
   * Kinds of room players may create, by name (default: one type `default` with 8 players and every
   * visibility). Each sets the most players and spectators, the visibilities a creator may pick,
   * whether guests may enter, how long a dropped player's seat is kept, places reserved for staff and
   * invited players, and whether it is kept when empty. Same keys in PHP (`room_types`, snake_case).
   */
  roomTypes?: Record<string, RoomType>;
  /**
   * STUN and TURN servers for the players' direct (WebRTC) connections, handed to every signed-in
   * player by `GET /v1/ice` so the game is configured in one place, the hub. STUN lets a browser learn
   * its public address (without one, players only connect on the same network); TURN relays the
   * traffic of the few networks that allow no direct connection. Default: `DEFAULT_ICE_SERVERS`, free
   * public STUN servers; replace them with your own, or pass `[]` for none. URLs start with `stun:`,
   * `stuns:`, `turn:` or `turns:`. A TURN entry here with a fixed `username`/`credential` shows them
   * to every player: prefer `turn`, which is added to these (a plan B), never in their place.
   */
  iceServers?: { urls: string | string[]; username?: string; credential?: string }[];
  /**
   * Your edge hubs (optional): servers of yours that are always there on the players' mesh
   * (`@mesh2play/edge`). Handed to every signed-in player by `GET /v1/ice`, so a game uses them with
   * no new version: each player links with the nearest one, which introduces players to each other and
   * carries for those that cannot link. An edge hub comes in by its key (`POST /v1/auth/edge`); drawn
   * before anybody else to watch what shared things give, what it saw is kept with no limit and at once.
   */
  edges?: readonly EdgeInfo[];
  /**
   * Your TURN server with time-limited credentials (coturn's `use-auth-secret` with the same
   * `static-auth-secret`): each signed-in player gets a username `<expiry>:<account id>` and a
   * password made from `secret`, valid `ttl` seconds (default 43,200: 12 h). The secret never leaves
   * the hub, and a password copied out of the page stops working once it expires.
   */
  turn?: { urls: string[]; secret: string; ttl?: number };
  /**
   * TURN whose credentials come from a provider's API, for example `cloudflareTurn({ keyId, apiToken })`:
   * each signed-in player gets its own, short-lived ones (cached per account for half their life),
   * and the provider's key never leaves the hub. If the provider fails, players still get the STUN
   * servers (and `turn`), and the hub tries it again 30 s later. Added to `iceServers` and `turn`.
   */
  turnProvider?: TurnProvider;
  /** Google sign-in: your OAuth client id (`POST /v1/auth/google` is off without it). */
  googleClientId?: string;
  /**
   * Checks a Google ID token (default: `verifyGoogleIdToken` from `@mesh2play/hub/server`, with Google's
   * published keys). Pass your own for tests, or to verify with keys you fetch yourself.
   */
  verifyGoogle?: (credential: string, clientId: string) => Promise<GoogleIdentity | null>;
  /** Receipts worth at least this stay pending until audited (default 1000). */
  auditAboveValue?: number;
  /** Matching audits needed to finalise a pending receipt (default 1). */
  requiredAudits?: number;
  /**
   * Requests per minute (default 120): per account for signed-in requests, per client address for
   * the rest (sign-up, login, health). One address may make up to 128 times this in signed-in
   * requests: players behind one address (a home, a school, a mobile carrier's shared address)
   * each have their own limit instead of sharing one.
   */
  ratePerMinute?: number;
  /** Origins allowed by CORS (default: none → same-origin only). */
  allowedOrigins?: string[];
  /** Session lifetime in seconds (default 7 days). */
  sessionTtl?: number;
  /**
   * Reads the client IP. Default: the address the runtime gave (`toNodeHandler`, `withClientIp`);
   * with `trustedIpHeaders`, what your proxy says first (Cloudflare, Workers included, or your own).
   */
  ipOf?: (req: Request) => string;
  now?: () => number;
  /** bcrypt cost (default 12; tests use less). */
  bcryptCost?: number;
  /**
   * Edge mode: serve only `/health` and signalling, authenticated with edge
   * tickets issued by the anchor hub (same `secret`). Edge hubs need no
   * database, so you can run one per region close to the players.
   *
   * `secret` signs every session: whoever reads it from this server is anybody on your hub. Run it
   * only on a machine as well guarded as the anchor hub's (`@mesh2play/edge` has a key of its own instead).
   */
  edgeOnly?: boolean;
  /** Lifetime of edge tickets in seconds (default 900). */
  edgeTicketTtl?: number;
  /**
   * Edge hubs: URL of the anchor hub. The edge then pulls bans and erased
   * accounts every `revocationPollMs` (default 10 000) and refuses their
   * tickets at once instead of waiting for them to expire.
   */
  homeUrl?: string;
  revocationPollMs?: number;
  /** `fetch` used to reach the anchor hub (default: global fetch). */
  fetch?: typeof fetch;
  /** Longest a signalling poll may wait for a message (long-poll), in ms. Default 25 000; 0 disables it. */
  signalWaitMaxMs?: number;
  /**
   * State saved earlier with `hub.snapshot()`. The Node hub keeps everything
   * in memory; save a snapshot periodically and on shutdown, and pass it here
   * on start (see `examples/server/dev-hub.ts`). For large games use the PHP
   * hub with a real database.
   */
  restore?: string;
  /** Worlds listed by `GET /v1/worlds` (server picker). */
  worlds?: WorldConfig[];
  /** Items sold by the game itself (`GET /v1/shop`, `POST /v1/shop/buy`). */
  catalog?: CatalogEntry[];
  /** Market fee in basis points, removed from the economy (default 0). */
  marketFeeBp?: number;
  /** Default lifetime of trade offers in ms (default 600 000). */
  tradeTtlMs?: number;
  /** Real-money store: products (memberships, packs, premium currency) and payment providers. */
  store?: StoreOptions;
  /**
   * Minimum reputation a node key needs to sign receipts (judge) or audit them,
   * unless an admin marked it trusted (`POST /v1/admin/trust`). Default 100: fresh
   * accounts can therefore never mint value.
   */
  judgeMinReputation?: number;
  /**
   * Receipts signed by players without standing (a committee of the players near a shared thing,
   * giving its loot): how much value (in `economyValues` units) a player may be given with them an
   * hour. Each may sign for the others up to 20 times that (a boss gives to a whole group). Such a
   * receipt needs two signer accounts at least, none a guest. Default 0: never (receipts need
   * judges with standing).
   */
  committeeValuePerHour?: number;
  /**
   * The same, for a receipt that a witness signed too: a player the hub drew to watch the thing from
   * outside its committee (`WorldSharedOptions`, `POST /v1/signal/witness`). It is not on hold
   * either. Default 0: the hub draws no witnesses.
   */
  witnessedValuePerHour?: number;
  /**
   * What such receipts give is on hold this long, in seconds (default 60; 0: not at all): its
   * player has it and uses it at once, but it goes to no other player yet (trades, the market), nor
   * does what is bought or made with it. A little more than it takes to find a cheat, so it is
   * undone before it reaches anybody; how long is each game's choice.
   */
  committeeHoldSeconds?: number;
  /** How many days what a receipt changed is kept, so it can be undone (`POST /v1/admin/undo`; default 30; 0: never). */
  undoDays?: number;
  /** Only trusted keys (operator-run auditors) may audit. Recommended in production. */
  trustedAuditorsOnly?: boolean;
  /**
   * How much an economy receipt is worth, whatever value it declares: receipts
   * worth `auditAboveValue` or more always wait for an audit.
   */
  economyValues?: { currencies?: Record<string, number>; currency?: number; item?: number; entitlementDay?: number; permanentEntitlement?: number; modify?: number };
  /**
   * What a player sees of ANOTHER account's holdings (`GET /v1/assets?account=`):
   * `'items'` (default: for trade and inspect screens), `'all'` (balances and
   * memberships too) or `'none'`. A player always sees all of their own.
   * Balances and memberships reveal spending, so they are private by default.
   */
  publicHoldings?: 'none' | 'items' | 'all';
  /** Let any player read any other player's ledger (default false: your own account and keys, and judges/auditors). */
  publicLedger?: boolean;
  /**
   * Headers your proxy writes the player's address in, for the limits per address: `['cf-connecting-ip']`
   * behind Cloudflare, `['x-forwarded-for']` behind your own proxy (its last address is used). Name
   * only what yours writes, and only if the hub is reachable through it alone: any other header is
   * whatever the player sent.
   */
  trustedIpHeaders?: readonly string[];
  /** Extension point: called after a receipt becomes final (custom server-side mechanics). */
  hooks?: {
    /** (Also when one undone by mistake is given back.) */
    onReceiptFinal?: (receipt: Receipt, id: string) => void;
    /** A final receipt was undone (`POST /v1/admin/undo`): take back what your own mechanics gave for it. */
    onReceiptUndone?: (receipt: Receipt, id: string) => void;
  };
  /**
   * Your own endpoints, served under `/v1` after the built-in ones (the PHP hub's `extra_routes`).
   * `:name` in the path matches one segment. Return any JSON value; call `ctx.fail(status, code)`
   * for an error. Nothing of the hub changes: game-specific endpoints live in your code.
   *
   * @example
   * ```ts
   * extraRoutes: [{ method: 'GET', path: '/game/daily/:day', handler: async (ctx) => {
   *   const me = await ctx.account(); // 401 unless signed in
   *   return { day: ctx.params.day, quest: dailyQuest(me.id, ctx.params.day) };
   * } }]
   * ```
   */
  extraRoutes?: ExtraRoute[];
  /** Public chat channels players can post to and read (`POST`/`GET /v1/messages`), e.g. `['global', 'trade', 'lfg']`. Default `['global']`; `[]` for none. */
  chatChannels?: string[];
  /** Characters an account may have (`/v1/characters`), 1–100. Default 3. */
  maxCharacters?: number;
  /**
   * Devices (device keys: a browser or an app install) one account may play online from at
   * once (default 3; 0 = no limit), and tabs or windows of the game per device (default 3; 0 =
   * no limit). Checked when a game joins a room; a closed tab frees its seat 60 s after its
   * last poll.
   */
  maxDevices?: number;
  maxTabsPerDevice?: number;
}

/** One of your own endpoints (see `HubOptions.extraRoutes`). */
export interface ExtraRoute {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  handler: (ctx: {
    req: Request;
    url: URL;
    params: Record<string, string>;
    /** The signed-in account (fails with 401 otherwise, 403 if banned). */
    account: () => Promise<{ id: string; keys: string[] }>;
    /** The JSON body, with the hub's limits (64 KiB, depth, no `__proto__`). */
    body: () => Promise<unknown>;
    fail: (status: number, code: HubErrorCode) => never;
  }) => unknown;
}

/** What players see of the server: maintenance, the newest client version, when something was last published, or somebody banned. Both hubs. */
export interface HubStatus {
  /** Grows on every change: polls and `/health` carry it as `st`, so clients fetch `/status` only then. */
  rev: number;
  maintenance: boolean;
  /** Shown to players while in maintenance ("Back at 18:00"). */
  message: string;
  /** Who may still sign in and play during maintenance. */
  allowRoles: string[];
  allowAccounts: string[];
  /** The newest client version: an older client should reload (a browser game) or update. */
  clientVersion: string;
  /** When something was last published, changed or withdrawn (ms; 0: never). */
  published: number;
  /** When somebody was last banned, or a ban lifted (ms; 0: never). */
  bans: number;
}
/** Default staff roles and the actions each may perform (`*` = everything). */
export const DEFAULT_STAFF_ROLES: Record<string, string[]> = {
  admin: ['*'],
  gm: ['grant', 'resolve', 'undo', 'judge', 'kick', 'announce', 'maintenance', 'flags', 'rooms'],
  moderator: ['ban', 'judge', 'mute', 'kick', 'flags', 'rooms'],
};
