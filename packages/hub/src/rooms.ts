// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Rooms with seats signed by the hub. A room is a named group with a type set by the game owner
 * (`HubOptions.roomTypes`), a visibility, an owner and settings. The hub hands out seats one at a
 * time and signs each with its Ed25519 key, so the players in a room accept only whoever brings a
 * valid seat, even when a neighbour introduces them. The PHP hub (`Rooms.php`) has the same rules,
 * checked by the conformance suite.
 */
import { canonicalJson, toHex } from '@mesh2play/core';
import { sha256 } from '@mesh2play/proof';
import type { AdminRoomView, HubErrorCode, Revocation, RoomEntry, RoomJoin, RoomLink, RoomSummary, RoomType, RoomView, RoomVisibility } from './types';

/** Limits shared with the PHP hub. */
export const ROOM_RULES = {
  type: /^[a-z][a-z0-9_-]{0,31}$/,
  account: /^[\w-]{1,36}$/,
  maxPlayers: 10_000,
  maxSettingsBytes: 4096,
  /** Codes: six characters without 0/O or 1/I. */
  codeAlphabet: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
  codeLength: 6,
  /** A seat is valid 10 minutes; players renew it every 20 s (`POST /v1/rooms/:id/seat`). */
  seatMs: 600_000,
  /** A member that has not renewed for 30 s shows as away. */
  awayMs: 30_000,
  /** A place on the waiting list lapses 20 s after its last poll. */
  waitMs: 20_000,
  linkDefaultSeconds: 86_400,
  linkMaxSeconds: 30 * 86_400,
  linkMaxUses: 1000,
  /** Links a room may have at once. */
  maxLinks: 100,
  /** An expired link is kept a day, so it answers `expired`. */
  linkKeepMs: 86_400_000,
  maxInvited: 1000,
  keepRevoked: 50,
  /** Rooms an account may be in at once, and persistent rooms it may own. */
  maxRoomsPerAccount: 10,
  maxPersistentPerOwner: 10,
  maxList: 50,
  maxAdminList: 200,
};

/** Without `roomTypes`, one type named `default`: 8 players, every visibility, guests welcome. */
export const DEFAULT_ROOM_TYPES: Readonly<Record<string, RoomType>> = {
  default: { max: 8, visibility: ['public', 'private', 'friends', 'guild', 'invite'] },
};

const VISIBILITIES: readonly RoomVisibility[] = ['public', 'private', 'friends', 'guild', 'invite'];

type Fail = (status: number, code: HubErrorCode) => never;
type As = 'player' | 'spectator';
type FullType = Required<RoomType>;

/** Checks the room types of a hub's options; a mistake fails when the hub starts, not in a match. */
function roomTypes(types: Readonly<Record<string, RoomType>> | undefined): Record<string, FullType> {
  const out: Record<string, FullType> = {};
  const bad = (name: string, why: string): never => {
    throw new Error(`Invalid roomTypes.${name}: ${why}`);
  };
  const int = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
  for (const [name, t] of Object.entries(types ?? DEFAULT_ROOM_TYPES)) {
    if (!ROOM_RULES.type.test(name)) bad(name, 'name must match /^[a-z][a-z0-9_-]{0,31}$/');
    if (!int(t.max, 1, ROOM_RULES.maxPlayers)) bad(name, 'max must be 1 to 10000');
    const vis = t.visibility;
    if (!Array.isArray(vis) || !vis.length || vis.some((v) => !VISIBILITIES.includes(v)) || new Set(vis).size !== vis.length) bad(name, 'visibility must list public, private, friends, guild or invite');
    const full: FullType = { max: t.max, spectators: t.spectators ?? 0, visibility: [...vis], guests: t.guests ?? true, holdSeconds: t.holdSeconds ?? 60, reserved: t.reserved ?? 0, persistent: t.persistent ?? false };
    if (!int(full.spectators, 0, ROOM_RULES.maxPlayers)) bad(name, 'spectators must be 0 to 10000');
    if (!int(full.holdSeconds, 5, 3600)) bad(name, 'holdSeconds must be 5 to 3600');
    if (!int(full.reserved, 0, full.max - 1)) bad(name, 'reserved must be 0 to max - 1');
    if (typeof full.guests !== 'boolean' || typeof full.persistent !== 'boolean') bad(name, 'guests and persistent are true or false');
    out[name] = full;
  }
  return out;
}

/** The players that a game's mesh and its open world hold, unless the hub's `roomLimits` say another number. */
export const WORLD_PLAYERS = 1000;

/** The places of the biggest room there can be, spectators too. */
export const mostSeats = (types: Readonly<Record<string, RoomType>> | undefined): number =>
  Math.max(...Object.values(roomTypes(types)).map((t) => t.max + t.spectators));

/** Who asks: the account, whether it is a guest, and whether it is staff with the `rooms` permission. */
export interface RoomCaller {
  id: string;
  guest: boolean;
  staff: boolean;
}

interface Member {
  account: string;
  player: string;
  /** The tab it plays from (`HubClient.tab`): an account is in a room once, where it entered last. */
  tab?: string;
  as: As;
  since: number;
  /** The room's `rev` when it came in: who came first when two came in the same millisecond. */
  pos: number;
  seen: number;
}

/** Whether a member asks from the tab that it plays from (an older client says none). */
const sameTab = (m: { tab?: string } | undefined, b: { tab?: string }): boolean => m?.tab === undefined || b.tab === undefined || m.tab === b.tab;

interface Waiter {
  account: string;
  player: string;
  at: number;
  seen: number;
}

interface Room {
  id: string;
  code: string;
  type: string;
  visibility: RoomVisibility;
  owner: string;
  /** The owner's guild when the room was made (guild rooms). */
  guild: string | null;
  max: number;
  spectators: number;
  reserved: number;
  holdMs: number;
  locked: boolean;
  persistent: boolean;
  settings: Record<string, unknown>;
  created: number;
  rev: number;
  members: Map<string, Member>;
  waiting: Waiter[];
  banned: Set<string>;
  invited: Set<string>;
  revoked: Omit<Revocation, 't' | 'room'>[];
}

interface Link {
  room: string;
  uses: number | null;
  until: number;
}

export interface RoomBookOptions {
  types: Readonly<Record<string, RoomType>> | undefined;
  now: () => number;
  fail: Fail;
  /** Ed25519 signature of the canonical JSON of a value, with the hub's key. */
  sign: (value: unknown) => Promise<string>;
  areFriends: (a: string, b: string) => boolean;
  guildOf: (account: string) => string | undefined;
}

/** Room settings: a JSON object of at most 4 KiB. */
function checkSettings(v: unknown, fail: Fail): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail(400, 'bad_request');
  if (new TextEncoder().encode(canonicalJson(v)).length > ROOM_RULES.maxSettingsBytes) fail(413, 'too_large');
  return v as Record<string, unknown>;
}

/** How a settings value is compared with a filter: as JavaScript's `String()` writes it. */
const asText = (v: unknown): string | null => (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? String(v) : null);

const byAge = (x: Member, y: Member) => x.since - y.since || x.pos - y.pos;

/** The rooms of one hub, in memory (the Node hub saves them in its snapshots). */
export class RoomBook {
  private readonly rooms = new Map<string, Room>();
  private readonly codes = new Map<string, string>();
  private readonly links = new Map<string, Link>();
  readonly types: Record<string, FullType>;

  constructor(private readonly o: RoomBookOptions) {
    this.types = roomTypes(o.types);
  }

  // ---------- reading ----------

  /** A member's view of its room. */
  get(who: RoomCaller, id: string): { room: RoomView } {
    const r = this.live(id) ?? this.o.fail(404, 'not_found');
    if (!r.members.has(who.id) && !who.staff) this.o.fail(403, 'forbidden');
    return { room: this.view(r) };
  }

  /** Public rooms of a type with someone in them, not locked, fullest first. */
  list(type: string, filter: Readonly<Record<string, string>>): { rooms: RoomSummary[] } {
    if (!Object.hasOwn(this.types, type)) this.o.fail(400, 'bad_request');
    const out: Room[] = [];
    for (const id of [...this.rooms.keys()]) {
      const r = this.live(id);
      if (!r || r.type !== type || r.visibility !== 'public' || r.locked || !this.count(r, 'player')) continue;
      if (Object.entries(filter).every(([k, v]) => Object.hasOwn(r.settings, k) && asText(r.settings[k]) === v)) out.push(r);
    }
    return { rooms: this.order(out).slice(0, ROOM_RULES.maxList).map((r) => this.summary(r)) };
  }

  /** Every room, for staff. */
  adminList(type?: string): { rooms: AdminRoomView[] } {
    const out: Room[] = [];
    for (const id of [...this.rooms.keys()]) {
      const r = this.live(id);
      if (r && (type === undefined || r.type === type)) out.push(r);
    }
    out.sort((x, y) => x.created - y.created || (x.id < y.id ? -1 : 1));
    return {
      rooms: out.slice(0, ROOM_RULES.maxAdminList).map((r) => ({
        ...this.summary(r), visibility: r.visibility, owner: r.owner, locked: r.locked, persistent: r.persistent, created: r.created, waiting: r.waiting.length,
      })),
    };
  }

  // ---------- entering ----------

  /** `match`: the room of a match (`matched`), with this id: whatever visibilities its type has, and gone with its players. */
  async create(
    who: RoomCaller,
    b: { type: string; visibility?: RoomVisibility; max?: number; spectators?: number; settings?: Record<string, unknown>; invite?: readonly string[]; peer: string; tab?: string; match?: string },
  ): Promise<RoomEntry> {
    const { fail } = this.o;
    const t = Object.hasOwn(this.types, b.type) ? this.types[b.type]! : fail(400, 'bad_request');
    const visibility = b.visibility ?? t.visibility[0]!;
    if (!b.match && !t.visibility.includes(visibility)) fail(400, 'bad_request');
    if (who.guest && !t.guests) fail(403, 'guest');
    const max = b.max ?? t.max, spectators = b.spectators ?? t.spectators;
    if (max > t.max || spectators > t.spectators) fail(400, 'bad_request');
    const settings = checkSettings(b.settings ?? {}, fail);
    const guild = visibility === 'guild' ? (this.o.guildOf(who.id) ?? fail(403, 'forbidden')) : null;
    if (this.roomsOf(who.id) >= ROOM_RULES.maxRoomsPerAccount) fail(409, 'limit_reached');
    const persistent = t.persistent && !b.match;
    if (persistent && [...this.rooms.values()].filter((r) => r.persistent && r.owner === who.id).length >= ROOM_RULES.maxPersistentPerOwner) fail(409, 'limit_reached');
    const now = this.o.now();
    const r: Room = {
      id: b.match ?? this.freshId(), code: this.freshCode(), type: b.type, visibility, owner: who.id, guild, max, spectators,
      reserved: Math.min(t.reserved, max - 1), holdMs: t.holdSeconds * 1000, locked: false, persistent, settings, created: now, rev: 1,
      members: new Map([[who.id, { account: who.id, player: b.peer, tab: b.tab, as: 'player', since: now, pos: 1, seen: now }]]),
      waiting: [], banned: new Set(), invited: new Set((b.invite ?? []).filter((a) => a !== who.id)), revoked: [],
    };
    if (r.invited.size > ROOM_RULES.maxInvited) fail(409, 'limit_reached');
    this.rooms.set(r.id, r);
    this.codes.set(r.code, r.id);
    return this.entry(r, who.id);
  }

  /** Enters by code or link; a member asking again keeps its place. When the room is full, a place on its waiting list. */
  async join(who: RoomCaller, b: { code?: string; link?: string; as?: As; peer: string; tab?: string }): Promise<RoomJoin> {
    const { fail } = this.o;
    const now = this.o.now();
    let r: Room | undefined, link: Link | undefined;
    if (b.link !== undefined) {
      link = this.links.get(b.link) ?? fail(404, 'not_found');
      r = this.live(link!.room);
    } else {
      const id = this.codes.get((b.code ?? '').toUpperCase());
      r = id === undefined ? undefined : this.live(id);
    }
    if (!r) return fail(404, 'not_found');
    // A member asking again keeps its place, whatever became of the link: here from now on, if it was
    // on another device or in another tab (that one lets go: `elsewhere`).
    const mine = r.members.get(who.id);
    if (mine) {
      if (mine.player !== b.peer) r.rev++;
      mine.player = b.peer;
      mine.tab = b.tab;
      mine.seen = now;
      return this.entry(r, who.id);
    }
    if (link && link.until < now) fail(410, 'expired');
    if (r.banned.has(who.id)) fail(403, 'room_banned');
    if (who.guest && !this.types[r.type]?.guests) fail(403, 'guest');
    // The owner (of a kept room) and staff always get back in.
    const owner = r.owner === who.id;
    if (r.locked && !owner && !who.staff) fail(403, 'room_locked');
    const invited = r.invited.has(who.id);
    if (!link && !invited && !owner && !who.staff) {
      if (r.visibility === 'friends' && !this.o.areFriends(r.owner, who.id)) fail(403, 'forbidden');
      if (r.visibility === 'guild' && this.o.guildOf(who.id) !== r.guild) fail(403, 'forbidden');
      if (r.visibility === 'invite') fail(403, 'forbidden');
    }
    const waiting = r.waiting.findIndex((w) => w.account === who.id);
    if (waiting < 0) {
      if (link?.uses === 0) fail(409, 'limit_reached');
      if (this.roomsOf(who.id) >= ROOM_RULES.maxRoomsPerAccount) fail(409, 'limit_reached');
    }
    // A link is used once per account: when it brings someone in or onto the waiting list.
    const use = () => {
      if (link && waiting < 0 && link.uses !== null) link.uses--;
    };
    if ((b.as ?? 'player') === 'spectator') {
      if (this.count(r, 'spectator') >= r.spectators) fail(409, 'room_full');
      use();
      return this.admit(r, who.id, b, 'spectator', now);
    }
    const privileged = who.staff || invited || owner;
    const cap = privileged ? r.max : r.max - r.reserved;
    const free = cap - this.count(r, 'player');
    const position = waiting >= 0 ? waiting : r.waiting.length;
    if (free > 0 && (privileged || position < free)) {
      if (waiting >= 0) r.waiting.splice(waiting, 1);
      use();
      return this.admit(r, who.id, b, 'player', now);
    }
    if (waiting >= 0) {
      r.waiting[waiting]!.seen = now;
      r.waiting[waiting]!.player = b.peer;
    } else {
      use();
      r.waiting.push({ account: who.id, player: b.peer, at: now, seen: now });
    }
    return { waiting: { room: r.id, position: position + 1 } };
  }

  /** Quick play: the fullest public room of the type with a place (and the same `mode`), else a new one. */
  async quick(who: RoomCaller, b: { type: string; mode?: string; peer: string; tab?: string }): Promise<RoomJoin> {
    const { fail } = this.o;
    const t = Object.hasOwn(this.types, b.type) ? this.types[b.type]! : fail(400, 'bad_request');
    if (!t.visibility.includes('public')) fail(400, 'bad_request');
    if (who.guest && !t.guests) fail(403, 'guest');
    const fits = (r: Room) => r.type === b.type && r.visibility === 'public' && (b.mode === undefined || asText(r.settings.mode) === b.mode);
    const open: Room[] = [];
    for (const id of [...this.rooms.keys()]) {
      const r = this.live(id);
      if (!r || !fits(r)) continue;
      if (r.members.get(who.id)?.as === 'player') return this.join(who, { code: r.code, peer: b.peer, tab: b.tab });
      if (!r.locked && !r.banned.has(who.id) && !r.waiting.length && this.count(r, 'player') < r.max - r.reserved) open.push(r);
    }
    const best = this.order(open)[0];
    if (best) return this.join(who, { code: best.code, peer: b.peer, tab: b.tab });
    return this.create(who, { type: b.type, visibility: 'public', settings: b.mode === undefined ? {} : { mode: b.mode }, peer: b.peer, tab: b.tab });
  }

  /**
   * The room of a match (`match:…`): made by the first of its players that asks, for them alone. Its
   * id comes from the match and the type, so the others find it; one that asks for another type is
   * alone in its own.
   */
  async matched(who: RoomCaller, b: { match: string; players: readonly string[]; type: string; peer: string; tab?: string }): Promise<RoomJoin> {
    const id = sha256(`${b.match}|${b.type}`).slice(0, 16);
    const r = this.live(id);
    return r ? this.join(who, { code: r.code, peer: b.peer, tab: b.tab }) : this.create(who, { type: b.type, visibility: 'invite', max: b.players.length, invite: b.players, peer: b.peer, tab: b.tab, match: id });
  }

  /** Renews this player's seat (every 20 s): it stays while it renews, and is kept `holdSeconds` after. */
  async seat(who: RoomCaller, id: string, b: { peer: string; tab?: string }): Promise<RoomEntry> {
    const r = this.live(id) ?? this.o.fail(404, 'not_found');
    const m = r.members.get(who.id) ?? this.o.fail(404, 'not_found');
    if (m.player !== b.peer || !sameTab(m, b)) this.o.fail(409, 'elsewhere');
    m.seen = this.o.now();
    return this.entry(r, who.id);
  }

  /** Leaves at once (the place is free for the next one); leaving a room one is not in is fine. */
  leave(who: RoomCaller, id: string, b: { tab?: string } = {}): Record<string, never> {
    const r = this.live(id);
    // (Not the place it has now on another device, or in another tab.)
    if (!r || !sameTab(r.members.get(who.id), b)) return {};
    const i = r.waiting.findIndex((w) => w.account === who.id);
    if (i >= 0) r.waiting.splice(i, 1);
    if (r.members.delete(who.id)) this.changed(r);
    return {};
  }

  // ---------- the room owner ----------

  async kick(who: RoomCaller, id: string, b: { player: string; ban?: boolean }): Promise<{ revoked: Revocation }> {
    const r = this.owned(who, id);
    const m = this.find(r, b.player) ?? this.o.fail(404, 'not_found');
    if (m.account === who.id) this.o.fail(400, 'bad_request');
    const before = this.o.now();
    const revoked: Revocation = { t: 'revoke', room: r.id, player: m.player, before, sig: '' };
    revoked.sig = await this.o.sign({ t: 'revoke', room: r.id, player: m.player, before });
    r.revoked.push({ player: m.player, before, sig: revoked.sig });
    if (r.revoked.length > ROOM_RULES.keepRevoked) r.revoked.splice(0, r.revoked.length - ROOM_RULES.keepRevoked);
    r.members.delete(m.account);
    r.invited.delete(m.account);
    if (b.ban) r.banned.add(m.account);
    this.changed(r);
    return { revoked };
  }

  lock(who: RoomCaller, id: string, locked: boolean): { room: RoomView } {
    const r = this.owned(who, id);
    r.locked = locked;
    r.rev++;
    return { room: this.view(r) };
  }

  transfer(who: RoomCaller, id: string, player: string): { room: RoomView } {
    const r = this.owned(who, id);
    const m = this.find(r, player) ?? this.o.fail(404, 'not_found');
    if (m.as !== 'player') this.o.fail(400, 'bad_request');
    r.owner = m.account;
    r.rev++;
    return { room: this.view(r) };
  }

  settings(who: RoomCaller, id: string, settings: unknown): { room: RoomView } {
    const r = this.owned(who, id);
    r.settings = checkSettings(settings, this.o.fail);
    r.rev++;
    return { room: this.view(r) };
  }

  invite(who: RoomCaller, id: string, accounts: readonly string[]): { room: RoomView } {
    const r = this.owned(who, id);
    const next = new Set(r.invited);
    for (const a of accounts) if (a !== r.owner) next.add(a);
    if (next.size > ROOM_RULES.maxInvited) this.o.fail(409, 'limit_reached');
    r.invited = next;
    r.rev++;
    return { room: this.view(r) };
  }

  /** An invite link: any member for public and private rooms, only the owner for the others. */
  link(who: RoomCaller, id: string, b: { uses?: number; expiresIn?: number }, newId: string): RoomLink {
    const { fail } = this.o;
    const r = this.live(id) ?? fail(404, 'not_found');
    if (!r.members.has(who.id) && !who.staff) fail(403, 'forbidden');
    if (r.visibility !== 'public' && r.visibility !== 'private' && r.owner !== who.id && !who.staff) fail(403, 'forbidden');
    let links = 0;
    for (const l of this.links.values()) if (l.room === r.id && l.until >= this.o.now() && ++links >= ROOM_RULES.maxLinks) fail(409, 'limit_reached');
    const until = this.o.now() + (b.expiresIn ?? ROOM_RULES.linkDefaultSeconds) * 1000;
    const uses = b.uses ?? null;
    this.links.set(newId, { room: r.id, uses, until });
    return { link: newId, until, uses };
  }

  /** Staff: closes a room at once; its members' next renewal answers 404. */
  close(id: string): Record<string, never> {
    const r = this.rooms.get(id) ?? this.o.fail(404, 'not_found');
    this.drop(r!);
    return {};
  }

  /** An account is erased: out of every room, waiting and list, and the kept rooms it owned go to who is in them, or close. */
  erase(account: string): void {
    for (const r of [...this.rooms.values()]) {
      r.waiting = r.waiting.filter((w) => w.account !== account);
      r.invited.delete(account);
      r.banned.delete(account);
      if (r.members.delete(account)) this.changed(r);
      if (!this.rooms.has(r.id) || r.owner !== account) continue;
      const next = [...r.members.values()].filter((m) => m.as === 'player').sort(byAge)[0];
      if (next) r.owner = next.account;
      else this.drop(r);
    }
  }

  /**
   * Lapses seats and waiting places, closes empty rooms, and forgets links a day after they expire
   * (until then they answer `expired` or `limit_reached` rather than `not_found`). Every minute.
   */
  sweep(): void {
    for (const id of [...this.rooms.keys()]) this.live(id);
    const now = this.o.now();
    for (const [k, l] of this.links) if (l.until + ROOM_RULES.linkKeepMs < now || !this.rooms.has(l.room)) this.links.delete(k);
  }

  // ---------- snapshots ----------

  dump(): unknown {
    return { rooms: this.rooms, links: this.links };
  }

  load(s: { rooms?: Map<string, Room>; links?: Map<string, Link> } | undefined): void {
    if (!s) return;
    for (const [k, r] of s.rooms ?? []) {
      this.rooms.set(k, r);
      this.codes.set(r.code, k);
    }
    for (const [k, l] of s.links ?? []) this.links.set(k, l);
  }

  // ---------- inside ----------

  /** The room, after lapsing seats and waiting places; undefined when it is gone or just closed. */
  private live(id: string): Room | undefined {
    const r = this.rooms.get(id);
    if (!r) return undefined;
    const now = this.o.now();
    let lapsed = false;
    for (const [a, m] of r.members) {
      if (now - m.seen > r.holdMs) {
        r.members.delete(a);
        lapsed = true;
      }
    }
    r.waiting = r.waiting.filter((w) => now - w.seen <= ROOM_RULES.waitMs);
    if (lapsed) this.changed(r);
    return this.rooms.get(id);
  }

  /** After someone left: a new owner if the owner went, and a room without players closes. */
  private changed(r: Room): void {
    r.rev++;
    if (r.persistent) return;
    const players = [...r.members.values()].filter((m) => m.as === 'player').sort(byAge);
    if (!players.length) return this.drop(r);
    if (!r.members.has(r.owner) || r.members.get(r.owner)!.as !== 'player') r.owner = players[0]!.account;
  }

  private drop(r: Room): void {
    this.rooms.delete(r.id);
    this.codes.delete(r.code);
    for (const [k, l] of this.links) if (l.room === r.id) this.links.delete(k);
  }

  private owned(who: RoomCaller, id: string): Room {
    const r = this.live(id) ?? this.o.fail(404, 'not_found');
    if (r!.owner !== who.id && !who.staff) this.o.fail(403, 'forbidden');
    return r!;
  }

  /** A member by its player key or its account. */
  private find(r: Room, player: string): Member | undefined {
    return r.members.get(player) ?? [...r.members.values()].find((m) => m.player === player);
  }

  private count(r: Room, as: As): number {
    let n = 0;
    for (const m of r.members.values()) if (m.as === as) n++;
    return n;
  }

  private roomsOf(account: string): number {
    let n = 0;
    for (const id of [...this.rooms.keys()]) if (this.live(id)?.members.has(account)) n++;
    return n;
  }

  private order(rooms: Room[]): Room[] {
    return rooms.sort((x, y) => this.count(y, 'player') - this.count(x, 'player') || x.created - y.created || (x.id < y.id ? -1 : 1));
  }

  private admit(r: Room, account: string, { peer, tab }: { peer: string; tab?: string }, as: As, now: number): Promise<RoomEntry> {
    r.rev++;
    r.members.set(account, { account, player: peer, tab, as, since: now, pos: r.rev, seen: now });
    return this.entry(r, account);
  }

  private async entry(r: Room, account: string): Promise<RoomEntry> {
    const m = r.members.get(account)!;
    const at = this.o.now();
    const body = { t: 'seat' as const, room: r.id, account, player: m.player, as: m.as, at, until: at + ROOM_RULES.seatMs };
    return { room: this.view(r), seat: { ...body, sig: await this.o.sign(body) } };
  }

  private view(r: Room): RoomView {
    const now = this.o.now();
    return {
      id: r.id, code: r.code, type: r.type, visibility: r.visibility, owner: r.owner, max: r.max, spectators: r.spectators, reserved: r.reserved,
      locked: r.locked, persistent: r.persistent, settings: r.settings, rev: r.rev,
      members: [...r.members.values()].sort(byAge).map((m) => ({ account: m.account, player: m.player, as: m.as, since: m.since, away: now - m.seen > ROOM_RULES.awayMs })),
      invited: [...r.invited].sort(),
      waiting: r.waiting.length,
      revoked: r.revoked.map((x) => ({ t: 'revoke', room: r.id, player: x.player, before: x.before, sig: x.sig })),
    };
  }

  private summary(r: Room): RoomSummary {
    return { id: r.id, code: r.code, type: r.type, players: this.count(r, 'player'), spectators: this.count(r, 'spectator'), max: r.max, settings: r.settings };
  }

  private freshId(): string {
    let id: string;
    do id = toHex(crypto.getRandomValues(new Uint8Array(8)));
    while (this.rooms.has(id));
    return id;
  }

  private freshCode(): string {
    const A = ROOM_RULES.codeAlphabet; // (32 characters: five bits of a random byte, all equally likely)
    let code: string;
    do code = [...crypto.getRandomValues(new Uint8Array(ROOM_RULES.codeLength))].map((b) => A[b & 31]).join('');
    while (this.codes.has(code));
    return code;
  }
}
