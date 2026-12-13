// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Rooms as the game sees them: create one, enter by code or link (or wait for a place), quick play,
 * list the public ones. Inside, the seat is renewed every 20 s and the room's changes arrive with it;
 * the owner kicks, locks, hands it over and edits its settings.
 */
import { HubError, type HubClient, type Revocation, type RoomEntry, type RoomJoin, type RoomMember, type RoomSummary, type RoomView, type RoomVisibility, type Seat } from '@mesh2play/hub';

/** What a room is made with. `type` is one of the hub's room types. */
export interface RoomOptions {
  type: string;
  visibility?: RoomVisibility;
  max?: number;
  spectators?: number;
  settings?: Readonly<Record<string, unknown>>;
  /** Accounts that may enter whatever the visibility. */
  invite?: readonly string[];
}

/** A room this player is in. */
export interface Room {
  readonly id: string;
  /** Six characters to type or say. */
  readonly code: string;
  readonly type: string;
  readonly visibility: RoomVisibility;
  /** The owner's key, or '' while the owner is not in the room (a kept room). */
  readonly owner: string;
  readonly ownerAccount: string;
  /** Players' keys, oldest first. */
  readonly players: readonly string[];
  readonly spectators: readonly string[];
  /** Everyone in it, with account, role and whether it is away (reconnecting). */
  readonly members: readonly RoomMember[];
  readonly settings: Readonly<Record<string, unknown>>;
  readonly locked: boolean;
  readonly max: number;
  /** This player's seat, signed by the hub. */
  readonly seat: Seat;
  /** An invite link: the page's address with `?join=<token>` (the token alone outside a browser). Expires, can have uses. */
  link(options?: { uses?: number; expiresIn?: number }): Promise<string>;
  /** Owner: takes a player out (its seat is voided for everyone); `ban` keeps it out. */
  kick(player: string, options?: { ban?: boolean }): Promise<void>;
  lock(locked?: boolean): Promise<void>;
  /** Owner: hands the room to another player in it. */
  transfer(player: string): Promise<void>;
  /** Owner: replaces the settings (mode, map, language…). */
  update(settings: Readonly<Record<string, unknown>>): Promise<void>;
  /** Owner: lets these accounts in whatever the visibility. */
  invite(accounts: readonly string[]): Promise<void>;
  /** Leaves: the place is free at once, and the others drop this player. */
  leave(): Promise<void>;
  /** The room changed (someone came, left, was kicked; new owner or settings). */
  on(event: 'change', fn: (room: Room) => void): () => void;
}

/** A full room's waiting list: `ready` resolves when a place frees and this player gets it. */
export interface Waiting {
  readonly room: string;
  readonly position: number;
  readonly ready: Promise<Room>;
  cancel(): void;
  on(event: 'change', fn: (position: number) => void): () => void;
}

export interface Rooms {
  create(options: RoomOptions): Promise<Room>;
  /** A code, an invite link (or its token); when the room is full, a place on its waiting list. */
  join(codeOrLink: string, as?: 'player' | 'spectator'): Promise<Room | Waiting>;
  /** The fullest public room of the type (and `mode` setting) with a place, or a new one. */
  quick(options: { type: string; mode?: string }): Promise<Room>;
  /** Public rooms with someone in them, fullest first. */
  list(options: { type: string; filter?: Readonly<Record<string, string | number | boolean>> }): Promise<readonly RoomSummary[]>;
}

/** What a room needs from the world. */
export interface RoomHost {
  readonly hub: HubClient;
  readonly me: string;
  /** Enters the room on the mesh (links, seats, match). */
  entered(room: RoomImpl): Promise<void>;
  /** Left on purpose, kicked, closed by staff, or the seat lapsed and the place was taken meanwhile. */
  left(room: RoomImpl, why: LeaveReason): void;
  /** The room as the hub saw it at `asked` (the hub's time the request went out): who is in it. */
  changed(room: RoomImpl, asked: number): void;
  /** The hub's time, ms. */
  now(): number;
  /** A kick to pass on to the other players. */
  revoked(r: Revocation): void;
  /** The seat was renewed. */
  renewed(): void;
}

/** Why this player is no longer in a room. */
export type LeaveReason = 'left' | 'kicked' | 'closed' | 'lapsed';

const RENEW_MS = 20_000;
const WAIT_POLL_MS = 3000;

/** Reads a code, an invite link or a link's token. */
export function parseRoomRef(ref: string): { code: string } | { link: string } {
  let s = ref.trim();
  const fromUrl = /[?&#]join=([0-9a-f]{24})\b/.exec(s);
  if (fromUrl) s = fromUrl[1]!;
  if (/^[0-9a-f]{24}$/.test(s)) return { link: s };
  if (/^[A-Za-z0-9]{6}$/.test(s)) return { code: s.toUpperCase() };
  throw new Error(`Mesh2Play: '${ref}' is neither a room code nor an invite link`);
}

/** The page's address with `join=<token>`, keeping its other parameters (or the token alone outside a browser). */
function linkFor(token: string): string {
  const loc = (globalThis as { location?: { href: string } }).location;
  if (!loc?.href) return token;
  const url = new URL(loc.href);
  url.hash = '';
  url.searchParams.set('join', token);
  return url.href;
}

export class RoomImpl implements Room {
  private view: RoomView;
  seat: Seat;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly fns = new Set<(room: Room) => void>();
  private gone = false;

  constructor(private readonly host: RoomHost, entry: RoomEntry) {
    this.view = entry.room;
    this.seat = entry.seat;
  }

  get id() { return this.view.id; }
  get code() { return this.view.code; }
  get type() { return this.view.type; }
  get visibility() { return this.view.visibility; }
  get ownerAccount() { return this.view.owner; }
  get owner() { return this.view.members.find((m) => m.account === this.view.owner)?.player ?? ''; }
  get players() { return this.view.members.filter((m) => m.as === 'player').map((m) => m.player); }
  get spectators() { return this.view.members.filter((m) => m.as === 'spectator').map((m) => m.player); }
  get members() { return this.view.members; }
  get settings() { return this.view.settings; }
  get locked() { return this.view.locked; }
  get max() { return this.view.max; }
  /** The hub's view of the room, as last received. */
  get raw(): RoomView { return this.view; }

  /** Starts renewing the seat. */
  start(): void {
    this.timer ??= setInterval(() => void this.renew(), RENEW_MS);
    (this.timer as { unref?: () => void }).unref?.();
  }

  async renew(): Promise<void> {
    if (this.gone) return;
    try {
      const asked = this.host.now();
      this.apply(await this.host.hub.renewSeat(this.id, this.host.me), asked);
      this.host.renewed();
    } catch (e) {
      if (!(e instanceof HubError) || e.status !== 404 || this.gone) return; // the hub is away: try again later
      if (this.view.revoked.some((r) => r.player === this.host.me)) return this.end('kicked');
      // The seat lapsed (the signal was gone longer than the room keeps a seat): back in if the room
      // is still there and has a place, as anyone with the code would get in.
      try {
        const asked = this.host.now();
        const again = await this.host.hub.joinRoom(this.host.me, { code: this.code });
        if (this.gone) return;
        if ('seat' in again) {
          this.apply(again, asked);
          this.host.renewed();
          return;
        }
        await this.host.hub.leaveRoom(this.id).catch(() => {}); // not into its queue
        this.end('lapsed');
      } catch (e2) {
        if (e2 instanceof HubError && e2.status === 404) this.end('closed');
        else if (e2 instanceof HubError && e2.status < 500 && e2.status !== 0 && e2.status !== 429) this.end('lapsed');
      }
    }
  }

  /** A fresh view of the room from the hub, asked for at `asked` (the hub's time). */
  apply(entry: { room: RoomView; seat?: Seat }, asked?: number): void {
    const before = this.view.rev;
    this.view = entry.room;
    if (entry.seat) this.seat = entry.seat;
    for (const r of entry.room.revoked) this.host.revoked(r);
    if (asked !== undefined) this.host.changed(this, asked);
    if (entry.room.rev !== before) for (const fn of [...this.fns]) fn(this);
  }

  async link(o: { uses?: number; expiresIn?: number } = {}): Promise<string> {
    return linkFor((await this.host.hub.roomLink(this.id, o)).link);
  }

  async kick(player: string, o: { ban?: boolean } = {}): Promise<void> {
    const { revoked } = await this.host.hub.kickFromRoom(this.id, player, o.ban ?? false);
    this.host.revoked(revoked);
    await this.refresh();
  }

  async lock(locked = true): Promise<void> {
    const asked = this.host.now();
    this.apply(await this.host.hub.lockRoom(this.id, locked), asked);
  }

  async transfer(player: string): Promise<void> {
    const asked = this.host.now();
    this.apply(await this.host.hub.transferRoom(this.id, player), asked);
  }

  async update(settings: Readonly<Record<string, unknown>>): Promise<void> {
    const asked = this.host.now();
    this.apply(await this.host.hub.updateRoom(this.id, { ...settings }), asked);
  }

  async invite(accounts: readonly string[]): Promise<void> {
    const asked = this.host.now();
    this.apply(await this.host.hub.inviteToRoom(this.id, [...accounts]), asked);
  }

  async leave(): Promise<void> {
    if (this.gone) return;
    this.end('left');
    await this.host.hub.leaveRoom(this.id).catch(() => {});
  }

  on(_event: 'change', fn: (room: Room) => void): () => void {
    this.fns.add(fn);
    return () => this.fns.delete(fn);
  }

  /** A kick signed by the hub reached this player: out of the room at once. */
  kickedOut(): void {
    this.end('kicked');
  }

  /** Stops renewing (the world left the room some other way). */
  stop(): void {
    this.gone = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async refresh(): Promise<void> {
    const asked = this.host.now();
    this.apply(await this.host.hub.room(this.id), asked);
  }

  private end(why: LeaveReason): void {
    if (this.gone) return;
    this.stop();
    this.host.left(this, why);
  }
}

/** The rooms of a world: entering one leaves the one before. */
export class RoomsImpl implements Rooms {
  constructor(private readonly host: RoomHost) {}

  async create(o: RoomOptions): Promise<Room> {
    const entry = await this.host.hub.createRoom(this.host.me, { ...o, settings: o.settings && { ...o.settings }, invite: o.invite && [...o.invite] });
    return this.enter(entry);
  }

  async join(ref: string, as: 'player' | 'spectator' = 'player'): Promise<Room | Waiting> {
    const by = parseRoomRef(ref);
    const first = await this.host.hub.joinRoom(this.host.me, by, as);
    if ('seat' in first) return this.enter(first);
    return this.wait(first, () => this.host.hub.joinRoom(this.host.me, by, as));
  }

  async quick(o: { type: string; mode?: string }): Promise<Room> {
    // Someone may take the last place between the hub's choice and the seat (on a busy PHP hub):
    // ask again, and after a few tries wait for a place.
    for (let tries = 1; ; tries++) {
      const r = await this.host.hub.quickPlay(this.host.me, o.type, o.mode);
      if ('seat' in r) return this.enter(r);
      if (tries >= 3) return this.wait(r, () => this.host.hub.quickPlay(this.host.me, o.type, o.mode)).ready;
      await this.host.hub.leaveRoom(r.waiting.room).catch(() => {});
    }
  }

  async list(o: { type: string; filter?: Readonly<Record<string, string | number | boolean>> }): Promise<readonly RoomSummary[]> {
    return (await this.host.hub.rooms(o.type, o.filter ?? {})).rooms;
  }

  private async enter(entry: RoomEntry): Promise<Room> {
    const room = new RoomImpl(this.host, entry);
    await this.host.entered(room);
    room.start();
    return room;
  }

  private wait(first: Extract<RoomJoin, { waiting: unknown }>, ask: () => Promise<RoomJoin>): Waiting {
    let position = first.waiting.position;
    let stopped = false;
    const fns = new Set<(p: number) => void>();
    const room = first.waiting.room;
    const ready = new Promise<Room>((resolve, reject) => {
      const poll = async () => {
        if (stopped) return reject(new Error('Mesh2Play: stopped waiting'));
        try {
          const r = await ask();
          if (stopped) return reject(new Error('Mesh2Play: stopped waiting'));
          if ('seat' in r) return resolve(await this.enter(r));
          if (r.waiting.position !== position) {
            position = r.waiting.position;
            for (const fn of [...fns]) fn(position);
          }
        } catch (e) {
          if (e instanceof HubError && e.status < 500 && e.status !== 0 && e.status !== 429) return reject(e);
        }
        setTimeout(() => void poll(), WAIT_POLL_MS);
      };
      setTimeout(() => void poll(), WAIT_POLL_MS);
    });
    ready.catch(() => {}); // a waiting list given up is not an error nobody handles
    return {
      room,
      get position() {
        return position;
      },
      ready,
      cancel: () => {
        stopped = true;
        void this.host.hub.leaveRoom(room).catch(() => {});
      },
      on: (_e, fn) => (fns.add(fn), () => fns.delete(fn)),
    };
  }
}
