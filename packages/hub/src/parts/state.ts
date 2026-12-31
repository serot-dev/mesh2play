// Mesh2Play — developed by Serot.Dev — MIT License
/** What the hub keeps, all of it in memory, and the questions every part asks about it. */
import { toHex } from '@mesh2play/core';
import { type Receipt, publicKeyOf, signValue } from '@mesh2play/proof';
import { LoginThrottle } from '../auth/throttle';
import { Economy } from '../economy';
import { checkEdges } from '../edges';
import { fail } from '../errors';
import { Justice } from '../justice';
import type { HubStatus, HubOptions } from '../options';
import { PublicationBook } from '../publications';
import { RoomBook } from '../rooms';
import { enc } from '../text';
import type { ReceiptStatus, FriendView, AccountView } from '../types';

/** A value of a shared space, its version, and when it was written (`committeeKeepDays`; none: before 0.5). */
export type SharedValue = { version: number; data: unknown; at?: number };

export interface Mail {
  id: number;
  from: string;
  to?: string;
  guild?: string;
  party?: string;
  channel?: string;
  text: string;
  at: number;
}

/** A character of an account: its name is unique on the hub, and it has a save of its own. */
export interface Character {
  id: string;
  name: string;
  created: number;
  save: { version: number; data: unknown };
}

export interface Party {
  id: string;
  leader: string;
  members: string[];
  max: number;
}

export interface Ticket {
  /** Who plays: the account that queued, or its whole party. */
  members: string[];
  queue: string;
  size: number;
  /** Once the oldest has waited `waitSeconds`, `min` players are enough (`min` = `size`: only a full match). */
  min: number;
  waitSeconds: number;
  skill: number;
  joined: number;
  seen: number;
  room?: string;
  players?: string[];
  matchedAt?: number;
}

export interface Account {
  id: string;
  email: string | null;
  hash: string | null;
  googleSub: string | null;
  keys: string[];
  /** Keys retired to make room for a new device: still this account's (old receipts, no one else may claim them), no longer active. */
  retired?: string[];
  banned: boolean;
  sv: number;
  /** When it was made (ms); accounts from before 0.6 do not have it. */
  created?: number;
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

/** Flags kept for the admin (newest first); same number in the PHP hub. */
const MAX_FLAGS = 10_000;

export type State = ReturnType<typeof createState>;
export function createState(o: HubOptions) {
  if (!o.secret || o.secret.length < 32) throw new Error('createHub: secret must be at least 32 characters');
  const now = o.now ?? (() => Date.now());
  const key = crypto.subtle.importKey('raw', enc.encode(o.secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const hmac = async (msg: string) => toHex(await crypto.subtle.sign('HMAC', await key, enc.encode(msg)));
  const throttle = new LoginThrottle({ now });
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
  const waiters = new Map<string, Set<() => void>>(); // room|peer, or an edge hub's run → long-polls waiting
  /** Players in a room through an edge hub (`room|peer` → its run), and the signals that wait for each run. */
  const viaEdge = new Map<string, string>();
  const outbox = new Map<string, { id: number; room: string; to: string; from: string; data: string; at: number }[]>();
  /** Edge hub's key → each time it was started (its run; '': present by itself) → since when, and when it last asked. For the staff. */
  const edgeRuns = new Map<string, Map<string, { since: number; seen: number }>>();
  /**
   * The status changed: a few of the polls waiting end now, so somebody knows at once (players tell
   * each other what was published); the rest as they end by themselves, not everybody asking at the
   * same moment.
   */
  const wakeSome = () => {
    const all = [...waiters.values()], step = Math.max(1, Math.floor(all.length / 16));
    for (let i = 0; i < all.length; i += step) for (const wake of [...all[i]!]) wake();
  };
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
  // The hub's Ed25519 key, made from its secret: seats and kicks are signed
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
  const status: HubStatus = { rev: 0, maintenance: false, message: '', allowRoles: ['admin', 'gm', 'moderator'], allowAccounts: [], clientVersion: '', published: 0, bans: 0 };
  /** What staff did (newest last; the last 1000 kept), same in the PHP hub. */
  const staffLog: { at: number; actor: string; action: string; target: string; detail: string }[] = [];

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
  /** Whether a name is in a list of names and prefixes ending in `*`. */
  const listed = (list: readonly string[] | undefined, name: string) => (list ?? []).some((p) => (p.endsWith('*') ? name.startsWith(p.slice(0, -1)) : name === p));

  /** Keeps the newest flags only (admin evidence; the PHP hub keeps the same number). */
  const flag = (f: { account: string; kind: string; detail: string; at: number }) => {
    flags.push(f);
    if (flags.length > MAX_FLAGS) flags.splice(0, flags.length - MAX_FLAGS);
  };

  function rep(k: string) {
    return reputation.get(k) ?? 0;
  }

  const trusted = new Set<string>();
  const opinions = new Map<string, number>(); // account | node → what its `agree` gave
  const justice = new Justice();
  const publications = new PublicationBook();
  /** Publication id → the accounts that claimed its gift. */
  const claims = new Map<string, Set<string>>();
  const minJudge = o.judgeMinReputation ?? 100;
  const edges = checkEdges(o.edges ?? []);
  const edgeKeys: ReadonlySet<string> = new Set(edges.map((a) => a.key));
  const eligibleKey = (k: string) => trusted.has(k) || rep(k) >= minJudge;

  /** Final receipts in order, indexed per player (so reading one ledger never scans everyone's). */
  const ledger = { seq: 0, archivedBefore: 0, byPlayer: new Map<string, { seq: number; id: string; at: number }[]>() };
  /** Receipts moved out by `archive()`: only their ids stay, so they can never be credited twice. */
  const archivedIds = new Set<string>();
  const known = (id: string) => receipts.get(id) ?? (archivedIds.has(id) ? { status: 'final' as ReceiptStatus } : undefined);
  const beneficiary = (r: Receipt) => (accounts.has(r.player) ? r.player : (keyOwner.get(r.player) ?? r.player));

  /** The client address of each request being handled (for limits a route keeps itself). */
  const reqIp = new WeakMap<Request, string>();
  const guestTtl = Math.max(1, o.guests?.ttlDays ?? 7) * 86_400_000;

  return {
    o, now, hmac, throttle, accounts, keyOwner, reputation, presence, peerInfo, inbox, contacts, attacked, waiters, wakeSome, viaEdge, outbox, edgeRuns, saves,
    characters, seats, receipts, loot, offline, offlineLen, boards, boardTop, friends, invites, INVITE_TTL, tickets, parties, partyOf, partyInvites,
    guilds, guildOf, hubSeed, hubPublic, roomBook, boxes, mailSeq, shared, flags, status, staffLog, undoMs, holdMs, economy, view, isBanned, listed,
    flag, rep, trusted, opinions, justice, publications, claims, edges, edgeKeys, eligibleKey, ledger, archivedIds, known, beneficiary, reqIp,
    guestTtl,
  };
}
