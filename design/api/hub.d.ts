// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Design contract for 0.5: what the anchor hub adds (Node and PHP alike; PHP keys in
 * snake_case). Everything it does today stays: accounts, sessions, economy, store, saves,
 * staff roles, moderation, maintenance, webhooks, edge hubs.
 */
import type { PlayerId } from '@mesh2play/weave';
import type { Verdict } from '@mesh2play/proof';

export type Visibility = 'public' | 'private' | 'friends' | 'guild' | 'invite';

/** A room type set by the game owner; room creators choose within it. */
export interface RoomType {
  max: number;
  spectators?: number;
  visibility: readonly Visibility[];
  /** Guests without an account may enter. */
  guests?: boolean;
  /** Seconds a seat is kept for a player who dropped (default 60). */
  holdSeconds?: number;
  /** Seats kept for groups of friends and staff. */
  reserved?: number;
  /** Kept on the hub when empty (a guild hall, a player's world). */
  persistent?: boolean;
}

/** A seat in a room, signed by the hub (Ed25519, `GET /v1/key`); peers only accept players who bring a valid one. */
export interface Seat {
  readonly t: 'seat';
  readonly room: string;
  readonly account: string;
  readonly player: PlayerId;
  readonly as: 'player' | 'spectator';
  readonly at: number;
  readonly until: number;
  readonly sig: string;
}

/** A kick: seats of `player` issued before `before` are void. Signed by the hub; peers pass it on. */
export interface Revocation {
  readonly t: 'revoke';
  readonly room: string;
  readonly player: PlayerId;
  readonly before: number;
  readonly sig: string;
}

export interface RoomSummary {
  readonly id: string;
  readonly code: string;
  readonly type: string;
  readonly players: number;
  readonly spectators: number;
  readonly max: number;
  readonly settings: Readonly<Record<string, unknown>>;
}

export type PublicationType = 'news' | 'event' | 'config' | 'notice';

/** A text, or one for each language. */
export type Texts = string | Readonly<Record<string, string>>;

/** Who sees a publication: every condition given holds. `percent` buckets by a hash of account and publication; `tags` are what only the game knows of its player (its country, its level). */
export interface Audience {
  languages?: readonly string[];
  devices?: readonly ('phone' | 'tablet' | 'computer')[];
  versions?: readonly string[];
  roles?: readonly string[];
  worlds?: readonly string[];
  tags?: readonly string[];
  percent?: number;
}

/** Versioned and scheduled. An event or a setting starts, changes and ends a minute after it is said at the earliest: every screen at the same tick. */
export interface Publication {
  readonly id: string;
  readonly version: number;
  readonly type: PublicationType;
  readonly from: number;
  readonly until?: number;
  readonly audience?: Audience;
  readonly title?: Texts;
  readonly body?: Texts;
  readonly content?: Readonly<Record<string, unknown>>;
  /** Given by the hub once to each account that claims it. */
  readonly gift?: Grant;
}

/** Currencies, items and entitlements. */
export interface Grant {
  add?: Readonly<Record<string, number>>;
  items?: readonly { kind: string; attrs?: Readonly<Record<string, unknown>> }[];
  entitle?: Readonly<Record<string, number>>;
}

/** Everything published now, or starting within the hour: one document signed by the hub, passed from player to player. */
export interface Publications {
  readonly at: number;
  readonly next?: number;
  readonly list: readonly Publication[];
  readonly sig: string;
}

/** A hub's signed summary each minute; the federated panel adds them up. */
export interface HubSummary {
  readonly hub: string;
  readonly at: number;
  readonly players: number;
  readonly rooms: number;
  readonly matches: number;
  /** HyperLogLog of unique players, Count-Min of reports, latency histogram. */
  readonly uniques: Uint8Array;
  readonly reports: Uint8Array;
  readonly latency: Uint8Array;
  readonly sig: string;
}

export interface PlayerReport {
  readonly from: PlayerId;
  readonly about: PlayerId;
  readonly reason: string;
  /** The signed piece of the match it is about. */
  readonly evidence: Uint8Array;
  readonly at: number;
}

/** Options the hub adds in 0.5. */
export interface HubOptionsAdded {
  roomTypes?: Readonly<Record<string, RoomType>>;
  /** Hub network (0.6): every hub of the game; data goes to one of them by rendezvous hashing. */
  network?: { self: string; hubs: readonly string[] };
}

/** Staff calls the hub adds (with the staff member's own session, as today). */
export interface AdminAdded {
  publish(p: Omit<Publication, 'version' | 'from'> & { from?: number }): Promise<Publication>;
  withdraw(id: string): Promise<void>;
  verdicts(filter?: { outcome?: 'cheat' | 'conflict' }): Promise<readonly Verdict[]>;
  reports(): Promise<readonly PlayerReport[]>;
  appeal(action: string, decision: 'uphold' | 'overturn'): Promise<void>;
  rooms(filter?: { type?: string }): Promise<readonly RoomSummary[]>;
  closeRoom(id: string): Promise<void>;
  /** Spreads to the whole mesh through the signed ban list. */
  ban(target: { account?: string; key?: string; device?: string }, until?: number): Promise<void>;
  /** The federated panel: every hub's latest summary. */
  network(): Promise<readonly HubSummary[]>;
}
