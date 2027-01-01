// Mesh2Play — developed by Serot.Dev — MIT License
import { z } from 'zod';
import { canonicalJson, rateKey, toHex, fromHex, toBase64, toBase64Url, fromBase64 } from '@mesh2play/core';
import { verifyGoogleIdToken, type GoogleIdentity } from './auth/google';
import { checkPasswordPolicy, hashPassword, verifyPassword } from './auth/passwords';
import { LoginThrottle } from './auth/throttle';
import { AttemptChain, MerkleTree, evaluateBatch, evaluateReceipt, publicKeyOf, receiptId, sha256, signValue, verifyValue, type AttemptEntry, type Receipt } from '@mesh2play/proof';
import { keyProof } from './client';
import { ADMIN_PAGE, ADMIN_PAGE_HEADERS } from './admin-page';
import type { AccountView, BanList, BeaconView, CatalogEntry, FriendView, Grant, HubErrorCode, LedgerEntry, Publication, Publications, ReceiptStatus, RestoreReport, RoomType, UndoReport, VerdictKind, WitnessDraw, WorldConfig } from './types';
import { mostSeats, ROOM_RULES, RoomBook, WORLD_PLAYERS, type RoomCaller } from './rooms';
import { EDGE_HELLO_MS, edgeHello, checkEdges, type EdgeInfo } from './edges';
import { WITNESS_RULES, drawSigned, verifyDraw } from './witness';
import { PUBLICATION_RULES, PublicationBook, isFor, soonest } from './publications';
import { JUSTICE_RULES, Justice, banMark, ownVerdict, verdictView, type StoredVerdict } from './justice';
import { ECONOMY_RULES, Economy, type Applied, type EconomyOptions } from './economy';
import { parseState, refill, stringifyState } from './persist';
import { GooglePlay, verifyAppleJws, verifyAppleTransaction, type VerifiedPurchase } from './iap';
import { hmacHex, safeEqual, stripeCheckout, verifyStripeSignature, type StoreOptions } from './payments';
import { DEFAULT_ICE_SERVERS, type IceServer } from './ice';
import type { TurnProvider } from './turn';

/** Receipt kinds that change holdings (subject to judge rules and value floors). */
const ECONOMY_KINDS = new Set(['grant', 'consume', 'modify', 'transact']);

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

/** Keys per shared space; a player's own spaces together: 1,000 keys and 4 MiB (the same in the PHP hub). */
const SHARED_KEYS = 100_000, PLAYER_KEYS = 1000, PLAYER_BYTES = 4 * 1024 * 1024;
/** The `sector` of a receipt for a committee's gift: its `checkpoint` says which, and it is kept once, whoever signs it. */
const GIFT_SECTOR = -1;
/** Kinds of the ledger lines that say a receipt was undone, or given back: only the hub writes them. */
const HUB_KINDS: ReadonlySet<string> = new Set(['undo', 'restore']);
/** A value of a shared space, its version, and when it was written (`committeeKeepDays`; none: before 0.5). */
type SharedValue = { version: number; data: unknown; at?: number };
/** What a player may sign for others an hour, in times what one may be given (`committeeValuePerHour`): a group of twenty that all win as much as they may. As the PHP hub. */
const SIGNS = 20;
/** Scores a player may be given an hour by players without standing, on the boards of `committeeBoards`. As the PHP hub. */
const SCORES = 100;
/** Writes each signer account makes a minute at most in committee spaces (`committeeSpaces`), as the PHP hub. */
const COSIGNED_PER_MINUTE = 30;

interface Mail {
  id: number;
  from: string;
  to?: string;
  guild?: string;
  party?: string;
  channel?: string;
  text: string;
  at: number;
}
/** Messages: 500 characters, 30 days, 200 per box, 30 a minute per sender. Same in the PHP hub. */
// Chat limits are hub options (`chatLimits`); the defaults are 500 characters, 30 a minute, 200 kept for 30 days.
/**
 * Control and direction characters (fake lines, reversed text, invisible spaces): replaced by
 * spaces, as in the PHP hub. The zero-width joiner and non-joiner (U+200D, U+200C) and the
 * left/right marks (U+200E, U+200F) stay: Persian words, Indic conjuncts and emoji such as 👨‍👩‍👧
 * are written with them, and a mark cannot reorder text the way the overrides can.
 */
// eslint-disable-next-line no-control-regex
const UNSAFE_TEXT = /[\u0000-\u001f\u007f-\u009f\u200b\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/g;
/** Text people will read: unsafe characters become spaces, outer spaces go, 1–`max` characters. */
const cleanText = (t: string, max: number): string | null => {
  const c = t.replace(UNSAFE_TEXT, ' ').replace(/^ +| +$/g, '');
  return c && [...c].length <= max ? c : null;
};
/** The same where it may be left empty. */
const optionalText = (t: string | undefined, max: number): string | null => (t === undefined || !t.replace(UNSAFE_TEXT, ' ').replace(/^ +| +$/g, '') ? '' : cleanText(t, max));

/** A character of an account: its name is unique on the hub, and it has a save of its own. */
interface Character {
  id: string;
  name: string;
  created: number;
  save: { version: number; data: unknown };
}

interface Party {
  id: string;
  leader: string;
  members: string[];
  max: number;
}

interface Ticket {
  /** Who plays: the account that queued, or its whole party. */
  members: string[];
  queue: string;
  size: number;
  skill: number;
  joined: number;
  seen: number;
  room?: string;
  players?: string[];
  matchedAt?: number;
}

/** A ticket waits 30 s without a poll before it leaves its queue; a match is shown for 2 min. */
const MATCH_IDLE = 30_000, MATCH_KEEP = 120_000;
/** How far apart in skill players may be: 100, widening by 10 per second the oldest has waited. */
const matchWindow = (waitedMs: number) => 100 + Math.floor(waitedMs / 1000) * 10;
const randomHex = (bytes: number) => toHex(crypto.getRandomValues(new Uint8Array(bytes)));

interface Account {
  id: string;
  email: string | null;
  hash: string | null;
  googleSub: string | null;
  keys: string[];
  /** Keys retired to make room for a new device: still this account's (old receipts, no one else may claim them), no longer active. */
  retired?: string[];
  banned: boolean;
  sv: number;
  /** Staff and other roles ('admin', 'gm', 'moderator', 'tester'…). */
  roles?: string[];
  /** A temporary ban ends at this time (ms); unset = until lifted. */
  bannedUntil?: number;
  /** When it was banned (ms): the newest go first in the signed list of who may not play. */
  bannedAt?: number;
  /** Cannot send messages until this time (ms). */
  mutedUntil?: number;
  /** A guest account (no email or password yet): see `HubOptions.guests`. */
  guest?: boolean;
  /** A guest's last request (ms): unused for `guests.ttlDays`, it is deleted. */
  seen?: number;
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
/** A role name: lower-case letters, digits, `_` and `-`, up to 24 (same rule in PHP). */
const ROLE = /^[a-z][a-z0-9_-]{0,23}$/;

class Fail extends Error {
  /** `more`: said with the code (`HubError.more`). */
  constructor(readonly status: number, readonly code: HubErrorCode, readonly more: Record<string, unknown> = {}) {
    super(code);
  }
}
/** Largest request body either hub reads (signed webhooks); JSON routes allow 64 KiB, saves and purchases 80 KiB. */
const MAX_BODY = 512 * 1024;

/** Client addresses given by the runtime, out of reach of request headers (which anyone can set). */
const clientIps = new WeakMap<Request, string>();
/**
 * Tells the hub the client's address for this request, as the runtime knows it: Bun
 * (`server.requestIP(req)?.address`), Deno (`info.remoteAddr.hostname`). `toNodeHandler` does it
 * for you. Without an address (or `ipOf` / `trustedIpHeaders`), every client shares one
 * rate-limit bucket.
 */
export function withClientIp(req: Request, ip: string | null | undefined): Request {
  if (ip) clientIps.set(req, ip);
  return req;
}
/** Flags kept for the admin (newest first); same number in the PHP hub. */
const MAX_FLAGS = 10_000;
/** More accounts than this that signalled the same attacked players: it points to nobody. */
const ATTACK_SUSPECTS = 5;
/** Offline branches remembered per checkpoint; more than one is already flagged. */
const MAX_BRANCHES = 16;
/** Loot boxes and offline sessions remembered per account: their names are the player's word, and each takes a place for ever. */
const MAX_MARKS = 10_000;

const fail = (status: number, code: HubErrorCode, more?: Record<string, unknown>): never => {
  throw new Fail(status, code, more);
};

const enc = new TextEncoder();

/** The text inside a base64url token part. */
const textOf = (s: string) => new TextDecoder().decode(fromBase64(s));

/**
 * The one email rule of both hubs (after trimming and lower-casing): a
 * dot-atom local part of at most 64 characters, a domain of DNS labels with a
 * real top-level domain (letters, or punycode `xn--`), 254 characters in all.
 */
const EMAIL = /^(?=.{1,64}@)[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;
/** What PHP's trim() removes from both ends: space, tab, newline, return, NUL, vertical tab. */
// eslint-disable-next-line no-control-regex
const PHP_TRIM = /^[ \t\n\r\0\x0B]+|[ \t\n\r\0\x0B]+$/g;

/**
 * How both hubs compare emails: trimmed as PHP's trim() does and only A–Z lowered (PHP's
 * strtolower). JavaScript's toLowerCase also turned the Kelvin sign "K" into "k".
 */
const emailKey = (raw: string): string => raw.replace(PHP_TRIM, '').replace(/[A-Z]+/g, (c) => c.toLowerCase());

/** Is this a plausible e-mail address (shape and length only; nothing is sent)? */
const validEmail = (email: string): boolean => email.length <= 254 && EMAIL.test(email);

/** Deepest nesting of arrays/objects in a JSON text (strings are skipped). */
function nesting(text: string): number {
  let depth = 0, max = 0, inStr = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (inStr) {
      if (c === 92) i++; // backslash: skip the escaped char
      else if (c === 34) inStr = false;
    } else if (c === 34) inStr = true;
    else if (c === 91 || c === 123) max = Math.max(max, ++depth);
    else if (c === 93 || c === 125) depth--;
  }
  return max;
}

/**
 * Latin, Greek and Cyrillic mixed in one name: "Аdmin" with a Cyrillic А looks exactly like "Admin"
 * and is another name. One of the three per name (any of them with CJK, Arabic… is fine). Same rule in PHP.
 */
const mixedScripts = (s: string) => [/\p{Script=Latin}/u, /\p{Script=Greek}/u, /\p{Script=Cyrillic}/u].filter((r) => r.test(s)).length > 1;
/**
 * A guild or character name: 3–24 characters (code points, as PHP's mb_strlen counts them) of
 * letters, digits, spaces, `_` and `-`, trimmed of the same characters PHP's trim() removes.
 * A letter may carry up to 3 combining marks: Hindi, Bengali, Tamil and Arabic names need them
 * (निखिल, محمّد were refused), and more than 3 is "Zalgo" text drawn over the rest of the screen.
 * Not after a Latin, Greek or Cyrillic letter, which have precomposed forms: "José" typed with a
 * separate accent would be a second "José" that looks the same (`HubClient` sends names in NFC).
 */
const NAME = /^(?:\p{L}\p{M}{0,3}|[\p{N} _-])+$/u;
const LGC_MARK = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]\p{M}/u;
const DisplayName = z.string().max(96)
  .transform((s) => s.replace(PHP_TRIM, ''))
  .refine((s) => [...s].length >= 3 && [...s].length <= 24 && NAME.test(s) && !LGC_MARK.test(s) && !mixedScripts(s));

/** A UTF-16 surrogate without its pair: not a character, and invalid in JSON for the PHP hub. */
const LONE_SURROGATE = /\p{Cs}/u;

/**
 * Reference hub: a single `fetch(request) → response` handler that runs on
 * Node 20+, Bun, Deno, Cloudflare Workers (in one Durable Object: examples/server/cloudflare-worker.ts)… State is kept in memory, which is
 * perfect for development, tests and small games; the PHP hub persists it in
 * MySQL/PostgreSQL/SQLite with the exact same API.
 *
 * @example
 * ```ts
 * const hub = createHub({ secret: process.env.HUB_SECRET! });
 * // Node: http.createServer(toNodeHandler(hub.fetch))   Bun: Bun.serve({ fetch: hub.fetch })
 * ```
 */
export function createHub(o: HubOptions) {
  if (!o.secret || o.secret.length < 32) throw new Error('createHub: secret must be at least 32 characters');
  const now = o.now ?? (() => Date.now());
  const ttl = o.sessionTtl ?? 7 * 24 * 3600;
  const key = crypto.subtle.importKey('raw', enc.encode(o.secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const hmac = async (msg: string) => toHex(await crypto.subtle.sign('HMAC', await key, enc.encode(msg)));
  const throttle = new LoginThrottle({ now });

  const utf8 = new TextEncoder();
  // ----- state -----
  const FRIEND_LIMITS = { friends: 1000, pendingOut: 100, pendingIn: 500, blocked: 1000 };
  const accounts = new Map<string, Account>();
  const keyOwner = new Map<string, string>();
  const reputation = new Map<string, number>();
  const presence = new Map<string, Map<string, number>>(); // room → peer → expiresAt
  /** What each player says about its device and connections (`room|peer` → text), for `GET /v1/admin/online`. */
  const peerInfo = new Map<string, string>();
  const inbox = new Map<string, { id: number; from: string; data: string; at: number }[]>(); // room|peer
  // Who signalled whom (peer → account → when), kept 10 min, and peers reported as under attack.
  // Signalling is the only way to learn a player's address, so an account that signalled every
  // attacked player just before the attacks is the likely attacker. No addresses are stored.
  const contacts = new Map<string, Map<string, number>>();
  const attacked = new Map<string, { at: number; by: string }>(); // peer → when and which account reported it
  /** Signals are numbered from the time the hub starts: after a restart, still past the last one any player has seen. */
  let signalSeq = now();
  const waiters = new Map<string, Set<() => void>>(); // room|peer → long-polls waiting
  /**
   * The status changed: a few of the polls waiting end now, so somebody knows at once (players tell
   * each other what was published); the rest as they end by themselves, not everybody asking at the
   * same moment.
   */
  const wakeSome = () => {
    const all = [...waiters.values()], step = Math.max(1, Math.floor(all.length / 16));
    for (let i = 0; i < all.length; i += step) for (const wake of [...all[i]!]) wake();
  };
  /** Accounts whose edge tickets are void (banned or erased) → when, in ms. */
  const revocations = new Map<string, number>();
  let revokedFetchedAt = -Infinity;
  /** The anchor hub's clock at the last answer that arrived: the next pull starts there (a minute early). */
  let revokedSince = 0;
  const saves = new Map<string, { version: number; data: unknown }>();
  const characters = new Map<string, Character[]>(); // account → its characters, oldest first
  const seats = new Map<string, Map<string, Map<string, number>>>(); // account → device key → tab → expires
  const receipts = new Map<string, { r: Receipt; status: ReceiptStatus; members: string[]; audits: number; auditors: Set<string>; mismatches?: number }>();
  const loot = new Map<string, number>();
  const offline = new Map<string, Set<string>>();
  const offlineLen = new Map<string, number>(); // `${account}|${checkpoint}|${head}` → its length
  const boards = new Map<string, Map<string, number>>();
  /** The best 100 of each board, kept until its next score: sorting 50,000 players on every read took 16 ms of the one thread. */
  const boardTop = new Map<string, { player: string; score: number }[]>();
  const friends = new Map<string, Map<string, FriendView['status']>>();
  // Room invites: receiver → sender → invite. One per pair (a new one replaces it), 10 minutes,
  // only between friends (so a block or an unfriend hides them at once). Not in snapshots.
  const invites = new Map<string, Map<string, { room: string; at: number }>>();
  const INVITE_TTL = 600_000;
  // Matchmaking: one ticket per account. Not in snapshots (players queue again after a restart).
  const tickets = new Map<string, Ticket>(); // by the account that queued (a party's leader)
  const parties = new Map<string, Party>();
  const partyOf = new Map<string, string>();
  const partyInvites = new Map<string, Map<string, number>>(); // account → party → when invited
  const guilds = new Map<string, { id: string; name: string; owner: string; members: string[] }>();
  const guildOf = new Map<string, string>();
  // The hub's Ed25519 key, made from its secret (edge hubs share it): seats and kicks are signed
  // with it, so players check them without asking the hub. `GET /v1/key` hands out the public half.
  const hubSeed = hmac('ed25519|hub-key');
  const hubPublic = hubSeed.then(publicKeyOf);
  const roomBook = new RoomBook({
    types: o.roomTypes, now, fail,
    sign: async (v) => signValue(await hubSeed, v),
    areFriends: (a, b) => friends.get(a)?.get(b) === 'friends',
    guildOf: (a) => guildOf.get(a),
  });
  // Messages that wait for their reader: to a friend (box `a:<account>`) or to a guild (box `g:<guild>`).
  const boxes = new Map<string, Mail[]>();
  const mailSeq = { n: 0 };
  // Shared data: what a world keeps between sessions (chunks of a map, a town's buildings…).
  const shared = new Map<string, Map<string, SharedValue>>(); // space → key → value
  const flags: { account: string; kind: string; detail: string; at: number }[] = [];
  const lim = (v: number | undefined, def: number, max: number) => (v === undefined ? def : Number.isSafeInteger(v) && v >= 1 && v <= max ? v : (() => { throw new Error('Invalid chatLimits'); })());
  const MAIL_MAX = lim(o.chatLimits?.maxLength, 500, 4000), MAIL_PER_MINUTE = lim(o.chatLimits?.perMinute, 30, 10_000);
  const MAIL_BOX = lim(o.chatLimits?.keep, 200, 2000), MAIL_TTL = lim(o.chatLimits?.keepDays, 30, 365) * 86_400_000;
  /** Send times per sender in the last minute (chat rate limit). */
  const sentAt = new Map<string, number[]>();
  const status: HubStatus = { rev: 0, maintenance: false, message: '', allowRoles: ['admin', 'gm', 'moderator'], allowAccounts: [], clientVersion: '', published: 0, bans: 0 };
  /** What staff did (newest last; the last 1000 kept), same in the PHP hub. */
  const staffLog: { at: number; actor: string; action: string; target: string; detail: string }[] = [];
  const buckets = new Map<string, { tokens: number; at: number }>();

  const span = (v: number | undefined, def: number, unit: number, name: string) => {
    if (v !== undefined && !(Number.isFinite(v) && v >= 0 && v * unit <= 36_500 * 86_400_000)) throw new Error(`Invalid ${name}`);
    return (v ?? def) * unit;
  };
  const undoMs = span(o.undoDays, 30, 86_400_000, 'undoDays');
  const holdMs = span(o.committeeHoldSeconds, 60, 1000, 'committeeHoldSeconds');
  const economy = new Economy({
    catalog: o.catalog,
    marketFeeBp: o.marketFeeBp,
    tradeTtlMs: o.tradeTtlMs,
    maxItems: o.maxItems,
    maxOpenTrades: o.maxOpenTrades,
    maxOpenListings: o.maxOpenListings,
    currencies: o.currencies,
    exchange: o.exchange,
    markets: o.markets,
    policy: o.economyPolicy,
    undoMs,
    now,
    uuid: () => crypto.randomUUID(),
    fail,
    flag: (account, kind, detail) => flag({ account, kind, detail, at: now() }),
    accountExists: (id) => accounts.has(id),
  });

  const view = (a: Account): AccountView => ({ id: a.id, email: a.email, keys: [...a.keys], banned: isBanned(a), roles: [...(a.roles ?? [])].sort(), guest: a.guest === true, hasPassword: !!a.hash });
  /** Banned now? A temporary ban that ran out is lifted here. */
  function isBanned(a: Account): boolean {
    if (a.banned && a.bannedUntil && a.bannedUntil <= now()) {
      a.banned = false;
      delete a.bannedUntil;
    }
    return a.banned;
  }
  /** Full admins (`*`) always get in: nobody can lock the admins out with maintenance. */
  const fullAdmin = (roles: readonly string[] = []) => roles.some((r) => Object.hasOwn(o.staffRoles ?? DEFAULT_STAFF_ROLES, r) && (o.staffRoles ?? DEFAULT_STAFF_ROLES)[r]!.includes('*'));
  /** During maintenance only allowed accounts and roles get in (503 `maintenance` for the rest). */
  const mayEnter = (id: string, roles: readonly string[] = []) =>
    !status.maintenance || status.allowAccounts.includes(id) || roles.some((r) => status.allowRoles.includes(r)) || fullAdmin(roles);
  const gate = (a: { id: string; roles?: string[] }) => {
    if (!mayEnter(a.id, a.roles)) fail(503, 'maintenance');
  };
  /** Whether a name is in a list of names and prefixes ending in `*`. */
  const listed = (list: readonly string[] | undefined, name: string) => (list ?? []).some((p) => (p.endsWith('*') ? name.startsWith(p.slice(0, -1)) : name === p));
  const publicStatus = () => ({ rev: status.rev, maintenance: status.maintenance, message: status.maintenance ? status.message : '', clientVersion: status.clientVersion, published: status.published, bans: status.bans });

  async function issue(a: Account) {
    const payload = toBase64Url(JSON.stringify({ sub: a.id, v: a.sv, exp: Math.floor(now() / 1000) + ttl }));
    return `${payload}.${await hmac(`token|${payload}`)}`;
  }

  /** `payload.signature` from `Authorization: Bearer …`; anything else (a third part, a trailing dot) is no token, as in the PHP hub. */
  const bearer = (req: Request): [string?, string?] => {
    const parts = (req.headers.get('authorization')?.replace(/^Bearer /, '') ?? '').split('.');
    return parts.length === 2 ? [parts[0], parts[1]] : [];
  };

  /** Whether the account may be used at all: if not, it is told which one it is (to ask why, and appeal). */
  const notBanned = (a: Account): void => {
    if (isBanned(a)) fail(403, 'banned', { account: a.id });
  };

  async function authed(req: Request): Promise<Account> {
    const [payload, sig] = bearer(req);
    if (!payload || !sig || !safeEqual(await hmac(`token|${payload}`), sig)) fail(401, 'unauthorized');
    let claims: { sub: string; v: number; exp: number };
    try {
      claims = JSON.parse(textOf(payload!));
    } catch {
      return fail(401, 'unauthorized');
    }
    const a = accounts.get(claims.sub);
    if (!a || claims.exp * 1000 < now()) fail(401, 'unauthorized');
    notBanned(a!); // (a ban ends its sessions: it is told why, not only that this one is over)
    if (a!.sv !== claims.v) fail(401, 'unauthorized');
    if (a!.guest) {
      // A guest unused for too long is gone, whatever its token says.
      if ((a!.seen ?? 0) + guestTtl < now()) {
        erase(a!);
        fail(401, 'unauthorized');
      }
      a!.seen = now();
    }
    gate(a!);
    return a!;
  }

  /** Signed in with a full account: what keeps progress on the hub is not for guests (403 `guest`). */
  async function member(req: Request): Promise<Account> {
    const a = await authed(req);
    if (a.guest) fail(403, 'guest');
    return a;
  }

  const ownsKey = (a: { keys: string[] }, k: unknown): string => {
    if (typeof k !== 'string' || !a.keys.includes(k)) fail(403, 'forbidden');
    return k as string;
  };

  /** Edge ticket: short-lived, stateless proof of "account X owns keys K". */
  async function issueTicket(a: Account) {
    const exp = Math.floor(now() / 1000) + (o.edgeTicketTtl ?? 900);
    const payload = toBase64Url(JSON.stringify({ t: 'edge', sub: a.id, keys: a.keys, iat: now(), exp, r: a.roles ?? [] }));
    return { ticket: `${payload}.${await hmac(`edge|${payload}`)}`, expires: exp };
  }

  const revoke = (account: string) => revocations.set(account, now());
  /**
   * The anchor hub's clock minus this edge's clock, learnt from the anchor hub's answers. A request is signed
   * with the anchor hub's time: it accepts 60 s either way, and an edge whose clock was further off
   * (a small machine without NTP) was refused every time and silently stopped hearing of bans.
   */
  let homeOffset = 0;
  /** Signs edge hub ↔ anchor hub requests with the shared secret (valid for 60 s). */
  const edgeAuth = async () => {
    const ts = now() + homeOffset;
    return `Edge ${ts}.${await hmac(`revocations|${ts}`)}`;
  };
  /** Edge hubs: refresh the revocation list from the anchor hub (fails open: tickets still expire). */
  async function pullRevocations() {
    // A clock set back (NTP, or a machine without a battery-backed clock) must not stop the polls until it catches up.
    const since = now() - revokedFetchedAt;
    if (!o.homeUrl || (since >= 0 && since < (o.revocationPollMs ?? 10_000))) return;
    revokedFetchedAt = now();
    try {
      // From the last answer that arrived, by the anchor hub's own clock: counting from the last
      // attempt lost every ban made during an outage longer than a minute.
      const homeBase = o.homeUrl.replace(/\/$/, '');
      const ask = async () => (o.fetch ?? fetch)(`${homeBase}/v1/edge/revocations?since=${Math.max(0, revokedSince - 60_000)}`, { headers: { authorization: await edgeAuth() }, signal: AbortSignal.timeout(5000) });
      let res = await ask();
      if (res.status === 401) {
        // Perhaps our clock: read the anchor hub's (public /health) and try once more.
        const h = (await (await (o.fetch ?? fetch)(`${homeBase}/v1/health`, { signal: AbortSignal.timeout(5000) })).json()) as { time?: number };
        if (typeof h.time === 'number' && Number.isFinite(h.time)) {
          const off = h.time - now();
          if (Math.abs(off) > 30_000 && Math.abs(off - homeOffset) > 30_000) console.warn(`mesh2play edge hub: this machine's clock is ${Math.round(off / 1000)} s off the anchor hub's; using the anchor hub's time (set up NTP)`);
          homeOffset = off;
          res = await ask();
        }
      }
      if (!res.ok) return;
      const { revocations: list, status: home, now: homeNow } = (await res.json()) as { revocations: { account: string; at: number }[]; status?: HubStatus; now?: number };
      for (const r of list.slice(0, 100_000)) if (typeof r.account === 'string' && Number.isFinite(r.at)) revocations.set(r.account, Math.max(r.at, revocations.get(r.account) ?? 0));
      // An edge hub follows the anchor hub's status.
      if (home && typeof home.rev === 'number' && typeof home.maintenance === 'boolean') {
        const newer = home.rev !== status.rev;
        for (const k of Object.keys(status) as (keyof HubStatus)[]) if (home[k] !== undefined) (status as unknown as Record<string, unknown>)[k] = home[k];
        if (newer) wakeSome();
      }
      if (typeof homeNow === 'number' && Number.isFinite(homeNow)) revokedSince = homeNow;
    } catch {
      /* home unreachable: keep the last list */
    }
  }

  /** Signalling accepts a session token (anchor hub) or an edge ticket (any hub sharing the secret). */
  async function signalAuth(req: Request): Promise<{ id: string; keys: string[] }> {
    const [payload, sig] = bearer(req);
    if (payload && sig && safeEqual(await hmac(`edge|${payload}`), sig)) {
      let ok: { id: string; keys: string[]; roles: string[] } | undefined;
      try {
        const c = JSON.parse(textOf(payload)) as { t: string; sub: string; keys: string[]; iat?: number; exp: number; r?: string[] };
        if (c.t === 'edge' && Array.isArray(c.keys) && c.exp * 1000 >= now()) {
          await pullRevocations();
          const at = revocations.get(c.sub);
          if (at === undefined || at < (c.iat ?? 0)) ok = { id: c.sub, keys: c.keys, roles: Array.isArray(c.r) ? c.r.filter((x) => typeof x === 'string') : [] };
        }
      } catch {
        /* fall through */
      }
      if (!ok) fail(401, 'unauthorized');
      if (!mayEnter(ok!.id, ok!.roles)) fail(503, 'maintenance');
      return { id: ok!.id, keys: ok!.keys };
    }
    if (o.edgeOnly) fail(401, 'unauthorized');
    return authed(req);
  }

  /** No address for this request: every such client shares one bucket ('local'); said once, so it is noticed. */
  let warnedNoIp = false;
  const noClientIp = () => {
    if (!warnedNoIp && !(globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.VITEST) {
      warnedNoIp = true;
      console.warn('mesh2play hub: no client IP for a request, so every such client shares one rate limit. Use toNodeHandler, withClientIp(req, ip), ipOf or trustedIpHeaders (behind a proxy).');
    }
    return 'local';
  };
  /**
   * The account a request is signed in as (session token or edge ticket, signature checked), for
   * its rate limit; `null` for the rest.
   */
  async function signedInAs(req: Request): Promise<string | null> {
    const [payload, sig] = bearer(req);
    if (!payload || !sig || payload.length > 4096) return null;
    if (!safeEqual(await hmac(`token|${payload}`), sig) && !safeEqual(await hmac(`edge|${payload}`), sig)) return null;
    try {
      const sub = (JSON.parse(textOf(payload)) as { sub?: unknown }).sub;
      return typeof sub === 'string' && sub.length <= 64 ? sub : null;
    } catch {
      return null;
    }
  }
  /**
   * Signed in: the account's bucket at three times the rate (a player in a room polls every 2 s,
   * bridges and handshakes on top), and the address's at 128 times (8 shares of 16: five players in
   * one share still each get their own pace). Otherwise the
   * address's, at the rate itself: sign-ups and logins cost a password hash each.
   */
  async function rateLimitFor(req: Request, addr: string) {
    const cap = o.ratePerMinute ?? 120;
    const who = await signedInAs(req);
    if (who === null) return rateLimit([[rateKey(addr), cap]]);
    // The address's share in 8 buckets by the account's last hex digit, as the PHP hub keeps it (8 rows, not one hot row).
    const shard = /[0-9a-f]$/i.test(who) ? parseInt(who.slice(-1), 16) % 8 : 0;
    rateLimit([[`ip+${rateKey(addr)}#${shard}`, cap * 16], [`a:${who}`, cap * 3]]);
  }
  /** Takes one token from each bucket, or none if any is empty (429). */
  function rateLimit(list: [string, number][]) {
    const t = now();
    const refilled = list.map(([key, cap]) => {
      const b = buckets.get(key) ?? { tokens: cap, at: t };
      // A clock set back (NTP) used to drain the bucket and block an honest client for as long.
      return [key, { tokens: Math.min(cap, b.tokens + (Math.max(0, t - b.at) / 60_000) * cap), at: Math.max(b.at, t) }] as const;
    });
    const ok = refilled.every(([, b]) => b.tokens >= 1);
    for (const [key, b] of refilled) buckets.set(key, { tokens: b.tokens - (ok ? 1 : 0), at: b.at });
    if (!ok) fail(429, 'rate_limited');
    if (buckets.size > 100_000) {
      // Bounded memory: a bucket idle for a minute is full again, the same as no bucket.
      for (const [k, v] of buckets) if (t - v.at >= 60_000) buckets.delete(k);
      if (buckets.size > 100_000) for (const k of [...buckets.keys()].slice(0, 50_000)) buckets.delete(k);
    }
  }

  /** Expired signalling state is dropped at most once a minute, so rooms and inboxes cannot pile up. */
  let sweptAt = 0;
  function sweep() {
    const t = now();
    if (t - sweptAt < 60_000) return;
    sweptAt = t;
    for (const room of [...presence.keys()]) if (!alive(room).size) presence.delete(room);
    for (const [k, q] of inbox) {
      const live = q.filter((m) => m.at > t - 120_000);
      if (live.length) inbox.set(k, live);
      else inbox.delete(k);
    }
    for (const [p, c] of contacts) {
      for (const [acc, at] of c) if (at < t - 600_000) c.delete(acc);
      if (!c.size) contacts.delete(p);
    }
    for (const [p, r] of attacked) if (r.at < t - 600_000) attacked.delete(p);
    for (const [to, m] of invites) {
      for (const [from, i] of m) if (i.at < t - INVITE_TTL) m.delete(from);
      if (!m.size) invites.delete(to);
    }
    for (const [to, m] of partyInvites) {
      for (const [id, at] of m) if (at <= t - INVITE_TTL || !parties.has(id)) m.delete(id);
      if (!m.size) partyInvites.delete(to);
    }
    for (const [id, x] of tickets) if (x.room ? x.matchedAt! < t - MATCH_KEEP : x.seen < t - MATCH_IDLE) tickets.delete(id);
    roomBook.sweep();
    for (const [acc, devices] of seats) {
      for (const [d, tabs] of devices) {
        for (const [x, exp] of tabs) if (exp < t) tabs.delete(x);
        if (!tabs.size) devices.delete(d);
      }
      if (!devices.size) seats.delete(acc);
    }
    for (const k of [...boxes.keys()]) box(k); // drops messages past their 30 days
  }

  /** Keeps the newest flags only (admin evidence; the PHP hub keeps the same number). */
  const flag = (f: { account: string; kind: string; detail: string; at: number }) => {
    flags.push(f);
    if (flags.length > MAX_FLAGS) flags.splice(0, flags.length - MAX_FLAGS);
  };

  function rep(k: string) {
    return reputation.get(k) ?? 0;
  }

  // ----- judges & auditors -----
  const trusted = new Set<string>();
  const opinions = new Map<string, number>(); // account | node → what its `agree` gave
  const justice = new Justice();
  const publications = new PublicationBook();
  /** Publication id → the accounts that claimed its gift. */
  const claims = new Map<string, Set<string>>();
  const minJudge = o.judgeMinReputation ?? 100;
  const edges = checkEdges(o.edges ?? []);
  const edgeKeys: ReadonlySet<string> = new Set(edges.map((a) => a.key));
  /** Who watched what a receipt gives, from outside its committee. */
  type Witnessed = { readonly account: string; readonly edge: boolean };
  const eligibleKey = (k: string) => trusted.has(k) || rep(k) >= minJudge;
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

  /** Final receipts in order, indexed per player (so reading one ledger never scans everyone's). */
  const ledger = { seq: 0, archivedBefore: 0, byPlayer: new Map<string, { seq: number; id: string; at: number }[]>() };
  /** Receipts moved out by `archive()`: only their ids stay, so they can never be credited twice. */
  const archivedIds = new Set<string>();
  const known = (id: string) => receipts.get(id) ?? (archivedIds.has(id) ? { status: 'final' as ReceiptStatus } : undefined);
  const beneficiary = (r: Receipt) => (accounts.has(r.player) ? r.player : (keyOwner.get(r.player) ?? r.player));
  const enter = (owner: string, id: string) => {
    const list = ledger.byPlayer.get(owner) ?? [];
    ledger.byPlayer.set(owner, list);
    list.push({ seq: ++ledger.seq, id, at: now() });
  };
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
  /** A `score` receipt, on its leaderboard: its player's, whichever of its devices it played on. */
  function scoreOf(id: string, player: string, { kind, data }: Receipt) {
    // Board names up to 64 bytes, as in the PHP hub (a longer one was kept here and dropped there).
    if (kind === 'score' && typeof data.board === 'string' && utf8.encode(data.board).length <= 64 && Number.isSafeInteger(data.score)) {
      const b = boards.get(data.board) ?? new Map<string, number>();
      const score = data.score as number, was = b.get(player) ?? null, next = scored(data.board, was, score);
      if (next !== null) b.set(player, next);
      boards.set(data.board, b);
      boardTop.delete(data.board);
      economy.note(id, player, { board: { name: data.board, player, score, was } });
    }
  }
  /** What a leaderboard shows for a player that had `was` (null: nothing) after one more score. */
  const scored = (board: string, was: number | null, s: number): number | null => {
    if (!summed(board)) return ascending(board) ? Math.min(was ?? Infinity, s) : Math.max(was ?? -Infinity, s);
    return s >= 1 && s <= 1e12 && (was ?? 0) + s <= Number.MAX_SAFE_INTEGER ? (was ?? 0) + s : was;
  };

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

  /** A board where the lowest score wins (`lowerIsBetter`). */
  const ascending = (board: string) => listed(o.lowerIsBetter, board);
  /** A board that adds up (`sumBoards`). */
  const summed = (board: string) => listed(o.sumBoards, board);

  /** The beacon's chain of this season: another one every week, or the week before would tell what comes. */
  let beaconChain: { season: number; values: string[] } | undefined;
  async function beacon(): Promise<BeaconView> {
    const N = 10_080; // a season: a week of one-minute epochs, from 1 (0 is the commitment)
    const minute = Math.floor(now() / 60_000), season = Math.floor(minute / N), epoch = (minute % N) + 1;
    if (beaconChain?.season !== season) {
      const values = new Array<string>(N + 1);
      values[N] = sha256(await hmac(`beacon-seed|${season}`));
      for (let i = N - 1; i >= 0; i--) values[i] = sha256(fromHex(values[i + 1]!)); // same rule as BeaconVerifier
      beaconChain = { season, values };
    }
    return { season, epoch, value: beaconChain.values[epoch]!, commitment: beaconChain.values[0]! };
  }

  // ----- schemas -----
  // Passwords: at most 200 bytes of input (the policy then allows 72), counted in bytes as in the PHP hub.
  const Password = z.string().max(200).refine((s) => utf8.encode(s).length <= 200);
  const Creds = z.object({ email: z.string().max(254), password: Password });
  /** Policy for a new password. A NUL character is refused: bcrypt implementations disagree on it. */
  const newPasswordOk = (pw: string) => {
    if (pw.includes('\0')) fail(400, 'bad_request');
    const problem = checkPasswordPolicy(pw);
    if (problem) fail(400, problem);
  };
  const Peer = z.string().regex(/^[0-9a-f]{64}$/);
  const Room = z.string().min(1).max(64).regex(/^[\w.:-]+$/);
  const PublicationId = z.string().regex(PUBLICATION_RULES.id);
  /** At most `max` characters, as PHP counts them (an emoji is one). */
  const upTo = (max: number, min = 0) => z.string().refine((s) => s.length >= min && s.length <= max * 2 && [...s].length <= max);
  /** A text for players, in one language or several, cleaned as chat is (a body keeps its lines); left out if empty. */
  const PublicationText = (max: number, lines = false) => {
    const clean = (t: string, ctx: { addIssue(i: { code: 'custom'; message: string }): void }) => {
      const out = (lines ? t.replace(/\r\n?/g, '\n').split('\n') : [t]).map((l) => optionalText(l, max));
      const all = out.join('\n').replace(/^\n+|\n+$/g, '');
      if (out.includes(null) || [...all].length > max) ctx.addIssue({ code: 'custom', message: 'too_long' });
      return all;
    };
    const Text = upTo(max * 4).transform(clean);
    return z.union([Text, z.record(z.string().regex(/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$/), Text).refine((r) => Object.keys(r).length <= PUBLICATION_RULES.languages && Object.values(r).every(Boolean))])
      .transform((t) => (typeof t === 'string' ? t : Object.keys(t).length ? t : ''));
  };
  const Some = z.array(upTo(64, 1)).min(1).max(50);
  const NewPublicationBody = z.object({
    id: PublicationId, type: z.enum(PUBLICATION_RULES.types),
    from: z.number().int().safe().min(0).optional(), until: z.number().int().safe().min(0).optional(),
    audience: z.object({
      languages: Some.optional(), devices: z.array(z.enum(['phone', 'tablet', 'computer'])).min(1).max(3).optional(), versions: Some.optional(),
      roles: Some.optional(), worlds: Some.optional(), tags: Some.optional(), percent: z.number().min(0).max(100).optional(),
    }).strict().optional(),
    title: PublicationText(PUBLICATION_RULES.title).optional(), body: PublicationText(PUBLICATION_RULES.body, true).optional(),
    content: z.record(z.string(), z.unknown()).optional(), gift: z.record(z.string(), z.unknown()).optional(),
  }).strict();

  type Handler = (req: Request, url: URL, params: string[]) => Promise<unknown>;
  const routes: [string, RegExp, Handler][] = [];
  const extra = (o.extraRoutes ?? []).map((route) => {
    const names: string[] = [];
    const re = new RegExp(`^/v1${route.path.replace(/:(\w+)/g, (_, n: string) => (names.push(n), '([^/]{1,200})'))}$`);
    return { route, names, re };
  });
  // Path parameters: the same patterns as the PHP hub (matched before decoding).
  const PARAM: Record<string, string> = { id: '[\\w-]{1,36}', uid: '[^/]{1,200}', hash: '[0-9a-f]{64}', board: '[^/]{1,64}', space: '[\\w.:-]{1,64}', key: '[\\w.:-]{1,128}' };
  const route = (method: string, path: string, h: Handler) => {
    const re = path.replace(/:(\w+)/g, (_, n: string) => {
      if (!PARAM[n]) throw new Error(`route ${path}: unknown parameter :${n}`); // a typo would match nothing
      return `(${PARAM[n]})`;
    });
    routes.push([method, new RegExp(`^/v1${re}$`), h]);
  };
  /** Integer query parameter, same rule as the PHP hub: missing → `def`, not an integer → 400. */
  const qInt = (url: URL, name: string, def: number): number => {
    const v = url.searchParams.get(name);
    if (v === null) return def;
    return /^-?\d{1,15}$/.test(v) ? Number(v) : fail(400, 'bad_request');
  };
  /** String query parameter, same rule as the PHP hub: longer than `max` bytes → 400. */
  const qStr = (url: URL, name: string, max: number): string | undefined => {
    const v = url.searchParams.get(name);
    return v === null ? undefined : utf8.encode(v).length <= max ? v : fail(400, 'bad_request');
  };
  /** Percent-decodes a path parameter like PHP's rawurldecode, refusing invalid UTF-8. */
  const decodeParam = (v: string) => {
    try {
      return decodeURIComponent(v);
    } catch {
      return fail(400, 'bad_request');
    }
  };
  const strictUtf8 = new TextDecoder('utf-8', { fatal: true });
  const body = async <T>(req: Request, schema: z.ZodType<T>, max = 64 * 1024): Promise<T> => {
    const bytes = new Uint8Array(await req.arrayBuffer());
    if (bytes.length > max) fail(413, 'too_large'); // bytes, like the PHP hub
    // Invalid UTF-8 is refused (as PHP's json_decode does), not silently turned into U+FFFD; a
    // leading byte-order mark is skipped in both hubs.
    let text: string;
    try {
      text = strictUtf8.decode(bytes);
    } catch {
      return fail(400, 'bad_request');
    }
    // Same rules as the PHP hub: at most 31 nested arrays/objects, no
    // `__proto__` keys (they would be dropped or change prototypes in JavaScript)
    // and no keys starting with NUL.
    if (nesting(text) > 31) fail(400, 'bad_request');
    let json: unknown;
    try {
      json = JSON.parse(text || '{}', (k, v: unknown) => {
        if (k === '__proto__' || k.charCodeAt(0) === 0) throw new Error('key'); // PHP cannot hold keys starting with NUL either
        if (LONE_SURROGATE.test(k) || (typeof v === 'string' && LONE_SURROGATE.test(v))) throw new Error('utf16'); // half a character: PHP refuses it too
        return v;
      });
    } catch {
      return fail(400, 'bad_request');
    }
    const r = schema.safeParse(json);
    if (!r.success) fail(400, 'bad_request');
    return r.data!;
  };

  // ----- health & accounts -----
  route('GET', '/health', async () => ({ ok: true, version: 'v1', time: now(), st: status.rev }));
  /** Public: maintenance and its message, the newest client version, when something was last published, and the ways in. */
  route('GET', '/status', async () => ({ ...publicStatus(), signIn: { guests: !!o.guests, ...(o.googleClientId ? { google: o.googleClientId } : {}) } }));

  route('POST', '/auth/register', async (req) => {
    if (status.maintenance) fail(503, 'maintenance');
    const { email: raw, password } = await body(req, Creds);
    const email = emailKey(raw);
    if (!validEmail(email)) fail(400, 'invalid_email');
    newPasswordOk(password);
    const taken = () => [...accounts.values()].some((a) => a.email === email);
    if (taken()) fail(409, 'email_taken');
    const hash = await hashPassword(password, o.bcryptCost ?? 12);
    // Checked again after the (slow) hash: ten sign-ups at once with one email made ten accounts.
    if (taken()) fail(409, 'email_taken');
    const a: Account = { id: crypto.randomUUID(), email, hash, googleSub: null, keys: [], banned: false, sv: 0 };
    accounts.set(a.id, a);
    return { token: await issue(a), account: view(a) };
  });

  route('POST', '/auth/login', async (req) => {
    const { email: raw, password } = await body(req, Creds);
    const email = emailKey(raw);
    const lockKey = `email:${email}`;
    if (throttle.lockedFor(lockKey)) fail(429, 'locked');
    throttle.fail(lockKey); // counted before the slow comparison, or many at once would all be let through
    const a = [...accounts.values()].find((x) => x.email === email);
    if (!(await verifyPassword(password, a?.hash, o.bcryptCost ?? 12)) || !a) fail(401, 'invalid_credentials');
    throttle.succeed(lockKey);
    notBanned(a!);
    gate(a!);
    return { token: await issue(a!), account: view(a!) };
  });

  /** Who a Google credential says it is; and the account that Google user has here, if any. */
  async function googleUser(credential: string) {
    if (!o.googleClientId) fail(400, 'google_disabled');
    const id = (await (o.verifyGoogle ?? verifyGoogleIdToken)(credential, o.googleClientId!)) ?? fail(401, 'google_invalid');
    return { ...id!, account: [...accounts.values()].find((x) => x.googleSub === id!.sub) };
  }
  /** The email an account gets from Google: a verified one, valid by the one rule of both hubs, that no account has (never merged with it). */
  const googleEmail = (id: GoogleIdentity) => {
    // (The verifier lower-cases with JavaScript's rules, which differ from PHP's.)
    const key = id.emailVerified && id.email ? emailKey(id.email) : null;
    return key && validEmail(key) && ![...accounts.values()].some((x) => x.email === key) ? key : null;
  };
  const Credential = z.object({ credential: z.string().max(4096) });

  route('POST', '/auth/google', async (req) => {
    const id = await googleUser((await body(req, Credential)).credential);
    let a = id.account;
    if (!a && status.maintenance) fail(503, 'maintenance');
    if (!a) {
      a = { id: crypto.randomUUID(), email: googleEmail(id), hash: null, googleSub: id.sub, keys: [], banned: false, sv: 0 };
      accounts.set(a.id, a);
    }
    notBanned(a);
    gate(a);
    return { token: await issue(a), account: view(a) };
  });

  /**
   * A guest account: no email or password, nothing kept on the hub until it upgrades (see
   * `HubOptions.guests`). At most `perIpPerHour` from one address, and `max` at once.
   */
  route('POST', '/auth/guest', async (req) => {
    if (!o.guests) fail(400, 'guests_disabled');
    if (status.maintenance) fail(503, 'maintenance');
    const ip = reqIp.get(req) ?? '';
    const recent = (guestsMadeBy.get(ip) ?? []).filter((at) => at > now() - 3_600_000);
    if (recent.length >= Math.max(1, o.guests!.perIpPerHour ?? 5)) fail(429, 'rate_limited');
    sweepGuests(true);
    let count = 0;
    for (const a of accounts.values()) if (a.guest) count++;
    if (count >= Math.max(1, o.guests!.max ?? 100_000)) fail(503, 'guests_full');
    guestsMadeBy.set(ip, [...recent, now()]);
    if (guestsMadeBy.size > 100_000) for (const [k, v] of guestsMadeBy) if (!v.some((at) => at > now() - 3_600_000)) guestsMadeBy.delete(k);
    const a: Account = { id: crypto.randomUUID(), email: null, hash: null, googleSub: null, keys: [], banned: false, sv: 0, guest: true, seen: now() };
    accounts.set(a.id, a);
    return { token: await issue(a), account: view(a) };
  });

  /**
   * An edge hub of `edges` comes in by its key: an account of its own, made the first time, with
   * neither email nor password. What it signs is for this hub and this minute.
   */
  route('POST', '/auth/edge', async (req) => {
    const { key, at, sig } = await body(req, z.object({ key: Peer, at: z.number().int(), sig: z.string().max(256) }));
    if (!edgeKeys.has(key) || Math.abs(now() - at) > EDGE_HELLO_MS || !verifyValue(key, edgeHello(await hubPublic, at), sig)) fail(401, 'unauthorized');
    let a = accounts.get(keyOwner.get(key) ?? '');
    if (!a) {
      a = { id: crypto.randomUUID(), email: null, hash: null, googleSub: null, keys: [key], banned: false, sv: 0 };
      accounts.set(a.id, a);
      keyOwner.set(key, a.id);
    }
    notBanned(a);
    return { token: await issue(a), account: view(a) };
  });

  /**
   * A guest becomes a full account, with an email and a password or with Google (`credential`): the
   * same account, characters and friends. From then on what it earns is kept. Other accounts: 409
   * `not_guest`; a Google user that has an account here already: 409 `google_taken`.
   */
  route('POST', '/auth/upgrade', async (req) => {
    const a = await authed(req);
    if (!a.guest) fail(409, 'not_guest');
    const b = await body(req, z.union([Credential, Creds]));
    if ('credential' in b) {
      const id = await googleUser(b.credential);
      if (id.account) fail(409, 'google_taken');
      if (!accounts.has(a.id) || !a.guest) fail(409, 'not_guest');
      Object.assign(a, { email: googleEmail(id), googleSub: id.sub });
    } else {
      const email = emailKey(b.email);
      if (!validEmail(email)) fail(400, 'invalid_email');
      newPasswordOk(b.password);
      const taken = () => [...accounts.values()].some((x) => x.email === email);
      if (taken()) fail(409, 'email_taken');
      const hash = await hashPassword(b.password, o.bcryptCost ?? 12);
      // Checked again after the (slow) hash, as on sign-up; and the guest may have expired meanwhile.
      if (taken()) fail(409, 'email_taken');
      if (!accounts.has(a.id) || !a.guest) fail(409, 'not_guest');
      Object.assign(a, { email, hash });
    }
    delete a.guest;
    delete a.seen;
    return { token: await issue(a), account: view(a) };
  });

  /**
   * A fresh token for a session that is still valid: a game calls it now and then (the SDK does
   * when half the session has gone by), so a player who plays every week is never logged out,
   * while a session unused for `sessionTtl` still expires. `logout-all` and a password change
   * end it as before.
   */
  route('POST', '/auth/renew', async (req) => {
    const a = await authed(req);
    return { token: await issue(a), account: view(a) };
  });

  /** Ends every session of the account, on every device (tokens are stateless: the session version moves on). */
  route('POST', '/auth/logout-all', async (req) => {
    (await authed(req)).sv++;
    return { ok: true };
  });
  /** Changes the password (current one required); every other session ends. */
  route('POST', '/auth/password', async (req) => {
    const a = await authed(req);
    const { password, newPassword } = await body(req, z.object({ password: Password, newPassword: Password }));
    const lockKey = `password:${a.id}`;
    if (throttle.lockedFor(lockKey)) fail(429, 'locked');
    throttle.fail(lockKey);
    if (!a.hash || !(await verifyPassword(password, a.hash))) fail(401, 'invalid_credentials');
    throttle.succeed(lockKey);
    newPasswordOk(newPassword);
    a.hash = await hashPassword(newPassword, o.bcryptCost ?? 12);
    a.sv++;
    return { token: await issue(a), account: view(a) };
  });

  route('GET', '/me', async (req) => view(await authed(req)));

  // ----- privacy (GDPR art. 15, 17, 20) -----
  route('GET', '/me/export', async (req) => {
    const a = await authed(req);
    economy.sweep();
    const g = guildOf.get(a.id);
    return {
      exportedAt: now(),
      account: { ...view(a), google: a.googleSub !== null },
      save: saves.get(a.id) ?? null,
      characters: myCharacters(a.id).map((c) => ({ ...charView(c), save: c.save })),
      ...economy.exportAccount(a.id),
      friends: [...(friends.get(a.id) ?? new Map())].map(([account, status]) => ({ account, status })),
      guild: g ? guilds.get(g) ?? null : null,
      messages: [...boxes.values()].flat().filter((m) => m.from === a.id || m.to === a.id).sort((x, y) => x.id - y.id),
      reports: justice.by(a.id),
      verdicts: justice.list({ account: a.id }).map(ownVerdict),
      shared: ownSpaces(a.id).flatMap(([space, keys]) => [...keys].sort(([x], [y]) => (x < y ? -1 : 1)).map(([key, v]) => ({ space, key, version: v.version, data: v.data }))),
      ledger: (ledger.byPlayer.get(a.id) ?? []).map((l) => ({ seq: l.seq, id: l.id, receipt: receipts.get(l.id)!.r })),
    };
  });

  /**
   * Erases an account's personal data and everything it holds (GDPR art. 17); the pseudonymous id
   * stays only in receipts and orders (fraud and accounting records). `DELETE /me` and expired guests.
   */
  function erase(a: Account): void {
    economy.sweep();
    economy.eraseAccount(a.id);
    // Leaderboards are public: scores under the account id or one of its keys go with it.
    const mine = new Set([a.id, ...a.keys, ...(a.retired ?? [])]);
    for (const [id, b] of boards) for (const p of mine) if (b.delete(p)) boardTop.delete(id);
    for (const k of [...a.keys, ...(a.retired ?? [])]) keyOwner.delete(k);
    saves.delete(a.id);
    justice.erase(a.id);
    for (const had of claims.values()) had.delete(a.id);
    marks.delete(a.id);
    for (const m of [loot, offline, offlineLen]) for (const k of [...m.keys()]) if (k.startsWith(`${a.id}|`)) m.delete(k); // as the PHP hub does
    characters.delete(a.id);
    seats.delete(a.id);
    roomBook.erase(a.id);
    for (const [other] of friends.get(a.id) ?? new Map()) {
      friends.get(other)?.delete(a.id);
      invites.get(other)?.delete(a.id);
    }
    friends.delete(a.id);
    invites.delete(a.id);
    leaveParty(a.id);
    unqueue(a.id);
    for (const [space] of ownSpaces(a.id)) shared.delete(space);
    partyInvites.delete(a.id);
    boxes.delete(`a:${a.id}`);
    for (const [k, list] of boxes) boxes.set(k, list.filter((m) => m.from !== a.id && m.to !== a.id));
    const gid = guildOf.get(a.id);
    if (gid) {
      const g = guilds.get(gid)!;
      g.members = g.members.filter((m) => m !== a.id);
      if (!g.members.length) {
        guilds.delete(gid);
        boxes.delete(`g:${gid}`);
      } else if (g.owner === a.id) g.owner = g.members[0]!;
      guildOf.delete(a.id);
    }
    // The pseudonymous id stays only in receipts and orders (fraud and accounting records).
    accounts.delete(a.id);
    revoke(a.id);
  }

  // ----- guests -----
  /** The client address of each request being handled (for limits a route keeps itself). */
  const reqIp = new WeakMap<Request, string>();
  const guestTtl = Math.max(1, o.guests?.ttlDays ?? 7) * 86_400_000;
  /** Guests made per address in the last hour (times, ms). */
  const guestsMadeBy = new Map<string, number[]>();
  let guestsSweptAt = 0;
  /** Deletes the guests unused for `ttlDays` (at most once a minute, unless `force`). */
  function sweepGuests(force = false): void {
    if (!o.guests || (!force && now() - guestsSweptAt < 60_000)) return;
    guestsSweptAt = now();
    for (const a of [...accounts.values()]) if (a.guest && (a.seen ?? 0) + guestTtl < now()) erase(a);
  }

  route('DELETE', '/me', async (req) => {
    const a = await authed(req);
    const b = await body(req, z.object({ confirm: z.literal('DELETE'), password: Password.optional() }));
    if (a.hash) {
      // Re-authenticate, under the same brake as a password change: a stolen session must not be
      // able to guess the password here without limit.
      const lockKey = `password:${a.id}`;
      if (throttle.lockedFor(lockKey)) fail(429, 'locked');
      throttle.fail(lockKey);
      if (!(await verifyPassword(b.password ?? '', a.hash))) fail(401, 'invalid_credentials');
      throttle.succeed(lockKey);
    }
    erase(a);
    return { deleted: true };
  });

  route('POST', '/keys', async (req) => {
    const a = await authed(req);
    const { publicKey, proof } = await body(req, z.object({ publicKey: Peer, proof: z.string().max(256) }));
    if (!verifyValue(publicKey, keyProof(a.id), proof)) fail(400, 'bad_signature');
    const owner = keyOwner.get(publicKey);
    if (owner && owner !== a.id) fail(409, 'conflict');
    if (!a.keys.includes(publicKey)) {
      // A sixth device (or the same browser after clearing its data, which makes a new key) used
      // to be refused with too_many_keys: the player could not log in any more. Now the oldest key
      // is retired; that device registers again when it comes back.
      if (a.keys.length >= 5) {
        const old = a.keys.shift()!;
        a.retired = [...(a.retired ?? []), old];
        while (a.retired.length > 100) keyOwner.delete(a.retired.shift()!);
        for (const [room, m] of presence) {
          m.delete(old);
          peerInfo.delete(`${room}|${old}`);
        }
      }
      a.retired = (a.retired ?? []).filter((k) => k !== publicKey);
      a.keys.push(publicKey);
      keyOwner.set(publicKey, a.id);
    }
    return view(a);
  });

  // ----- signalling -----
  const alive = (room: string) => {
    const m = presence.get(room) ?? new Map<string, number>(), t = now();
    // (Whoever was heard from last is last, so those that expired come first: looking at everybody on
    // each request took most of the hub's time with 5,000 players in one world.)
    for (const [p, exp] of m) {
      if (exp >= t) break;
      m.delete(p);
      peerInfo.delete(`${room}|${p}`);
    }
    if (m.size) presence.set(room, m);
    else presence.delete(room);
    return m;
  };
  const roomPrefixes = Object.entries({ 'm:': WORLD_PLAYERS, 'w:': WORLD_PLAYERS, 'r:': Math.max(o.maxRoomPeers ?? 64, mostSeats(o.roomTypes)), ...o.roomLimits }).sort((x, y) => y[0].length - x[0].length);
  // STUN/TURN for the players (GET /v1/ice), checked once here so a typo fails at start-up.
  const IceUrl = /^(stun|stuns|turn|turns):[^\s]{1,250}$/;
  const iceList: readonly { urls: string | string[]; username?: string; credential?: string }[] = o.iceServers ?? DEFAULT_ICE_SERVERS;
  const iceStatic = iceList.map((s) => {
    const urls = Array.isArray(s.urls) ? s.urls : [s.urls];
    if (!urls.length || !urls.every((u) => IceUrl.test(u))) throw new Error('iceServers: each url must start with stun:, stuns:, turn: or turns:');
    return { urls, ...(s.username !== undefined ? { username: s.username } : {}), ...(s.credential !== undefined ? { credential: s.credential } : {}) };
  });
  if (o.turn && (!o.turn.urls.length || !o.turn.urls.every((u) => /^turns?:/.test(u) && IceUrl.test(u)) || o.turn.secret.length < 16))
    throw new Error('turn: urls must start with turn: or turns:, and the secret needs at least 16 characters');
  const turnTtl = Math.max(60, Math.min(7 * 86400, Math.floor(o.turn?.ttl ?? 43_200)));
  const turnKey = o.turn
    ? crypto.subtle.importKey('raw', enc.encode(o.turn.secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'])
    : null;
  // TURN from a provider (`turnProvider`): asked once per account and half-life, never twice at once
  // for the same account, and left alone for 30 s after it fails.
  const turnCache = new Map<string, { servers: IceServer[]; at: number; expires: number }>();
  const turnPending = new Map<string, Promise<IceServer[] | null>>();
  let providerDownUntil = 0;
  const providerTurn = async (account: string): Promise<{ servers: IceServer[]; left: number } | null> => {
    const p = o.turnProvider;
    if (!p) return null;
    const t = now();
    const hit = turnCache.get(account);
    if (hit && t < hit.at + (p.ttl * 1000) / 2) return { servers: hit.servers, left: Math.floor((hit.expires - t) / 1000) };
    if (t < providerDownUntil) return null;
    let ask = turnPending.get(account);
    if (!ask) {
      ask = p
        .credentials(account)
        .then((servers) => {
          if (turnCache.size >= 10_000) for (const [k, v] of turnCache) if (v.expires < now()) turnCache.delete(k);
          if (turnCache.size < 10_000) turnCache.set(account, { servers, at: now(), expires: now() + p.ttl * 1000 });
          return servers;
        })
        .catch((e: unknown) => {
          providerDownUntil = now() + 30_000;
          console.warn(`mesh2play hub: TURN provider ${p.name} failed (${e instanceof Error ? e.message : String(e)}); players get STUN only for 30 s`);
          return null;
        })
        .finally(() => turnPending.delete(account));
      turnPending.set(account, ask);
    }
    const servers = await ask;
    return servers ? { servers, left: p.ttl } : null;
  };
  /** How many players a room holds at most: the longest `roomLimits` prefix, else `maxRoomPeers`. */
  const roomLimit = (room: string) =>
    Math.max(1, roomPrefixes.find(([prefix]) => room.startsWith(prefix))?.[1] ?? o.maxRoomPeers ?? 64);
  /** A player not in the room yet may come in only while there is a place. */
  const enterRoom = (m: Map<string, number>, room: string, peer: string) => {
    if (!m.has(peer) && m.size >= roomLimit(room)) fail(409, 'room_full');
  };

  // ----- worlds (server picker) -----
  /**
   * The world a room is in: `<world>:…`, or, for `joinWorld`'s rooms, `m:<world>:<app>` (its mesh)
   * and `w:<world>:<app>` (its open world); none for a game with no world (`m:<app>`) or a room
   * with seats (`r:…`: its players are in their game's mesh too).
   */
  const worldOf = (room: string): string | undefined => {
    const parts = room.split(':');
    if (parts[0] === 'm' || parts[0] === 'w') return parts.length >= 3 ? parts[1] : undefined;
    return parts[0] === 'r' ? undefined : parts[0];
  };
  /** Without configured worlds (e.g. an edge hub), report every world in use. */
  const discoveredWorlds = (): WorldConfig[] =>
    [...new Set([...presence.keys()].filter((r) => alive(r).size > 0).map(worldOf).filter((id): id is string => !!id))].sort().map((id) => ({ id, name: id }));
  route('GET', '/worlds', async () => ({
    worlds: (o.worlds?.length ? o.worlds : discoveredWorlds()).map((w) => {
      const peers = new Set<string>();
      for (const room of presence.keys()) if (room === w.id || worldOf(room) === w.id) for (const p of alive(room).keys()) peers.add(p);
      return { ...w, online: peers.size, full: w.capacity !== undefined && peers.size >= w.capacity };
    }),
  }));

  /**
   * A seat for one tab of one device: refused past `maxDevices` devices or `maxTabsPerDevice`
   * tabs on a device. Seats last 60 s and every poll renews them.
   */
  const SEAT_MS = 60_000;
  const takeSeat = (account: string, device: string, tab: string) => {
    const t = now();
    const mine = seats.get(account) ?? new Map<string, Map<string, number>>();
    for (const [d, tabs] of mine) {
      for (const [x, exp] of tabs) if (exp < t) tabs.delete(x);
      if (!tabs.size) mine.delete(d);
    }
    const tabs = mine.get(device);
    if (!tabs?.has(tab)) {
      const maxDevices = o.maxDevices ?? 3, maxTabs = o.maxTabsPerDevice ?? 3;
      if (!tabs && maxDevices > 0 && mine.size >= maxDevices) fail(409, 'device_limit');
      if (tabs && maxTabs > 0 && tabs.size >= maxTabs) fail(409, 'tab_limit');
    }
    const m = tabs ?? new Map<string, number>();
    m.set(tab, t + SEAT_MS);
    mine.set(device, m);
    seats.set(account, mine);
  };
  /** The part of a presence note other players see: device (`d`), network (`m`, `v`), place on the Netmap (`g`). */
  const publicNote = (info: string) => info.split(';').filter((kv) => ['d', 'm', 'v', 'g'].includes(kv.split('=')[0]!)).join(';');
  const Tab = z.string().regex(/^[\w-]{1,64}$/);
  /** A player's short note about its device and connections (`describeConnections` in @mesh2play/weave). */
  const Info = z.string().regex(/^[\w=;.,-]{0,120}$/);

  route('POST', '/signal/announce', async (req) => {
    const a = await signalAuth(req);
    const { room, peer, tab, info } = await body(req, z.object({ room: Room, peer: Peer, tab: Tab.optional(), info: Info.optional() }));
    ownsKey(a, peer);
    takeSeat(a.id, peer, tab ?? 'main');
    const m = alive(room);
    enterRoom(m, room, peer);
    m.delete(peer); // re-inserted last: the map stays ordered by last activity
    m.set(peer, now() + 60_000);
    presence.set(room, m);
    // Kept only with the presence it describes, so it costs nothing more than presence itself.
    peerInfo.set(`${room}|${peer}`, info ?? '');
    // Most recently active first (they poll often, so they answer a newcomer fast), as in the PHP hub,
    // with the public part of each one's note (device, network, place on the Netmap): a player
    // chooses its neighbours before linking. The rest of the note stays for staff.
    const peers = [...m.keys()].slice(-51).filter((p) => p !== peer).reverse().slice(0, 50);
    // And how many are in it (this one too): in a big room only a few greet (`HubSignaler`).
    return { peers, notes: peers.map((p) => publicNote(peerInfo.get(`${room}|${p}`) ?? '')), n: m.size };
  });

  // Leaving a room: the place is free at once, instead of after 60 s without polling. Only the key's
  // own account can take it out; leaving a room it is not in is fine.
  route('POST', '/signal/leave', async (req) => {
    const a = await signalAuth(req);
    const { room, peer } = await body(req, z.object({ room: Room, peer: Peer }));
    ownsKey(a, peer);
    const m = alive(room);
    m.delete(peer);
    peerInfo.delete(`${room}|${peer}`);
    if (!m.size) presence.delete(room);
    return {};
  });

  // Witnesses for a shared thing (witness.ts): the computers present in the room whose keys come next
  // after a point nobody knows beforehand, which goes by the account that asks and the time.
  route('POST', '/signal/witness', async (req) => {
    const a = await signalAuth(req);
    const { room, thing } = await body(req, z.object({ room: Room, thing: z.string().regex(WITNESS_RULES.thing) }));
    const period = Math.floor(now() / WITNESS_RULES.everyMs), at = period * WITNESS_RULES.everyMs, until = at + 2 * WITNESS_RULES.everyMs;
    const players = o.edgeOnly || (o.witnessedValuePerHour ?? 0) > 0;
    if (!players && !edges.length) fail(404, 'not_found'); // it takes none
    const point = await hmac(`witness|${a.id}|${period}`), by: string[] = [];
    // (Edge hubs go first: the owner's own machines.)
    const after = (k: string) => `${edgeKeys.has(k) ? 0 : 1}${k >= point ? 0 : 1}${k}`, mine = new Set(a.keys);
    for (const p of alive(room).keys()) {
      if (mine.has(p) || !(edgeKeys.has(p) || (players && /^d=p(;|$)/.test(peerInfo.get(`${room}|${p}`) ?? '')))) continue;
      by.push(p);
      if (by.length > WITNESS_RULES.each) by.sort((x, y) => (after(x) < after(y) ? -1 : 1)).pop();
    }
    by.sort((x, y) => (after(x) < after(y) ? -1 : 1));
    const draw = { thing, by, at, until, sig: '' };
    return { ...draw, sig: signValue(await hubSeed, drawSigned(draw)) };
  });

  // ---------- STUN/TURN for the players ----------
  // The servers the game uses for direct connections, so it is configured in one place. A TURN with
  // `turn` gets coturn's time-limited credentials: user `<expiry>:<account>`, password
  // base64(HMAC-SHA1(secret, user)).
  route('GET', '/ice', async (req) => {
    const a = await signalAuth(req);
    const iceServers: { urls: string[]; username?: string; credential?: string }[] = [...iceStatic];
    const ttls: number[] = [];
    if (o.turn && turnKey) {
      const username = `${Math.floor(now() / 1000) + turnTtl}:${a.id}`;
      const mac = new Uint8Array(await crypto.subtle.sign('HMAC', await turnKey, enc.encode(username)));
      iceServers.push({ urls: o.turn.urls, username, credential: toBase64(mac) });
      ttls.push(turnTtl);
    }
    const provided = await providerTurn(a.id);
    if (provided) {
      iceServers.push(...provided.servers);
      ttls.push(provided.left);
    }
    // How long, in seconds, until the shortest-lived credentials expire (0: none expire).
    return { iceServers, ttl: ttls.length ? Math.min(...ttls) : 0, ...(edges.length ? { edges } : {}) };
  });

  // ---------- Rooms with seats ----------
  // Rooms (rooms.ts): a type set by the game owner, a visibility, an owner, settings, and seats the
  // hub signs one at a time.
  const RoomId = z.string().regex(/^[0-9a-f]{16}$/);
  const RoomAccount = z.string().regex(ROOM_RULES.account);
  const Visibility = z.enum(['public', 'private', 'friends', 'guild', 'invite']);
  const RoomTypeName = z.string().max(32);
  const As = z.enum(['player', 'spectator']);
  const caller = async (req: Request): Promise<RoomCaller & { keys: string[] }> => {
    const a = await authed(req);
    const p = permsOf(a.roles);
    return { id: a.id, guest: a.guest === true, staff: p.has('*') || p.has('rooms'), keys: a.keys };
  };

  route('GET', '/key', async () => ({ key: await hubPublic }));

  route('GET', '/rooms', async (req, url) => {
    await caller(req);
    const filter: Record<string, string> = {};
    // Settings to match: `s.mode=ranked&s.map=dunes` (the first of a repeated name, as in the PHP hub).
    for (const [k, v] of url.searchParams) if (k.startsWith('s.') && k.length > 2 && k.length <= 66 && v.length <= 200 && !Object.hasOwn(filter, k.slice(2))) filter[k.slice(2)] = v;
    return roomBook.list(url.searchParams.get('type') ?? '', filter);
  });

  route('POST', '/rooms', async (req) => {
    const a = await caller(req);
    const b = await body(req, z.object({
      type: RoomTypeName, visibility: Visibility.optional(), max: z.number().int().min(1).max(ROOM_RULES.maxPlayers).optional(),
      spectators: z.number().int().min(0).max(ROOM_RULES.maxPlayers).optional(), settings: z.record(z.string(), z.unknown()).optional(),
      invite: z.array(RoomAccount).max(ROOM_RULES.maxInvited).optional(), peer: Peer, tab: Tab.optional(),
    }));
    ownsKey(a, b.peer);
    return roomBook.create(a, b);
  });

  route('POST', '/rooms/quick', async (req) => {
    const b = await body(req, z.object({ type: RoomTypeName, mode: z.string().max(64).optional(), peer: Peer, tab: Tab.optional() }));
    const a = await caller(req);
    ownsKey(a, b.peer);
    return roomBook.quick(a, b);
  });

  /** The room of the match this account is in (`POST /match`). */
  route('POST', '/rooms/match', async (req) => {
    const b = await body(req, z.object({ type: RoomTypeName, peer: Peer, tab: Tab.optional() }));
    const a = await caller(req);
    ownsKey(a, b.peer);
    const m = ticketView(a.id);
    if (m.status !== 'matched') return fail(404, 'not_found');
    return roomBook.matched(a, { match: m.room, players: m.players, ...b });
  });

  route('POST', '/rooms/join', async (req) => {
    const a = await caller(req);
    const b = await body(req, z.union([
      z.object({ code: z.string().regex(/^[A-Za-z0-9]{6}$/), as: As.optional(), peer: Peer, tab: Tab.optional() }),
      z.object({ link: z.string().regex(/^[0-9a-f]{24}$/), as: As.optional(), peer: Peer, tab: Tab.optional() }),
    ]));
    ownsKey(a, b.peer);
    return roomBook.join(a, b);
  });

  route('GET', '/rooms/:id', async (req, _url, [id]) => roomBook.get(await caller(req), RoomId.parse(id)));

  route('POST', '/rooms/:id/seat', async (req, _url, [id]) => {
    const a = await caller(req);
    const b = await body(req, z.object({ peer: Peer, tab: Tab.optional() }));
    ownsKey(a, b.peer);
    return roomBook.seat(a, RoomId.parse(id), b);
  });

  route('POST', '/rooms/:id/leave', async (req, _url, [id]) => {
    const a = await caller(req);
    return roomBook.leave(a, RoomId.parse(id), await body(req, z.object({ tab: Tab.optional() })));
  });

  route('POST', '/rooms/:id/kick', async (req, _url, [id]) => {
    const a = await caller(req);
    const b = await body(req, z.object({ player: z.string().max(64), ban: z.boolean().optional() }));
    return roomBook.kick(a, RoomId.parse(id), b);
  });

  route('POST', '/rooms/:id/lock', async (req, _url, [id]) => {
    const a = await caller(req);
    const { locked } = await body(req, z.object({ locked: z.boolean() }));
    return roomBook.lock(a, RoomId.parse(id), locked);
  });

  route('POST', '/rooms/:id/transfer', async (req, _url, [id]) => {
    const a = await caller(req);
    const { player } = await body(req, z.object({ player: z.string().max(64) }));
    return roomBook.transfer(a, RoomId.parse(id), player);
  });

  route('POST', '/rooms/:id/settings', async (req, _url, [id]) => {
    const a = await caller(req);
    const { settings } = await body(req, z.object({ settings: z.record(z.string(), z.unknown()) }));
    return roomBook.settings(a, RoomId.parse(id), settings);
  });

  route('POST', '/rooms/:id/invite', async (req, _url, [id]) => {
    const a = await caller(req);
    const { accounts } = await body(req, z.object({ accounts: z.array(RoomAccount).min(1).max(100) }));
    return roomBook.invite(a, RoomId.parse(id), accounts);
  });

  route('POST', '/rooms/:id/link', async (req, _url, [id]) => {
    const a = await caller(req);
    const b = await body(req, z.object({
      uses: z.number().int().min(1).max(ROOM_RULES.linkMaxUses).optional(),
      expiresIn: z.number().int().min(60).max(ROOM_RULES.linkMaxSeconds).optional(),
    }));
    return roomBook.link(a, RoomId.parse(id), b, randomHex(12));
  });

  route('POST', '/signal/send', async (req) => {
    const a = await signalAuth(req);
    const { room, from, to, data } = await body(req, z.object({ room: Room, from: Peer, to: Peer, data: z.string().max(16_384) }));
    ownsKey(a, from);
    const m = alive(room);
    if (!m.has(to)) fail(404, 'not_found');
    // Only from inside the room: anyone used to be able to fill a player's queue from outside and push
    // its real handshake signals out of it.
    if (!m.has(from)) fail(403, 'forbidden');
    const k = `${room}|${to}`;
    const q = (inbox.get(k) ?? []).filter((x) => x.at > now() - 120_000);
    // A full queue drops the oldest signal of whoever has the most in it, not the oldest of all: one
    // sender cannot push the others' signals out.
    if (q.length >= 200) {
      const per = new Map<string, number>();
      for (const x of q) per.set(x.from, (per.get(x.from) ?? 0) + 1);
      const top = [...per].sort((x, y) => y[1] - x[1])[0]![0];
      q.splice(q.findIndex((x) => x.from === top), 1);
    }
    const id = ++signalSeq;
    q.push({ id, from, data, at: now() });
    const c = contacts.get(to) ?? new Map<string, number>();
    c.delete(a.id);
    c.set(a.id, now());
    if (c.size > 500) c.delete(c.keys().next().value!);
    contacts.set(to, c);
    inbox.set(k, q);
    for (const wake of waiters.get(k) ?? []) wake();
    return { id };
  });

  // A player under a flood (sudden loss from every peer) reports it. Three attacked players, reported by
  // three different accounts with standing, that were all signalled by the same account within
  // 10 minutes flag that account for the operator, saying how many others did too: when many had
  // (a provider's network down, a popular room), it points to nobody and nobody is flagged. The
  // caller learns nothing back.
  route('POST', '/signal/attacked', async (req) => {
    const a = await signalAuth(req);
    const { peer } = await body(req, z.object({ peer: Peer }));
    ownsKey(a, peer);
    if (!a.keys.some(eligibleKey)) return { recorded: false }; // fresh accounts could frame others
    const t = now(), since = t - 600_000; // old entries are dropped by sweep(), at most a minute late
    const fresh = (attacked.get(peer)?.at ?? -Infinity) < since;
    attacked.set(peer, { at: t, by: a.id });
    if (fresh) {
      const all = new Map<string, number>();
      for (const [acc, at] of contacts.get(peer) ?? []) {
        if (acc === a.id || at < since) continue;
        const owners = new Set<string>();
        for (const [p, r] of attacked) if (r.at >= since && (contacts.get(p)?.get(acc) ?? 0) >= since && r.by !== acc) owners.add(r.by);
        if (owners.size >= 3) all.set(acc, owners.size);
      }
      if (all.size <= ATTACK_SUSPECTS) for (const [acc, n] of all) if (n === 3) flag({ account: acc, kind: 'ddos_suspect', detail: `signalled 3 hosts reported as attacked within 10 min; accounts that did: ${all.size}`, at: t });
    }
    return { recorded: true };
  });

  route('GET', '/signal/poll', async (req, url) => {
    const a = await signalAuth(req);
    const room = Room.parse(url.searchParams.get('room') ?? '');
    const peer = ownsKey(a, url.searchParams.get('peer'));
    const after = Math.max(0, qInt(url, 'after', 0));
    const tab = Tab.safeParse(url.searchParams.get('tab') ?? 'main');
    if (!tab.success) fail(400, 'bad_request');
    const info = Info.safeParse(url.searchParams.get('info') ?? '');
    if (!info.success) fail(400, 'bad_request');
    // Polling keeps the seat too; one that lapsed (a sleeping tab) is taken again, within the limits.
    if ((seats.get(a.id)?.get(peer)?.get(tab.data!) ?? 0) < now() + SEAT_MS / 2) takeSeat(a.id, peer, tab.data!);
    // With `also`: another room this player is already in (a joinWorld player's mesh and scene),
    // polled in the same request. One it is not in is left out (announcing there comes first).
    const alsoP = url.searchParams.has('also') ? Room.safeParse(url.searchParams.get('also')) : null;
    if (alsoP && !alsoP.success) fail(400, 'bad_request');
    const also = alsoP?.data !== undefined && alsoP.data !== room && alive(alsoP.data).has(peer) ? alsoP.data : null;
    // Polling keeps a player present: without it, an idle player vanished from the room after
    // 60 s and nobody could connect to it any more. Refreshed at most every 30 s (cheap on SQLite).
    for (const r of also ? [room, also] : [room]) {
      const pm = alive(r);
      enterRoom(pm, r, peer);
      if ((pm.get(peer) ?? 0) < now() + 30_000) {
        pm.delete(peer);
        pm.set(peer, now() + 60_000);
        presence.set(r, pm);
        peerInfo.set(`${r}|${peer}`, info.data!); // with the presence, as in the PHP hub: at most every 30 s
      }
    }
    const rooms = also ? [room, also] : [room];
    const pending = () =>
      rooms
        .flatMap((r) => (inbox.get(`${r}|${peer}`) ?? []).filter((m) => m.id > after && m.at > now() - 120_000).map((m) => ({ ...m, room: r })))
        .sort((x, y) => x.id - y.id);
    const maxWait = o.signalWaitMaxMs ?? 25_000;
    const wait = Math.min(maxWait, Math.max(0, qInt(url, 'wait', 0) * 1000));
    let q = pending();
    if (!q.length && wait > 0) {
      // Long-poll: hold the request until a message arrives (in either room) or `wait` passes.
      const sets = rooms.map((r) => [`${r}|${peer}`, waiters.get(`${r}|${peer}`) ?? new Set<() => void>()] as const);
      if (sets.some(([, set]) => set.size >= 4)) fail(429, 'rate_limited'); // one device, a few tabs at most
      for (const [k, set] of sets) waiters.set(k, set);
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          for (const [k, set] of sets) {
            set.delete(done);
            if (!set.size) waiters.delete(k);
          }
          resolve();
        };
        const timer = setTimeout(done, wait);
        for (const [, set] of sets) set.add(done);
      });
      q = pending();
    }
    // With `mail=1`: the newest message waiting for this player (to it, its guild, its party). The
    // chat fetches its messages only when this grows, so a closed chat costs no requests at all.
    const mail = o.edgeOnly || url.searchParams.get('mail') !== '1' ? undefined : latestMail(a.id);
    return { messages: q.map(({ id, from, data, room: r }) => ({ id, from, data, ...(also ? { room: r } : {}) })), cursor: q.at(-1)?.id ?? after, ...(maxWait > 0 ? { longPoll: true } : {}), ...(mail !== undefined ? { mail } : {}), ...(also ? { also: true } : {}), st: status.rev };
  });

  // ----- saves -----
  /** A save with optimistic versions: the write must name the version it read (64 KiB at most). */
  const writeSave = async (req: Request, cur: () => { version: number; data: unknown }, store: (next: { version: number; data: unknown }) => void) => {
    const { version, data } = await body(req, z.object({ version: z.number().int().min(0), data: z.unknown() }), 80 * 1024);
    if (utf8.encode(canonicalJson(data ?? null)).length > 65_536) fail(413, 'too_large');
    if (cur().version !== version) fail(409, 'conflict');
    const next = { version: version + 1, data: data ?? null };
    store(next);
    return next;
  };

  route('GET', '/save', async (req) => {
    const a = await authed(req);
    return saves.get(a.id) ?? { version: 0, data: null };
  });

  route('PUT', '/save', async (req) => {
    const a = await member(req);
    return writeSave(req, () => saves.get(a.id) ?? { version: 0, data: null }, (next) => saves.set(a.id, next));
  });

  // ----- characters: several per account, each with its own name and save -----
  const maxCharacters = Math.min(100, Math.max(1, o.maxCharacters ?? 3));
  const CharName = DisplayName;
  const charView = (c: Character) => ({ id: c.id, name: c.name, created: c.created });
  /** Whether a character already has this name (any case). Expired guests let theirs go first. */
  const nameTaken = (name: string) => {
    sweepGuests();
    return [...characters.values()].some((list) => list.some((c) => c.name.toLowerCase() === name.toLowerCase()));
  };
  /** Oldest first: the order they were made in. */
  const myCharacters = (account: string) => characters.get(account) ?? [];
  const myCharacter = (account: string, id: string) => characters.get(account)?.find((c) => c.id === id) ?? fail(404, 'not_found');

  route('GET', '/characters', async (req) => {
    const a = await authed(req);
    return { characters: myCharacters(a.id).map(charView), max: maxCharacters };
  });
  route('POST', '/characters', async (req) => {
    const a = await authed(req);
    const { name } = await body(req, z.object({ name: CharName }));
    const list = characters.get(a.id) ?? [];
    if (list.length >= maxCharacters) fail(409, 'limit_reached');
    if (nameTaken(name)) fail(409, 'name_taken');
    const c: Character = { id: randomHex(8), name, created: now(), save: { version: 0, data: null } };
    characters.set(a.id, [...list, c]);
    return charView(c);
  });
  route('POST', '/characters/:id/rename', async (req, _u, [id]) => {
    const a = await authed(req);
    const { name } = await body(req, z.object({ name: CharName }));
    const c = myCharacter(a.id, id!);
    if (c.name.toLowerCase() !== name.toLowerCase() && nameTaken(name)) fail(409, 'name_taken');
    c.name = name;
    return charView(c);
  });
  route('DELETE', '/characters/:id', async (req, _u, [id]) => {
    const a = await authed(req);
    myCharacter(a.id, id!);
    const rest = characters.get(a.id)!.filter((c) => c.id !== id);
    if (rest.length) characters.set(a.id, rest);
    else characters.delete(a.id);
    return { ok: true };
  });
  route('GET', '/characters/:id/save', async (req, _u, [id]) => myCharacter((await authed(req)).id, id!).save);
  route('PUT', '/characters/:id/save', async (req, _u, [id]) => {
    const a = await member(req);
    const c = myCharacter(a.id, id!);
    return writeSave(req, () => c.save, (next) => (c.save = next));
  });

  // ----- Proof-of-Play -----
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

  // ----- ledger: the source of truth for valuable state -----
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

  // ----- economy: holdings, shop, trades, market, houses -----
  const Currency = z.string().regex(ECONOMY_RULES.currency);
  const Uid = z.string().regex(ECONOMY_RULES.uid);
  const PriceSchema = z.object({ currency: Currency, amount: z.number().int().positive() });
  const BundleSchema = z.object({ items: z.array(Uid).max(ECONOMY_RULES.maxBundleItems).optional(), currency: z.record(Currency, z.number().int().positive()).optional() });
  const econ = async (req: Request) => {
    const a = await authed(req);
    economy.sweep();
    return a;
  };
  /** The economy's writes: not for guests (what they would earn is not kept). */
  const econWrite = async (req: Request) => {
    const a = await member(req);
    economy.sweep();
    return a;
  };

  route('GET', '/assets', async (req, url) => {
    const a = await econ(req);
    const account = qStr(url, 'account', 36) ?? a.id;
    const view = o.publicHoldings ?? 'items';
    if (account !== a.id && view === 'none') fail(403, 'forbidden');
    const r = economy.assets(account, { after: qStr(url, 'after', 128), limit: qInt(url, 'limit', 1000) || 1000 });
    // Someone else's: items only unless the game shares balances and memberships too.
    return account === a.id || view === 'all' ? r : { account: r.account, next: r.next, balances: {}, items: r.items, entitlements: {} };
  });
  route('GET', '/shop', async (req, url) => {
    await econ(req);
    return { entries: economy.shop({ category: qStr(url, 'category', 64), currency: qStr(url, 'currency', 32) }) };
  });
  route('POST', '/shop/buy', async (req) => {
    const a = await econWrite(req);
    const { sku } = await body(req, z.object({ sku: z.string().min(1).max(128) }));
    return economy.buy(a.id, sku);
  });
  route('GET', '/trades', async (req) => ({ trades: economy.myTrades((await econ(req)).id) }));
  route('POST', '/trades', async (req) => {
    const a = await econWrite(req);
    const t = await body(req, z.object({ to: z.string().max(36), give: BundleSchema, get: BundleSchema, ttlMs: z.number().int().positive().optional() }));
    return economy.offer(a.id, t.to, t.give, t.get, t.ttlMs, blocked); // nobody you blocked, or who blocked you, sends you offers
  });
  route('POST', '/trades/:id/accept', async (req, _u, [id]) => economy.accept((await econWrite(req)).id, id!));
  route('POST', '/trades/:id/cancel', async (req, _u, [id]) => economy.cancelTrade((await econ(req)).id, id!));
  route('GET', '/market', async (req, url) => {
    const a = await econ(req);
    const price = (name: string) => (url.searchParams.has(name) ? qInt(url, name, 0) : undefined);
    const type = qStr(url, 'type', 8);
    if (type !== undefined && type !== 'fixed' && type !== 'auction') fail(400, 'bad_request');
    return economy.market({
      viewer: a.id,
      market: qStr(url, 'market', 32), type: type as 'fixed' | 'auction' | undefined,
      kind: qStr(url, 'kind', 64), category: qStr(url, 'category', 64), currency: qStr(url, 'currency', 32),
      minPrice: price('minPrice'), maxPrice: price('maxPrice'), limit: qInt(url, 'limit', 50) || 50, after: qStr(url, 'after', 64),
    });
  });
  route('POST', '/market', async (req) => {
    const a = await econWrite(req);
    const b = await body(req, z.object({
      uid: Uid, price: PriceSchema, market: z.string().max(32).optional(), note: z.string().max(8000).optional(),
      auction: z.object({ ms: z.number(), buyout: z.number().optional() }).optional(),
    }));
    const note = b.note === undefined || b.note === '' ? '' : cleanText(b.note, 2000) ?? fail(400, 'bad_request');
    return economy.list(a.id, b.uid, b.price, { market: b.market, note: note!, auction: b.auction });
  });
  route('GET', '/market/:id', async (req, _u, [id]) => {
    const a = await econ(req);
    return economy.listing(id!, a.id);
  });
  route('POST', '/market/:id/bid', async (req, _u, [id]) => {
    const a = await econWrite(req);
    const { amount } = await body(req, z.object({ amount: z.number() }));
    return economy.bid(a.id, id!, amount);
  });
  /** Public: currency rules, exchanges and markets, for the game to show money and markets. */
  route('GET', '/economy', async () => economy.config());
  route('POST', '/exchange', async (req) => {
    const a = await econWrite(req);
    const b = await body(req, z.object({ from: z.string().max(32), to: z.string().max(32), amount: z.number() }));
    return { balances: economy.exchange(a.id, b.from, b.to, b.amount) };
  });
  route('POST', '/market/:id/buy', async (req, _u, [id]) => economy.buyListing((await econWrite(req)).id, id!));
  route('POST', '/market/:id/cancel', async (req, _u, [id]) => economy.cancelListing((await econ(req)).id, id!));
  route('GET', '/assets/:uid/contents', async (req, _u, [uid]) => {
    const a = await econ(req);
    const c = economy.contents(uid!);
    // What is inside someone else's container is part of their holdings: hidden when the game hides them.
    if (c.owner !== a.id && (o.publicHoldings ?? 'items') === 'none') fail(404, 'not_found');
    return c;
  });
  route('PUT', '/assets/:uid/contents', async (req, _u, [uid]) => {
    const a = await econWrite(req);
    const coord = z.number().int().optional();
    const b = await body(req, z.object({
      version: z.number().int().min(0),
      entries: z.array(z.object({ uid: Uid, slot: z.string().optional(), x: coord, y: coord, z: coord, rot: coord })).max(ECONOMY_RULES.maxEntries),
    }));
    return economy.setContents(a.id, uid!, b.version, b.entries);
  });

  // ----- real-money store -----
  const products = new Map((o.store?.products ?? []).map((p) => [p.id, p]));
  route('GET', '/store', async () => ({ products: [...products.values()], providers: [...(o.store?.stripe ? ['stripe'] : []), ...(o.store?.webhookSecret ? ['custom'] : []), ...(o.store?.iap?.apple ? ['apple'] : []), ...(o.store?.iap?.google ? ['google'] : [])] }));
  route('GET', '/store/orders', async (req) => ({ orders: economy.myOrders((await authed(req)).id) }));
  route('POST', '/store/checkout', async (req) => {
    const a = await member(req);
    const { product: pid, provider } = await body(req, z.object({ product: z.string().max(64), provider: z.enum(['stripe', 'custom']) }));
    const product = products.get(pid) ?? fail(404, 'not_found');
    if ((provider === 'stripe' && !o.store?.stripe) || (provider === 'custom' && !o.store?.webhookSecret)) fail(400, 'provider_unavailable');
    const order = economy.createOrder(a.id, product, provider);
    if (provider === 'custom') return { order, url: null };
    try {
      return { order, url: (await stripeCheckout(o.store!.stripe!, o.store!, order, product)).url };
    } catch {
      economy.refund(order.id); // never leave a payable order without a session
      return fail(400, 'provider_unavailable');
    }
  });
  /** Raw body of a signed webhook, at most 512 KiB (as in the PHP hub). */
  const rawBody = async (req: Request) => {
    const raw = await req.text();
    return utf8.encode(raw).length > MAX_BODY ? fail(413, 'too_large') : raw;
  };
  route('POST', '/store/webhook/stripe', async (req) => {
    const raw = await rawBody(req);
    if (!o.store?.stripe || !(await verifyStripeSignature(req.headers.get('stripe-signature'), raw, o.store.stripe.webhookSecret, Math.floor(now() / 1000)))) fail(401, 'unauthorized');
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return fail(400, 'bad_request');
    }
    const ev = (parsed ?? {}) as { type?: string; data?: { object?: { client_reference_id?: string; payment_status?: string; amount_total?: number; currency?: string; metadata?: { order?: string } } } };
    const obj = ev.data?.object ?? {};
    const orderId = obj.client_reference_id ?? obj.metadata?.order;
    if (orderId && (ev.type === 'checkout.session.async_payment_succeeded' || (ev.type === 'checkout.session.completed' && obj.payment_status === 'paid'))) {
      const order = economy.order(orderId);
      // Defence in depth: the paid amount must be the order's amount.
      if (order && obj.amount_total !== undefined && (obj.amount_total !== order.amount || (obj.currency ?? order.currency).toLowerCase() !== order.currency)) {
        flag({ account: order.account, kind: 'order_amount_mismatch', detail: orderId, at: now() });
      } else economy.fulfil(orderId, order && products.get(order.product));
    }
    if (orderId && ev.type === 'charge.refunded') {
      // Stripe sends charge.refunded for partial refunds too: only a full one refunds the order.
      if ((obj as { refunded?: boolean }).refunded ?? true) economy.refund(orderId);
      else {
        const order = economy.order(orderId);
        if (order) flag({ account: order.account, kind: 'order_partial_refund', detail: orderId, at: now() });
      }
    }
    return { received: true };
  });
  // ----- in-app purchases (App Store, Google Play) -----
  const iapOrderId = (provider: string, tx: string) => `iap-${sha256(`${provider}|${tx}`).slice(0, 32)}`;
  let googlePlay: GooglePlay | null = null;
  /** Redeems a purchase verified by its store, exactly once, for the account it was made for. */
  function redeem(a: Account, p: VerifiedPurchase) {
    const product = [...products.values()].find((x) => (p.provider === 'apple' ? x.apple : x.google) === p.storeProductId) ?? fail(404, 'not_found');
    // The purchase must name this account, or one player could redeem another's receipt.
    if ((o.store?.iap?.requireAccountLink ?? true) && p.account !== a.id.toLowerCase()) fail(403, 'forbidden');
    const id = iapOrderId(p.provider, p.transactionId);
    const existing = economy.order(id);
    if (existing && existing.account !== a.id) fail(403, 'forbidden');
    if (p.revoked) {
      if (existing) economy.refund(id);
      return fail(409, 'invalid_purchase');
    }
    const order = existing ?? economy.createOrder(a.id, product!, p.provider, id);
    if (order.status === 'pending') economy.fulfil(id, product);
    return economy.order(id)!;
  }
  route('POST', '/store/iap', async (req) => {
    const a = await member(req);
    const b = await body(req, z.discriminatedUnion('provider', [
      z.object({ provider: z.literal('apple'), transaction: z.string().max(64_000) }),
      z.object({ provider: z.literal('google'), product: z.string().max(150), token: z.string().max(2048) }),
    ]), 80 * 1024);
    const iap = o.store?.iap;
    let p: VerifiedPurchase;
    try {
      if (b.provider === 'apple') {
        if (!iap?.apple) return fail(400, 'provider_unavailable');
        p = await verifyAppleTransaction(b.transaction, iap.apple, now());
      } else {
        if (!iap?.google) return fail(400, 'provider_unavailable');
        const product = [...products.values()].find((x) => x.google === b.product) ?? fail(404, 'not_found');
        googlePlay ??= new GooglePlay(iap.google);
        p = await googlePlay.verify(b.product, b.token, product!.googleType ?? 'product', now());
      }
    } catch (e) {
      if (e instanceof Fail) throw e;
      flag({ account: a.id, kind: 'iap_invalid', detail: String((e as Error).message).slice(0, 200), at: now() });
      return fail(400, 'invalid_purchase');
    }
    return redeem(a, p);
  });
  /** App Store Server Notifications V2: refunds and revocations arrive here (signed by Apple). */
  route('POST', '/store/webhook/apple', async (req) => {
    const iap = o.store?.iap;
    if (!iap?.apple) fail(404, 'not_found');
    const { signedPayload } = await body(req, z.object({ signedPayload: z.string().max(64_000) }), 80 * 1024);
    let type: unknown, tx: VerifiedPurchase;
    try {
      const n = await verifyAppleJws(signedPayload, iap!.apple!, now());
      type = n.notificationType;
      const data = n.data as { bundleId?: string; signedTransactionInfo?: string } | undefined;
      if (data?.bundleId !== iap!.apple!.bundleId || typeof data.signedTransactionInfo !== 'string') return { received: true };
      tx = await verifyAppleTransaction(data.signedTransactionInfo, { ...iap!.apple!, environment: 'any' }, now());
    } catch {
      return fail(401, 'unauthorized');
    }
    if (type === 'REFUND' || type === 'REVOKE') {
      const id = iapOrderId('apple', tx.transactionId);
      if (economy.order(id)) economy.refund(id);
    }
    return { received: true };
  });
  route('POST', '/store/webhook/custom', async (req) => {
    const raw = await rawBody(req);
    const sig = req.headers.get('x-mesh2play-signature') ?? '';
    if (!o.store?.webhookSecret || !safeEqual(sig, await hmacHex(o.store.webhookSecret, raw))) fail(401, 'unauthorized');
    let msg: { order?: unknown; status?: unknown };
    try {
      msg = JSON.parse(raw);
    } catch {
      return fail(400, 'bad_request');
    }
    if (typeof msg.order !== 'string' || (msg.status !== 'paid' && msg.status !== 'refunded')) fail(400, 'bad_request');
    const order = economy.order(msg.order as string) ?? fail(404, 'not_found');
    if (msg.status === 'paid') economy.fulfil(order.id, products.get(order.product));
    else economy.refund(order.id);
    return economy.order(order.id);
  });

  route('POST', '/edge/ticket', async (req) => issueTicket(await authed(req)));
  /** Anchor hub → edge hubs: accounts whose tickets are void. Authenticated with the shared secret. */
  route('GET', '/edge/revocations', async (req, url) => {
    const m = /^Edge (\d{1,16})\.([0-9a-f]{64})$/.exec(req.headers.get('authorization') ?? '');
    if (!m || Math.abs(now() - Number(m[1])) > 60_000 || !safeEqual(await hmac(`revocations|${m[1]}`), m[2]!)) fail(401, 'unauthorized');
    const since = Math.max(0, qInt(url, 'since', 0));
    // Older revocations only cover expired tickets; 5 minutes more for an edge whose clock is behind.
    const horizon = now() - (o.edgeTicketTtl ?? 900) * 1000 - 300_000;
    for (const [acc, at] of revocations) if (at < horizon) revocations.delete(acc);
    return { revocations: [...revocations].filter(([, at]) => at >= since).map(([account, at]) => ({ account, at })), now: now(), status };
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

  const nodeView = (k: string) => ({ key: k, reputation: rep(k), canJudge: eligibleKey(k) });
  route('GET', '/nodes/:hash', async (req, _u, [k]) => {
    await authed(req);
    if (!/^[0-9a-f]{64}$/.test(k!)) fail(404, 'not_found'); // malformed id: no such node (as in PHP)
    return nodeView(k!);
  });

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

  // Who may not play, signed: players pass it on, so it reaches those who cannot ask the hub.
  // Marks, not keys: it tells nothing to whoever does not know a key already. `have`: the time
  // of the list the client has; the names are left out while they are the same.
  let bans: BanList & { since: number } | null = null, bansOld = false;
  route('GET', '/bans', async (_req, url) => {
    const have = qInt(url, 'have', 0), seed = await hubSeed, t = now();
    if (!bans || bansOld || t - bans.at >= JUSTICE_RULES.bansMs) {
      const list = [...accounts.values()].filter((a) => isBanned(a)).sort((x, y) => (y.bannedAt ?? 0) - (x.bannedAt ?? 0) || (x.id < y.id ? -1 : 1))
        .flatMap((a) => a.keys.map((k): [string, number] => [banMark(k), a.bannedUntil ?? 0])).slice(0, JUSTICE_RULES.bans).sort(([x], [y]) => (x < y ? -1 : 1));
      const at = Math.max(t, (bans?.at ?? 0) + 1), same = !!bans && canonicalJson(bans.bans) === canonicalJson(list);
      bans = { at, bans: list, sig: signValue(seed, { t: 'm2p.bans', at, bans: list }), since: same ? bans!.since : at };
      bansOld = false;
    }
    const { at, sig, since } = bans;
    return have >= since && have <= at ? { at, sig } : { at, bans: bans.bans, sig };
  });

  // ----- publications (news, events, settings and notices, in one signed document) -----
  // As the ban list: players pass it on. Made again when something is published, when something
  // that waited comes into it, and now and then, so what ended leaves it.
  let published: (Publications & { since: number }) | null = null;
  route('GET', '/publications', async (_req, url) => {
    const have = qInt(url, 'have', 0), seed = await hubSeed, t = now(), was = published;
    if (!was || was.at < status.published || t >= (was.next ?? Infinity) || t - was.at >= PUBLICATION_RULES.behindMs) {
      const doc = publications.document(t), at = Math.max(t, status.published, (was?.at ?? 0) + 1);
      const same = was !== null && canonicalJson(was.list) === canonicalJson(doc.list);
      published = { at, ...doc, sig: signValue(seed, { t: 'm2p.published', at, ...doc }), since: same ? was.since : at };
    }
    const { since, list, ...rest } = published!;
    return have >= since && have <= rest.at ? rest : { ...rest, list };
  });

  /** The gift of a publication, once per account: `given` false if it had it already. */
  route('POST', '/publications/claim', async (req) => {
    const a = await member(req);
    const { id } = await body(req, z.object({ id: PublicationId }));
    const p = publications.now(id, now());
    if (!p?.gift) fail(404, 'not_found');
    // What the hub can check; the rest (language, device, version, world, tags) is the player's word.
    const { roles, percent } = p!.audience ?? {};
    if (!isFor({ id, audience: { ...(roles ? { roles } : {}), ...(percent !== undefined ? { percent } : {}) } }, { account: a.id, roles: a.roles ?? [] })) fail(403, 'forbidden');
    const had = claims.get(id) ?? new Set<string>();
    if (had.has(a.id)) return { id, given: false };
    economy.give(a.id, p!.gift, 'gift');
    claims.set(id, had.add(a.id));
    return { id, given: true };
  });
  route('GET', '/publications/claimed', async (req) => {
    const a = await authed(req);
    return { ids: [...claims].filter(([, had]) => had.has(a.id)).map(([id]) => id).sort() };
  });

  route('GET', '/beacon', async () => beacon());

  // ----- solo / offline -----
  const marks = new Map<string, number>(); // account → how many entries of `loot` and `offline` are its
  const countMarks = () => {
    for (const m of [loot, offline]) for (const k of m.keys()) {
      const id = k.slice(0, k.indexOf('|'));
      marks.set(id, (marks.get(id) ?? 0) + 1);
    }
  };
  const addMark = (id: string) => {
    const n = marks.get(id) ?? 0;
    if (n >= MAX_MARKS) fail(409, 'limit_reached');
    marks.set(id, n + 1);
  };

  route('POST', '/loot/reveal', async (req) => {
    const a = await authed(req);
    const { boxId } = await body(req, z.object({ boxId: z.string().min(1).max(128) }));
    const n = loot.get(`${a.id}|${boxId}`) ?? 0;
    // Same seed until claimed: retrying, reloading or reconnecting never re-rolls.
    return { boxId, n, seed: await hmac(`loot|${a.id}|${boxId}|${n}`) };
  });

  route('POST', '/loot/claim', async (req) => {
    const a = await member(req);
    const { boxId, n } = await body(req, z.object({ boxId: z.string().min(1).max(128), n: z.number().int().min(0) }));
    const k = `${a.id}|${boxId}`;
    if ((loot.get(k) ?? 0) !== n) fail(409, 'conflict');
    if (n === 0) addMark(a.id);
    loot.set(k, n + 1);
    return { boxId, n: n + 1 };
  });

  /** Whether `entries` continue the chain at `fromHead` (length `fromLength`) up to `head` (length `length`). */
  const extends_ = (fromHead: string, fromLength: number, entries: unknown[], head: string, length: number): boolean => {
    if (fromLength + entries.length !== length) return false;
    let prev = fromHead;
    for (const [n, raw] of entries.entries()) {
      const e = raw as AttemptEntry;
      if (!e || typeof e !== 'object' || e.i !== fromLength + n || e.prev !== prev) return false;
      try {
        prev = AttemptChain.hashEntry(e);
      } catch {
        return false;
      }
    }
    return prev === head;
  };

  route('POST', '/offline/sync', async (req) => {
    const a = await member(req);
    const s = await body(req, z.object({
      checkpoint: z.string().max(128), head: z.string().max(128), length: z.number().int().min(0).max(1e9),
      // An extension of a session already sent: its head then and the entries since, so the hub
      // can check by hashing that the new head really continues it.
      from: z.object({ head: z.string().max(128), length: z.number().int().min(0) }).optional(),
      entries: z.array(z.unknown()).max(5000).optional(),
    }), 512 * 1024);
    const k = `${a.id}|${s.checkpoint}`;
    if (!offline.has(k)) addMark(a.id);
    const heads = offline.get(k) ?? new Set<string>();
    const before = heads.size; // before a longer head replaces its shorter self below
    // The answer to an earlier sync was lost and the player played on: not a second session but
    // the same one, longer. Proven by the entries, it replaces the shorter head.
    if (s.from && s.entries && !heads.has(s.head) && heads.has(s.from.head) && offlineLen.get(`${k}|${s.from.head}`) === s.from.length
      && extends_(s.from.head, s.from.length, s.entries, s.head, s.length)) {
      heads.delete(s.from.head);
      offlineLen.delete(`${k}|${s.from.head}`);
    }
    if (heads.size < MAX_BRANCHES && !heads.has(s.head)) {
      heads.add(s.head); // capped: a cheater could otherwise post endless branches
      offlineLen.set(`${k}|${s.head}`, s.length);
    }
    offline.set(k, heads);
    const flagged = heads.size > 1;
    // Once per new branch: resending the same heads used to add a flag every time and push the
    // operator's other flags out of the list.
    if (flagged && heads.size > before) flag({ account: a.id, kind: 'offline_branch', detail: s.checkpoint, at: now() });
    return { accepted: !flagged, flagged, branches: heads.size };
  });

  // ----- social -----
  route('GET', '/leaderboards/:board', async (req, url, [id]) => {
    const a = await authed(req);
    const limit = Math.min(100, Math.max(1, qInt(url, 'limit', 20)));
    const board = boards.get(id!) ?? new Map<string, number>(), up = ascending(id!);
    const before = (x: { player: string; score: number }, y: { player: string; score: number }) => (up ? x.score < y.score : x.score > y.score) || (x.score === y.score && x.player < y.player);
    let top = boardTop.get(id!);
    if (!top) {
      // The best 100 in one pass (a sorted list of at most 100, binary insertion): no full sort.
      top = [];
      for (const [player, score] of board) {
        const e = { player, score };
        if (top.length === 100 && !before(e, top[99]!)) continue;
        let lo = 0, hi = top.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (before(top[mid]!, e)) lo = mid + 1;
          else hi = mid;
        }
        top.splice(lo, 0, e);
        if (top.length > 100) top.pop();
      }
      if (boards.has(id!)) boardTop.set(id!, top);
    }
    // Where the one that asks is, on the list or not.
    const mine = { player: a.id, score: board.get(a.id) ?? 0 };
    let place = 1;
    if (board.has(a.id)) for (const [player, score] of board) if (before({ player, score }, mine)) place++;
    return {
      entries: top.slice(0, limit).map((e) => ({ ...e, ...(myCharacters(e.player)[0] ? { name: myCharacters(e.player)[0]!.name } : {}) })),
      ...(board.has(a.id) ? { mine: { score: mine.score, place } } : {}),
    };
  });

  const friendList = (id: string) => ({
    friends: [...(friends.get(id) ?? new Map())].sort(([a], [b]) => (a < b ? -1 : 1)).map(([account, status]) => ({ account, status })),
  });
  const setF = (a: string, b: string, s: FriendView['status'] | null) => {
    const m = friends.get(a) ?? new Map();
    if (s) m.set(b, s);
    else m.delete(b);
    friends.set(a, m);
  };

  const count = (id: string, s: FriendView['status']) => [...(friends.get(id)?.values() ?? [])].filter((x) => x === s).length;
  route('GET', '/friends', async (req) => friendList((await authed(req)).id));
  route('POST', '/friends/:id', async (req, _u, [other]) => {
    const a = await authed(req);
    const mine = friends.get(a.id)?.get(other!);
    const theirs = friends.get(other!)?.get(a.id);
    // A block looks exactly like an unknown account: the blocked player learns nothing.
    if (other === a.id || !accounts.has(other!) || isBanned(accounts.get(other!)!) || theirs === 'blocked' || mine === 'blocked') fail(404, 'not_found');
    if (mine === 'friends' || mine === 'pending_out') return friendList(a.id);
    if (theirs === 'pending_out') {
      if (count(a.id, 'friends') >= FRIEND_LIMITS.friends || count(other!, 'friends') >= FRIEND_LIMITS.friends) fail(409, 'limit_reached');
      setF(a.id, other!, 'friends');
      setF(other!, a.id, 'friends');
    } else {
      if (count(a.id, 'pending_out') >= FRIEND_LIMITS.pendingOut || count(other!, 'pending_in') >= FRIEND_LIMITS.pendingIn) fail(409, 'limit_reached');
      setF(a.id, other!, 'pending_out');
      setF(other!, a.id, 'pending_in');
    }
    return friendList(a.id);
  });
  /** Blocks an account: removes any link and hides you from its requests. */
  route('POST', '/friends/:id/block', async (req, _u, [other]) => {
    const a = await authed(req);
    if (other === a.id || !accounts.has(other!)) fail(404, 'not_found');
    if (friends.get(a.id)?.get(other!) !== 'blocked' && count(a.id, 'blocked') >= FRIEND_LIMITS.blocked) fail(409, 'limit_reached');
    setF(a.id, other!, 'blocked');
    if (friends.get(other!)?.get(a.id) !== 'blocked') setF(other!, a.id, null);
    return friendList(a.id);
  });
  /** Unfriends, cancels or declines a request, or unblocks. */
  route('DELETE', '/friends/:id', async (req, _u, [other]) => {
    const a = await authed(req);
    const mine = friends.get(a.id)?.get(other!);
    setF(a.id, other!, null);
    if (mine !== 'blocked' && friends.get(other!)?.get(a.id) !== 'blocked') setF(other!, a.id, null);
    return friendList(a.id);
  });

  // ----- matchmaking -----
  /** The ticket an account is in (its own, or its party leader's). */
  const ticketOf = (account: string) => {
    for (const [id, t] of tickets) if (t.members.includes(account)) return [id, t] as const;
    return undefined;
  };
  /** Tickets still waiting in a queue, oldest first (polled in the last 30 s: closed games drop out). */
  const waitingIn = (queue: string, size: number) =>
    [...tickets.entries()].filter(([, t]) => !t.room && t.queue === queue && t.size === size && t.seen > now() - MATCH_IDLE)
      .sort(([a, x], [b, y]) => x.joined - y.joined || (a < b ? -1 : 1));
  const blocked = (a: string, b: string) => friends.get(a)?.get(b) === 'blocked' || friends.get(b)?.get(a) === 'blocked';
  /**
   * Forms every match it can (same rule as the PHP hub): each waiting ticket, oldest first, takes
   * the next ones within its skill window that fit (a party counts all its members) and that
   * nobody in the group blocked. A ticket nobody is close to never holds up the others.
   */
  function tryMatch(queue: string, size: number) {
    let list = waitingIn(queue, size);
    for (let i = 0; i < list.length; i++) {
      const [firstId, first] = list[i]!;
      const window = matchWindow(now() - first.joined);
      const group = [firstId];
      let players = [...first.members];
      for (const [id, t] of list.slice(i + 1)) {
        if (players.length === size) break;
        if (players.length + t.members.length > size || Math.abs(t.skill - first.skill) > window) continue;
        if (t.members.some((m) => players.some((p) => blocked(m, p)))) continue;
        group.push(id);
        players = [...players, ...t.members];
      }
      if (players.length < size) continue;
      const room = `match:${randomHex(8)}`;
      players.sort();
      for (const id of group) Object.assign(tickets.get(id)!, { room, players, matchedAt: now() });
      list = list.filter(([id]) => !group.includes(id));
      i = -1; // start again from the oldest left
    }
  }
  const ticketView = (account: string) => {
    const [, t] = ticketOf(account) ?? [];
    if (!t || (t.room && t.matchedAt! < now() - MATCH_KEEP)) return { status: 'none' as const };
    if (t.room) return { status: 'matched' as const, queue: t.queue, room: t.room, players: t.players! };
    const waiting = waitingIn(t.queue, t.size).reduce((n, [, x]) => n + x.members.length, 0);
    return { status: 'waiting' as const, queue: t.queue, size: t.size, waiting, since: t.joined };
  };
  /** Takes an account out of any queue (with its whole party ticket, if it was in one). */
  const unqueue = (account: string) => {
    const found = ticketOf(account);
    if (found) tickets.delete(found[0]);
  };
  route('POST', '/match', async (req) => {
    const a = await authed(req);
    const b = await body(req, z.object({ queue: Room, size: z.number().int().min(2).max(64), skill: z.number().int().min(0).max(1_000_000).optional(), party: z.literal(true).optional() }));
    const t = now();
    for (const [id, x] of tickets) if ((x.room ? x.matchedAt! < t - MATCH_KEEP : x.seen < t - MATCH_IDLE)) tickets.delete(id);
    let members = [a.id];
    if (b.party) {
      // The leader queues the whole party.
      const p = parties.get(partyOf.get(a.id) ?? '') ?? fail(404, 'not_found');
      if (p!.leader !== a.id) fail(403, 'forbidden');
      if (p!.members.length > b.size) fail(400, 'bad_request');
      members = [...p!.members];
    }
    for (const m of members) unqueue(m);
    tickets.set(a.id, { queue: b.queue, size: b.size, skill: b.skill ?? 0, joined: t, seen: t, members });
    tryMatch(b.queue, b.size);
    return ticketView(a.id);
  });
  /** Poll it every few seconds while waiting: it keeps the ticket alive and forms matches. */
  route('GET', '/match', async (req) => {
    const a = await authed(req);
    const [, t] = ticketOf(a.id) ?? [];
    if (t && !t.room) {
      t.seen = now();
      tryMatch(t.queue, t.size);
    }
    return ticketView(a.id);
  });
  route('DELETE', '/match', async (req) => {
    unqueue((await authed(req)).id);
    return { ok: true };
  });

  // ----- shared data (a persistent world: chunks, buildings, a town's state) -----
  /** A player's own spaces (`player:<id>` and `player:<id>:…`), in order: they go in its data export and with its account. */
  const ownSpaces = (id: string) =>
    [...shared.entries()].filter(([space]) => space === `player:${id}` || space.startsWith(`player:${id}:`)).sort(([x], [y]) => (x < y ? -1 : 1));
  /** The account a `player:<id>` (or `player:<id>:…`) space belongs to; null for every other space. */
  const spaceOwner = (space: string) => (space.startsWith('player:') ? space.slice(7).split(':')[0]! : null);
  /**
   * Who may write a space: `player:<id>` (and `player:<id>:…`) is that player's (and your trusted
   * servers'), never another player's however much standing it has; the rest is for accounts with
   * standing (judges, your servers).
   */
  const canWrite = (a: Account, space: string) => {
    const owner = spaceOwner(space);
    return owner !== null ? owner === a.id || a.keys.some((k) => trusted.has(k)) : a.keys.some(eligibleKey);
  };
  const committeeSpace = (space: string) => listed(o.committeeSpaces, space);
  /** A value of a committee space not written for `committeeKeepDays`: as if it never was. */
  const lapsed = (space: string, v: { at?: number }) => {
    const days = o.committeeKeepDays ?? 90;
    return days > 0 && v.at !== undefined && now() - v.at > days * 86_400_000 && committeeSpace(space);
  };
  const kept = (space: string, key: string) => {
    const v = shared.get(space)?.get(key);
    return v && !lapsed(space, v) ? v : undefined;
  };
  route('GET', '/shared/:space/:key', async (req, _u, [space, key]) => {
    await authed(req);
    const v = kept(space!, key!);
    return { version: v?.version ?? 0, data: v?.data ?? null };
  });
  /** Keys of a space in order, with their versions, after `after` (100 at most): to load a world piece by piece. */
  route('GET', '/shared/:space', async (req, url, [space]) => {
    await authed(req);
    const after = qStr(url, 'after', 128) ?? '';
    const limit = Math.min(100, Math.max(1, qInt(url, 'limit', 100)));
    const keys = [...(shared.get(space!) ?? new Map()).entries()].filter(([k, v]) => k > after && !lapsed(space!, v)).sort(([x], [y]) => (x < y ? -1 : 1)).slice(0, limit);
    return { entries: keys.map(([key, v]) => ({ key, version: v.version })), cursor: keys.length ? keys[keys.length - 1]![0] : after };
  });
  /**
   * In a committee space (`committeeSpaces`): signed by two accounts at least (as `vouch` counts
   * them), each signing what is written; each signer account writes `COSIGNED_PER_MINUTE` a minute
   * at most there (two that agree cannot rewrite a whole world).
   */
  const cosigned = (space: string, key: string, version: number, data: unknown, signed: readonly (readonly [string, string])[] | undefined) => {
    if (!signed || !committeeSpace(space)) return false;
    const value = { t: 'm2p.shared', space, key, version, data };
    const by = new Set<string>();
    for (const [k, s] of signed) {
      const acc = voucher(k);
      if (acc && !by.has(acc.id) && verifyValue(k, value, s)) by.add(acc.id);
    }
    if (by.size < 2) return false;
    rateLimit([...by].map((id) => [`cw:${id}`, COSIGNED_PER_MINUTE] as [string, number]));
    return true;
  };
  /** Writes a value if `version` is the current one (0 for a new key): two writers can never overwrite each other. */
  route('PUT', '/shared/:space/:key', async (req, _u, [space, key]) => {
    const a = await member(req);
    const { version, data, signed } = await body(req, z.object({ version: z.number().int().min(0), data: z.unknown(), signed: z.array(z.tuple([Peer, z.string().max(256)])).max(9).optional() }), 80 * 1024);
    if (!canWrite(a, space!) && !cosigned(space!, key!, version, data ?? null, signed)) fail(403, 'forbidden');
    const size = utf8.encode(canonicalJson(data ?? null)).length;
    if (size > 65_536) fail(413, 'too_large');
    const sp = shared.get(space!) ?? new Map<string, SharedValue>();
    if ((kept(space!, key!)?.version ?? 0) !== version) fail(409, 'conflict');
    // Full: what lapsed leaves its place.
    if (!sp.has(key!) && sp.size >= SHARED_KEYS) for (const [k, v] of sp) if (lapsed(space!, v)) sp.delete(k);
    if (!sp.has(key!) && sp.size >= SHARED_KEYS) fail(409, 'limit_reached');
    const owner = spaceOwner(space!);
    if (owner !== null) {
      // A player's own spaces have a quota (they could otherwise fill the server's disk), whoever writes them.
      let keys = 0, bytes = size;
      for (const [s2, m] of ownSpaces(owner)) for (const [k2, v] of m) {
        if (s2 === space && k2 === key) continue;
        keys++;
        bytes += utf8.encode(canonicalJson(v.data ?? null)).length;
      }
      if (keys + 1 > PLAYER_KEYS || bytes > PLAYER_BYTES) fail(409, 'limit_reached');
    }
    sp.set(key!, { version: version + 1, data: data ?? null, at: now() });
    shared.set(space!, sp);
    return { version: version + 1, data: data ?? null };
  });

  // ----- parties (a group that plays together: its own room, queues together) -----
  const partyView = (p: Party) => ({ id: p.id, leader: p.leader, members: p.members, max: p.max, room: `party:${p.id}` });
  /** Leaves the current party: the next member leads; an empty party is gone. Any change cancels its queue ticket. */
  const leaveParty = (account: string) => {
    const p = parties.get(partyOf.get(account) ?? '');
    if (!p) return;
    unqueue(p.leader);
    p.members = p.members.filter((m) => m !== account);
    partyOf.delete(account);
    if (!p.members.length) {
      parties.delete(p.id);
      boxes.delete(`p:${p.id}`);
      for (const inv of partyInvites.values()) inv.delete(p.id);
    } else if (p.leader === account) p.leader = p.members[0]!;
  };
  const myParty = (account: string) => parties.get(partyOf.get(account) ?? '');
  const leaderOnly = (account: string) => {
    const p = myParty(account) ?? fail(404, 'not_found');
    if (p!.leader !== account) fail(403, 'forbidden');
    return p!;
  };
  route('POST', '/party', async (req) => {
    const a = await authed(req);
    const { max } = await body(req, z.object({ max: z.number().int().min(2).max(40).optional() }));
    leaveParty(a.id);
    const p: Party = { id: randomHex(8), leader: a.id, members: [a.id], max: max ?? 5 };
    parties.set(p.id, p);
    partyOf.set(a.id, p.id);
    return partyView(p);
  });
  route('GET', '/party', async (req) => {
    const a = await authed(req);
    const p = myParty(a.id);
    const inv = [...(partyInvites.get(a.id) ?? new Map<string, number>())].filter(([id, at]) => at > now() - INVITE_TTL && parties.has(id))
      .sort(([x, a1], [y, a2]) => a1 - a2 || (x < y ? -1 : 1)); // same order as the PHP hub
    return { party: p ? partyView(p) : null, invites: inv.map(([id]) => ({ party: id, from: parties.get(id)!.leader })) };
  });
  route('POST', '/party/invite', async (req) => {
    const a = await authed(req);
    const { to } = await body(req, z.object({ to: z.string().max(36) }));
    const p = leaderOnly(a.id);
    // A block, an unknown or banned account, or yourself: all look the same.
    if (to === a.id || !accounts.has(to) || isBanned(accounts.get(to)!) || blocked(a.id, to)) fail(404, 'not_found');
    const inv = partyInvites.get(to) ?? new Map<string, number>();
    for (const [id, at] of inv) if (at <= now() - INVITE_TTL) inv.delete(id);
    if (!inv.has(p.id) && inv.size >= 20) fail(409, 'limit_reached');
    inv.delete(p.id);
    inv.set(p.id, now());
    partyInvites.set(to, inv);
    return { ok: true };
  });
  route('POST', '/party/join', async (req) => {
    const a = await authed(req);
    const { id } = await body(req, z.object({ id: z.string().max(36) }));
    const at = partyInvites.get(a.id)?.get(id);
    const p = parties.get(id);
    if (at === undefined || at <= now() - INVITE_TTL || !p) fail(404, 'not_found');
    if (p!.members.length >= p!.max) fail(409, 'limit_reached');
    partyInvites.get(a.id)!.delete(id);
    leaveParty(a.id);
    unqueue(p!.leader);
    p!.members.push(a.id);
    partyOf.set(a.id, p!.id);
    return partyView(p!);
  });
  route('POST', '/party/leave', async (req) => {
    leaveParty((await authed(req)).id);
    return { ok: true };
  });
  route('POST', '/party/kick', async (req) => {
    const a = await authed(req);
    const { member } = await body(req, z.object({ member: z.string().max(36) }));
    const p = leaderOnly(a.id);
    if (member === a.id || !p.members.includes(member)) fail(404, 'not_found');
    leaveParty(member);
    return partyView(p);
  });
  route('POST', '/party/lead', async (req) => {
    const a = await authed(req);
    const { member } = await body(req, z.object({ member: z.string().max(36) }));
    const p = leaderOnly(a.id);
    if (!p.members.includes(member)) fail(404, 'not_found');
    unqueue(p.leader);
    p.leader = member;
    return partyView(p);
  });

  // ----- messages: to a friend, your guild, your party, or a public channel; kept for their readers -----
  const box = (k: string) => {
    const list = (boxes.get(k) ?? []).filter((m) => m.at > now() - MAIL_TTL);
    if (list.length) boxes.set(k, list);
    else boxes.delete(k);
    return list;
  };
  /** Id of the newest message to an account, its guild or its party (0 if none). */
  const latestMail = (id: string) => {
    const g = guildOf.get(id), p = partyOf.get(id);
    let n = 0;
    for (const k of [`a:${id}`, ...(g ? [`g:${g}`] : []), ...(p ? [`p:${p}`] : [])]) n = Math.max(n, boxes.get(k)?.at(-1)?.id ?? 0);
    return n;
  };
  /** Public channels this hub offers (`chatChannels`, default `['global']`). */
  const channels = new Set(o.chatChannels ?? ['global']);
  for (const c of channels) if (!/^[\w.:-]{1,32}$/.test(c)) throw new Error(`createHub: chat channel ${JSON.stringify(c)} must be 1–32 characters of [A-Za-z0-9_.:-]`);
  route('POST', '/messages', async (req) => {
    const a = await authed(req);
    const b = await body(req, z.object({
      to: z.string().max(36).optional(), guild: z.literal(true).optional(), party: z.literal(true).optional(), channel: z.string().max(32).optional(), text: z.string().max(4000),
    }));
    if ((a.mutedUntil ?? 0) > now()) fail(403, 'muted');
    const text = cleanText(b.text, MAIL_MAX) ?? fail(400, 'bad_request');
    if ([b.to, b.guild, b.party, b.channel].filter((x) => x !== undefined).length !== 1) fail(400, 'bad_request'); // exactly one
    const g = guildOf.get(a.id), p = partyOf.get(a.id);
    // Not a friend looks like an unknown account, as everywhere else.
    if (b.to !== undefined && friends.get(a.id)?.get(b.to) !== 'friends') fail(404, 'not_found');
    if ((b.guild && !g) || (b.party && !p) || (b.channel !== undefined && !channels.has(b.channel))) fail(404, 'not_found');
    // What this sender sent in the last minute (kept per sender: no scan of every box on each message).
    const recent = (sentAt.get(a.id) ?? []).filter((t) => t > now() - 60_000);
    if (recent.length >= MAIL_PER_MINUTE) fail(429, 'rate_limited');
    recent.push(now());
    sentAt.set(a.id, recent);
    if (sentAt.size > 50_000) for (const [id, ts] of sentAt) if (!ts.some((t) => t > now() - 60_000)) sentAt.delete(id);
    const [k, where] = b.to !== undefined ? [`a:${b.to}`, { to: b.to }] : b.guild ? [`g:${g}`, { guild: g! }] : b.party ? [`p:${p}`, { party: p! }] : [`c:${b.channel}`, { channel: b.channel! }];
    const list = box(k);
    list.push({ id: ++mailSeq.n, from: a.id, ...where, text, at: now() });
    boxes.set(k, list.slice(-MAIL_BOX));
    return { id: mailSeq.n };
  });
  /**
   * Messages to me, my guild and my party, and the public `channels` I ask for, after `after`,
   * oldest first (100 at most; go on from `cursor`). Lines from players I blocked are left out.
   */
  route('GET', '/messages', async (req, url) => {
    const a = await authed(req);
    const after = Math.max(0, qInt(url, 'after', 0));
    const asked = (qStr(url, 'channels', 300) ?? '').split(',').filter(Boolean);
    if (asked.length > 8 || asked.some((c) => !channels.has(c))) fail(400, 'bad_request');
    const g = guildOf.get(a.id), p = partyOf.get(a.id);
    const keys = [`a:${a.id}`, ...(g ? [`g:${g}`] : []), ...(p ? [`p:${p}`] : []), ...[...new Set(asked)].map((c) => `c:${c}`)];
    const mine = friends.get(a.id);
    const all = keys.flatMap(box).filter((m) => m.id > after && mine?.get(m.from) !== 'blocked').sort((x, y) => x.id - y.id).slice(0, 100);
    return { messages: all, cursor: all.length ? all[all.length - 1]!.id : after };
  });

  route('POST', '/invites', async (req) => {
    const a = await authed(req);
    const { to, room } = await body(req, z.object({ to: z.string().max(36), room: Room }));
    // Not a friend looks like an unknown account, as with friend requests.
    if (friends.get(a.id)?.get(to) !== 'friends') fail(404, 'not_found');
    const m = invites.get(to) ?? new Map();
    m.delete(a.id);
    m.set(a.id, { room, at: now() });
    invites.set(to, m);
    return { ok: true };
  });
  route('GET', '/invites', async (req) => {
    const a = await authed(req);
    const mine = friends.get(a.id);
    const live = [...(invites.get(a.id) ?? new Map())].filter(([from, i]) => i.at > now() - INVITE_TTL && mine?.get(from) === 'friends');
    live.sort(([fa, x], [fb, y]) => y.at - x.at || (fa < fb ? -1 : 1)); // same order as PHP
    return { invites: live.map(([from, i]) => ({ from, room: i.room, at: i.at })) };
  });
  /** Dismisses (or, after joining, clears) the invite from that friend. */
  route('DELETE', '/invites/:id', async (req, _u, [from]) => {
    const a = await authed(req);
    invites.get(a.id)?.delete(from!);
    return { ok: true };
  });

  route('POST', '/guilds', async (req) => {
    const a = await member(req);
    const { name } = await body(req, z.object({ name: DisplayName }));
    if (guildOf.has(a.id)) fail(409, 'conflict');
    if ([...guilds.values()].some((g) => g.name.toLowerCase() === name.toLowerCase())) fail(409, 'conflict');
    const g = { id: crypto.randomUUID(), name, owner: a.id, members: [a.id] };
    guilds.set(g.id, g);
    guildOf.set(a.id, g.id);
    return g;
  });
  route('POST', '/guilds/:id/join', async (req, _u, [id]) => {
    const a = await authed(req);
    const g = guilds.get(id!) ?? fail(404, 'not_found');
    if (guildOf.has(a.id)) fail(409, 'conflict');
    const cap = o.guildMaxMembers ?? 500;
    if (cap > 0 && g!.members.length >= cap) fail(409, 'limit_reached');
    g!.members.push(a.id);
    guildOf.set(a.id, g!.id);
    return g;
  });
  route('POST', '/guilds/:id/leave', async (req, _u, [id]) => {
    const a = await authed(req);
    const g = guilds.get(id!) ?? fail(404, 'not_found');
    if (guildOf.get(a.id) !== g!.id) fail(409, 'conflict');
    g!.members = g!.members.filter((m) => m !== a.id);
    guildOf.delete(a.id);
    if (!g!.members.length) {
      guilds.delete(g!.id);
      boxes.delete(`g:${g!.id}`);
    } else if (g!.owner === a.id) g!.owner = g!.members[0]!;
    return { ok: true };
  });
  route('GET', '/guilds/:id', async (req, _u, [id]) => {
    await authed(req);
    return guilds.get(id!) ?? fail(404, 'not_found');
  });

  // ----- admin and staff -----
  const staffRoles = o.staffRoles ?? DEFAULT_STAFF_ROLES;
  const permsOf = (roles: readonly string[] = []) => new Set(roles.flatMap((r) => (Object.hasOwn(staffRoles, r) ? staffRoles[r]! : [])));
  /** The admin token, or a staff session with `perm`. Returns who acts ('token' or an account id) and whether it may do everything. */
  const staff = async (req: Request, ...any: string[]): Promise<{ actor: string; all: boolean; may: ReadonlySet<string> }> => {
    if (req.headers.has('x-admin-token')) {
      if (!o.adminToken || !safeEqual(req.headers.get('x-admin-token') ?? '', o.adminToken)) fail(403, 'forbidden');
      return { actor: 'token', all: true, may: new Set(['*']) };
    }
    if (!req.headers.has('authorization')) fail(403, 'forbidden');
    const a = await authed(req);
    const p = permsOf(a.roles);
    if (!p.has('*') && !any.some((x) => p.has(x))) fail(403, 'forbidden');
    return { actor: a.id, all: p.has('*'), may: p };
  };
  /** Only a full admin acts on another member of staff (a moderator cannot ban an admin). */
  const target = (who: { all: boolean }, id: string): Account => {
    const a = accounts.get(id) ?? fail(404, 'not_found');
    if (!who.all && permsOf(a!.roles).size > 0) fail(403, 'forbidden');
    return a!;
  };
  const log = (who: { actor: string }, action: string, targetId: string, detail: unknown = '') => {
    staffLog.push({ at: now(), actor: who.actor, action, target: targetId, detail: (typeof detail === 'string' ? detail : canonicalJson(detail)).slice(0, 512) });
    if (staffLog.length > 1000) staffLog.splice(0, staffLog.length - 1000);
  };
  /** Ends the account's sessions and edge tickets and frees its seats (it can sign in again unless banned). */
  const kick = (a: Account) => {
    a.sv++;
    revoke(a.id);
    seats.delete(a.id);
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

  // ----- reports, verdicts and appeals -----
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

  route('POST', '/admin/trust', async (req) => {
    const who = await staff(req, 'trust');
    const b = await body(req, z.object({ key: Peer, trusted: z.boolean() }));
    if (b.trusted) trusted.add(b.key);
    else trusted.delete(b.key);
    log(who, 'trust', b.key, String(b.trusted));
    return { key: b.key, trusted: b.trusted };
  });

  route('POST', '/admin/grant', async (req) => {
    const who = await staff(req, 'grant');
    const b = await body(req, z.object({ accountId: z.string().max(36), grant: z.record(z.string(), z.unknown()) }));
    const out = economy.adminGrant(b.accountId, b.grant);
    log(who, 'grant', b.accountId, b.grant);
    return out;
  });

  route('POST', '/admin/ban', async (req) => {
    const who = await staff(req, 'ban');
    const { accountId, banned, until } = await body(req, z.object({ accountId: z.string().max(36), banned: z.boolean(), until: z.number().int().min(0).optional() }));
    const a = target(who, accountId);
    if (banned && until !== undefined && until <= now()) fail(400, 'bad_request');
    setBan(who, a, banned, until);
    return view(a);
  });

  route('POST', '/admin/mute', async (req) => {
    const who = await staff(req, 'mute');
    const { accountId, until } = await body(req, z.object({ accountId: z.string().max(36), until: z.number().int().min(0) }));
    const a = target(who, accountId);
    if (until > now()) a.mutedUntil = until;
    else delete a.mutedUntil;
    log(who, until > now() ? 'mute' : 'unmute', a.id, String(until));
    return { id: a.id, mutedUntil: a.mutedUntil ?? 0 };
  });

  route('POST', '/admin/kick', async (req) => {
    const who = await staff(req, 'kick');
    const { accountId } = await body(req, z.object({ accountId: z.string().max(36) }));
    kick(target(who, accountId));
    log(who, 'kick', accountId);
    return { ok: true };
  });

  route('POST', '/admin/roles', async (req) => {
    const who = await staff(req, 'roles');
    const { accountId, roles } = await body(req, z.object({ accountId: z.string().max(36), roles: z.array(z.string().regex(ROLE)).max(8) }));
    const a = target(who, accountId); // only a full admin changes another member of staff
    if (!who.all) {
      // Nobody hands out more than they have: every permission of the new roles must be the caller's own.
      const mine = permsOf(accounts.get(who.actor)?.roles);
      if ([...permsOf(roles)].some((p) => !mine.has(p))) fail(403, 'forbidden');
    }
    a!.roles = [...new Set(roles)].sort();
    if (!a!.roles.length) delete a!.roles;
    kick(a!); // the new roles count from the next sign-in (edge tickets carry them)
    log(who, 'roles', a!.id, roles.join(','));
    return view(a!);
  });

  /**
   * Maintenance and the client version; every field is optional. Maintenance takes everyone else
   * out at once: every request of theirs (polls included) gets 503 `maintenance`, and their
   * sessions still work when it ends.
   */
  route('POST', '/admin/status', async (req) => {
    const b = await body(req, z.object({
      maintenance: z.boolean().optional(), message: z.string().max(2000).optional(),
      allowRoles: z.array(z.string().regex(ROLE)).max(16).optional(), allowAccounts: z.array(z.string().max(36)).max(100).optional(),
      clientVersion: z.string().max(32).optional(),
    }));
    const fields = ['maintenance', 'message', 'allowRoles', 'allowAccounts', 'clientVersion'] as const;
    if (fields.every((k) => b[k] === undefined)) fail(400, 'bad_request');
    const who = await staff(req, 'maintenance');
    // Text players will read: cleaned as chat is, 500 characters at most; '' clears it.
    if (b.message) b.message = cleanText(b.message, 500) ?? fail(400, 'bad_request');
    if (b.clientVersion !== undefined && b.clientVersion !== '' && !/^[0-9A-Za-z._+-]{1,32}$/.test(b.clientVersion)) fail(400, 'bad_request');
    for (const k of fields) if (b[k] !== undefined) (status as unknown as Record<string, unknown>)[k] = b[k];
    status.rev++;
    log(who, 'status', '', b);
    wakeSome();
    return publicStatus();
  });

  /** What was published: what goes on, what waits, and the last that ended; with how many claimed each gift. */
  route('GET', '/admin/publications', async (req) => {
    await staff(req, 'announce', 'config');
    return { publications: publications.list.map((p) => ({ ...p, ...(p.gift ? { claimed: claims.get(p.id)?.size ?? 0 } : {}) })) };
  });
  route('POST', '/admin/publications', async (req) => {
    const b = await body(req, NewPublicationBody);
    const who = await staff(req, b.type === 'config' ? 'config' : 'announce');
    if (b.gift !== undefined && !who.all) await staff(req, 'grant');
    const t = now(), from = Math.max(b.from ?? 0, soonest(b.type, t)), last = publications.last(b.id);
    if (last && last.type !== b.type) fail(409, 'conflict');
    if ((b.until !== undefined && b.until <= from) || (b.type === 'event' && b.until === undefined)) fail(400, 'bad_request');
    if ((b.type === 'news' || b.type === 'notice') && !b.title && !b.body) fail(400, 'bad_request');
    if (b.type === 'config' ? !b.content || b.gift !== undefined : b.gift !== undefined && !economy.mayGive(b.gift)) fail(400, 'bad_request');
    const p: Publication = {
      id: b.id, type: b.type, version: (last?.version ?? 0) + 1, from, ...(b.until !== undefined ? { until: b.until } : {}),
      ...(b.audience && Object.keys(b.audience).length ? { audience: b.audience } : {}),
      ...(b.title ? { title: b.title } : {}), ...(b.body ? { body: b.body } : {}), ...(b.content ? { content: b.content } : {}), ...(b.gift ? { gift: b.gift as Grant } : {}),
    };
    const size = (x: unknown) => utf8.encode(canonicalJson(x)).length;
    if (size(p) > PUBLICATION_RULES.bytes) fail(413, 'too_large');
    const others = publications.list.filter((x) => (x.id !== p.id || x.from < from) && (x.until ?? Infinity) > t);
    if (others.length + 1 > PUBLICATION_RULES.kept || size([...others, p]) > PUBLICATION_RULES.total) fail(409, 'limit_reached');
    publications.publish(p);
    changedPublications(who, 'publish', `${p.id} ${p.version}`, p);
    return p;
  });
  /** Ends it: at once, or a minute later for an event or a setting (every screen at the same tick). */
  route('DELETE', '/admin/publications/:key', async (req, _u, [id]) => {
    const p = publications.last(id!);
    const who = await staff(req, p?.type === 'config' ? 'config' : 'announce');
    if (!p || !publications.withdraw(id!, soonest(p.type, now()))) fail(404, 'not_found');
    changedPublications(who, 'withdraw', id!);
    return { id };
  });
  const changedPublications = (who: { actor: string }, what: string, id: string, detail: unknown = '') => {
    // (After any document made this same millisecond: the next one asked for is made again.)
    status.published = Math.max(now(), (published?.at ?? 0) + 1);
    status.rev++;
    for (const k of claims.keys()) if (!publications.last(k)) claims.delete(k);
    log(who, what, id, detail);
    wakeSome();
  };

  /** Who asks, and what it may do (`*`: everything): what the staff page shows. */
  route('GET', '/admin/me', async (req) => {
    if (req.headers.has('x-admin-token')) return { actor: (await staff(req)).actor, may: ['*'] };
    if (!req.headers.has('authorization')) fail(403, 'forbidden');
    const a = await authed(req), may = [...permsOf(a.roles)].sort();
    if (!may.length) fail(403, 'forbidden');
    return { actor: a.id, may };
  });

  /** An account, by its id, one of its keys or its email: what the staff needs to help or judge it. */
  route('GET', '/admin/account', async (req, url) => {
    const { may } = await staff(req, 'flags', 'judge', 'ban', 'mute', 'kick', 'grant', 'undo', 'roles'), q = (url.searchParams.get('q') ?? '').trim();
    if (!q || q.length > 254) fail(400, 'bad_request');
    const id = q.includes('@') ? [...accounts.values()].find((x) => x.email === q.toLowerCase())?.id : keyOwner.get(q) ?? q;
    const a = accounts.get(id ?? '') ?? fail(404, 'not_found');
    const judge = may.has('*') || may.has('judge');
    return {
      account: view(a!), bannedUntil: isBanned(a!) ? a!.bannedUntil ?? 0 : null, mutedUntil: (a!.mutedUntil ?? 0) > now() ? a!.mutedUntil! : null,
      balances: economy.assets(a!.id, { limit: 1 }).balances, items: economy.itemsOf(a!.id),
      ...(judge ? { reports: justice.about(a!.id), verdicts: justice.list({ account: a!.id }).map(verdictView) } : {}),
    };
  });

  /** What the hub noticed by itself, newest first. */
  route('GET', '/admin/flags', async (req) => {
    await staff(req, 'flags');
    return { flags: flags.slice(-500).reverse() };
  });
  /** What staff did, newest first. */
  route('GET', '/admin/log', async (req) => {
    await staff(req, 'flags');
    return { log: staffLog.slice(-500).reverse() };
  });
  /**
   * Who is online on this hub: every player present in a room, by room and key, a page at a time
   * (`after` = the `next` of the previous page). The work is done only when staff ask.
   */
  route('GET', '/admin/online', async (req, url) => {
    await staff(req, 'flags');
    const limit = Math.min(1000, Math.max(1, qInt(url, 'limit', 500)));
    const after = url.searchParams.get('after') ?? '';
    if (after.length > 129) fail(400, 'bad_request');
    const t = now();
    const all: [string, string][] = [];
    for (const [room, m] of presence) for (const [peer, exp] of m) if (exp >= t) all.push([room, peer]);
    const key = ([room, peer]: [string, string]) => `${room}/${peer}`; // '/' is in no room name
    const cmp = (x: [string, string], y: [string, string]) => (x[0] !== y[0] ? (x[0] < y[0] ? -1 : 1) : x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0);
    const cut = after.lastIndexOf('/');
    const from: [string, string] = cut < 0 ? ['', ''] : [after.slice(0, cut), after.slice(cut + 1)];
    const rest = all.filter((x) => cmp(x, from) > 0).sort(cmp);
    const page = rest.slice(0, limit);
    return {
      total: all.length,
      players: page.map(([room, peer]) => {
        const account = keyOwner.get(peer) ?? null;
        return { room, peer, account, guest: account ? accounts.get(account)?.guest === true : false, info: peerInfo.get(`${room}|${peer}`) ?? '' };
      }),
      next: rest.length > limit ? key(page.at(-1)!) : null,
    };
  });

  /** Every room on this hub (oldest first, at most 200), for staff. */
  route('GET', '/admin/rooms', async (req, url) => {
    await staff(req, 'rooms');
    const type = url.searchParams.get('type');
    return roomBook.adminList(type === null ? undefined : type);
  });

  /** Closes a room at once: its members' next renewal answers 404 and their game leaves it. */
  route('POST', '/admin/rooms/close', async (req) => {
    const who = await staff(req, 'rooms');
    const { room } = await body(req, z.object({ room: RoomId }));
    roomBook.close(room);
    log(who, 'close_room', room);
    return {};
  });

  // ----- dispatcher -----
  async function fetchHandler(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const origin = req.headers.get('origin');
    const cors: Record<string, string> =
      origin && o.allowedOrigins?.includes(origin)
        ? { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PUT, DELETE', 'access-control-max-age': '600', vary: 'origin' }
        : {};
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const json = (status: number, data: unknown) =>
      new Response(canonicalJson(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...cors } }); // the same headers as the PHP hub
    try {
      const ip = o.ipOf?.(req)
        // (The last address of the list is the one your proxy added: the first ones are whatever the client sent.)
        ?? (o.trustedIpHeaders?.map((h) => req.headers.get(h)).find(Boolean)?.split(',').at(-1)?.trim() || undefined)
        ?? clientIps.get(req) ?? noClientIp();
      await rateLimitFor(req, ip);
      reqIp.set(req, ip);
      sweep();
      // Bodies over 512 KiB are refused before anything else, as in the PHP hub.
      let r = req;
      if (req.method !== 'GET' && req.method !== 'HEAD' && req.body) {
        if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) fail(413, 'too_large');
        // Read in pieces and stop at the limit: a chunked body without a length (Bun, Deno, workers)
        // is never buffered whole just to be refused.
        const reader = req.body.getReader();
        const parts: Uint8Array[] = [];
        let size = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > MAX_BODY) {
            reader.cancel().catch(() => {}); // never an unhandled rejection
            fail(413, 'too_large');
          }
          parts.push(value);
        }
        const buf = new Uint8Array(size);
        let at = 0;
        for (const p of parts) {
          buf.set(p, at);
          at += p.length;
        }
        r = new Request(req.url, { method: req.method, headers: req.headers, body: buf });
        reqIp.set(r, ip);
      }
      // The staff page for `GET /v1/admin/online`: static, it asks for the token and keeps it in memory only.
      if (!o.edgeOnly && url.pathname === '/admin' && (r.method === 'GET' || r.method === 'HEAD')) {
        return new Response(ADMIN_PAGE, { status: 200, headers: ADMIN_PAGE_HEADERS });
      }
      for (const [method, re, h] of routes) {
        // Edge hubs also answer /status (they follow the anchor hub's), or players connected only to
        // an edge would never hear about maintenance or a new version; and public rooms, whose
        // presence lives on the edge (an anchor hub's list would be empty).
        if (o.edgeOnly && !/^\/v1\/(health|status$|worlds$|key$|signal\/)/.test(url.pathname)) break;
        const m = url.pathname.match(re);
        // HEAD is answered as GET (load balancers and uptime monitors check /v1/health with it); the
        // server sends no body for a HEAD.
        if (m && (method === r.method || (method === 'GET' && r.method === 'HEAD'))) return json(200, await h(r, url, m.slice(1).map(decodeParam)));
      }
      if (!o.edgeOnly) for (const x of extra) {
        const m = x.route.method === r.method && url.pathname.match(x.re);
        if (!m) continue;
        const params = Object.fromEntries(x.names.map((n, i) => [n, decodeParam(m[i + 1]!)]));
        const req2 = r;
        const out = await x.route.handler({
          req: req2, url, params, fail,
          account: async () => {
            const a = await authed(req2);
            return { id: a.id, keys: [...a.keys] };
          },
          body: () => body(req2, z.unknown()),
        });
        return json(200, out ?? null);
      }
      return json(404, { error: 'not_found' });
    } catch (e) {
      if (e instanceof Fail) return json(e.status, { ...e.more, error: e.code });
      if (e instanceof z.ZodError) return json(400, { error: 'bad_request' });
      broke(`${req.method} ${url.pathname}`, e);
      return json(500, { error: 'internal' });
    }
  }

  /** Everything that must survive a restart (signalling and rate limits are ephemeral). */
  const persistent = () => ({
    accounts, keyOwner, reputation, saves, receipts, loot, offline, boards, friends, guilds, guildOf, flags,
    trusted, reports: opinions, said: justice.reports, verdicts: justice.verdicts, revocations, archivedIds, given, ledger: ledger.byPlayer, ledgerSeq: ledger.seq, archivedBefore: ledger.archivedBefore,
    shared, boxes, mailSeq: mailSeq.n, characters, offlineLen, status, publications: publications.list, claims, staffLog, rooms: roomBook.dump(),
  });
  if (o.restore) {
    const s = parseState<ReturnType<typeof persistent> & { v: number; economy: Parameters<Economy['load']>[0] }>(o.restore);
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
  }

  return {
    fetch: fetchHandler,
    /**
     * Serialises the hub's state (accounts, holdings, receipts, ledger…) to a
     * string for `createHub({ restore })`. Write it atomically (temp file +
     * rename). It contains password hashes and personal data: store it like a database.
     */
    snapshot: (): string => stringifyState({ v: 1, ...persistent(), economy: economy.dump() }),
    /**
     * Moves final receipts older than `before` (ms) out of memory and returns
     * them as NDJSON with a SHA-256 Merkle root, for cold storage. Their ids
     * stay, so they can never be credited again; holdings are unaffected
     * (they are already applied). `GET /v1/ledger` then reports `archivedBefore`.
     */
    archive: async (before: number): Promise<{ count: number; root: string; ndjson: string; archivedBefore: number }> => {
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
    },
    /**
     * For your own endpoints next to the hub's: returns the logged-in account
     * of a request, or null. Compose with `fetch` (custom routes first).
     *
     * @example
     * ```ts
     * const hub = createHub({ secret });
     * export default { fetch: async (req: Request) => new URL(req.url).pathname === '/game/daily'
     *   ? Response.json(await daily((await hub.authenticate(req))!)) : hub.fetch(req) };
     * ```
     */
    authenticate: async (req: Request): Promise<AccountView | null> => {
      try {
        return view(await authed(req));
      } catch {
        return null;
      }
    },
  };
}

/**
 * What `toNodeHandler` reads of Node's `IncomingMessage`, typed by shape so that a browser game
 * importing `@mesh2play/hub` (for `HubClient`) type-checks without `@types/node`.
 */
export interface NodeRequestLike extends AsyncIterable<Uint8Array | string> {
  url?: string;
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  socket: { remoteAddress?: string };
  destroy(): void;
}

/** What `toNodeHandler` uses of Node's `ServerResponse` (see `NodeRequestLike`). */
export interface NodeResponseLike {
  readonly headersSent: boolean;
  readonly writableEnded: boolean;
  writeHead(status: number, headers: Record<string, string | string[]>): unknown;
  end(body?: string | Uint8Array): unknown;
  destroy(): void;
}

/** Something failed inside: for whoever runs the hub, in the server's log (the answer never says what). */
function broke(where: string, e: unknown): void {
  console.error(`mesh2play hub: ${where} failed: ${e instanceof Error ? e.stack ?? e.message : String(e)}`);
}

/** Adapts a fetch-style handler (`hub.fetch`) to Node's `http.createServer`. */
export function toNodeHandler(handler: (req: Request) => Promise<Response>) {
  const send = (res: NodeResponseLike, status: number, error: string) => {
    if (!res.headersSent) res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(`{"error":"${error}"}`);
  };
  return async (req: NodeRequestLike, res: NodeResponseLike): Promise<void> => {
    // Nothing a client sends may throw out of here: an unhandled rejection stops the whole Node
    // process. A Host header with a space ("a b"), a TRACE request or a body cut off half-way
    // each brought the hub down for every player.
    try {
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const part of req) {
        const c = typeof part === 'string' ? new TextEncoder().encode(part) : part;
        size += c.length;
        if (size > MAX_BODY) {
          send(res, 413, 'too_large');
          req.destroy();
          return;
        }
        chunks.push(c);
      }
      let request: Request;
      try {
        // The path only: the Host header plays no part in routing, and a malformed one made the URL throw.
        const url = new URL(req.url ?? '/', 'http://localhost');
        request = new Request(`http://localhost${url.pathname}${url.search}`, {
          method: req.method,
          headers: req.headers as Record<string, string>,
          body: ['GET', 'HEAD'].includes(req.method ?? '') ? undefined : concatBytes(chunks),
        });
      } catch {
        return send(res, 400, 'bad_request'); // a method fetch refuses (TRACE, CONNECT), an unparsable path
      }
      let r: Response;
      try {
        r = await handler(withClientIp(request, req.socket.remoteAddress ?? 'unknown')); // the socket address, out of reach of the client's headers
      } catch (e) {
        broke(`${request.method} ${new URL(request.url).pathname}`, e);
        return send(res, 500, 'internal');
      }
      // Each Set-Cookie on its own line: Object.fromEntries joined two cookies into one broken header.
      const headers: Record<string, string | string[]> = Object.fromEntries(r.headers);
      const cookies = r.headers.getSetCookie?.() ?? [];
      if (cookies.length) headers['set-cookie'] = cookies;
      res.writeHead(r.status, headers);
      res.end(new Uint8Array(await r.arrayBuffer()));
    } catch {
      // The client went away mid-request, or the response could not be written: nothing to answer.
      if (!res.writableEnded) {
        try {
          send(res, 500, 'internal');
        } catch {
          res.destroy();
        }
      }
    }
  };
}

function concatBytes(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
