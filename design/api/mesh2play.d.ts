// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Design contract for 0.5: `mesh2play`, the one entry point. A game declares its rules and what
 * each thing is; `joinWorld` does the rest. The pieces underneath (`@mesh2play/weave`,
 * `@mesh2play/verified`, `@mesh2play/proof`, the hub) stay usable on their own.
 */
import type { NetReport, PlayerId } from '@mesh2play/weave';
import type { AnyKind, MatchOptions, ThingId } from '@mesh2play/verified';
import type { ActionId, ActionState } from '@mesh2play/proof';
import type { RoomSummary, Visibility } from '@mesh2play/hub';

export { own, shared, turns, doc, presence, secret } from '@mesh2play/verified';
export type { Importance, Position, StepContext } from '@mesh2play/verified';
export type { PlayerId, NetReport } from '@mesh2play/weave';

export interface JoinOptions {
  /** The anchor hub. Without one (no-hub mode), `invite` is required and nothing is kept. */
  hub?: string;
  invite?: string;
  /** The rules version: code and remote configuration; audits replay with it. */
  game: { id: string; version: string };
  /** What each thing is, by name. */
  things: Readonly<Record<string, AnyKind>>;
  match?: MatchOptions;
  /** Play as a guest (nothing earned is kept) or with the signed-in account. */
  identity?: 'account' | 'guest';
  /** Replays every action locally and warns when the game is not deterministic. */
  dev?: boolean;
}

/** One thing as this screen draws it. */
export interface ThingView<S> {
  readonly id: ThingId;
  readonly kind: string;
  /** Its owner, or its committee's speaker. */
  readonly owner?: PlayerId;
  readonly state: S;
  /** Moved by an Echo because its player dropped. */
  readonly echo: boolean;
}

/** An action with consequences: seen at once, kept once confirmed. */
export interface ActionRef {
  readonly id: ActionId;
  readonly name: string;
  readonly by: PlayerId;
  readonly state: ActionState;
  /** Resolves when the action is confirmed, ruled a conflict or undone. */
  readonly settled: Promise<ActionState>;
}

export interface TurnsHandle<S, M> {
  readonly state: S;
  play(move: M): ActionRef;
  on(event: 'change', fn: (state: S) => void): () => void;
}

export interface DocHandle {
  /** The plugged CRDT, or the built-in text, list, map, counter or set. */
  readonly value: unknown;
  readonly role: 'owner' | 'editor' | 'reader';
  share(player: PlayerId, role: 'editor' | 'reader'): Promise<void>;
}

export interface PresenceHandle<T> {
  set(value: T): void;
  readonly others: ReadonlyMap<PlayerId, T>;
}

export interface SecretHandle<T> {
  /** Publishes only a commitment; nobody can read it or change it afterwards. */
  commit(value: T): Promise<void>;
  reveal(): Promise<void>;
  readonly revealed: ReadonlyMap<PlayerId, T>;
}

export interface RoomOptions {
  type: string;
  visibility?: Visibility;
  max?: number;
  spectators?: number;
  settings?: Readonly<Record<string, unknown>>;
  invite?: readonly PlayerId[];
}

export interface Room {
  readonly id: string;
  readonly code: string;
  readonly type: string;
  readonly owner: PlayerId;
  readonly players: readonly PlayerId[];
  readonly spectators: readonly PlayerId[];
  readonly settings: Readonly<Record<string, unknown>>;
  /** An invite link: signed, with an expiry and a number of uses. */
  link(options?: { uses?: number; expiresIn?: number }): string;
  kick(player: PlayerId, options?: { ban?: boolean }): Promise<void>;
  lock(locked?: boolean): Promise<void>;
  transfer(player: PlayerId): Promise<void>;
  update(settings: Readonly<Record<string, unknown>>): Promise<void>;
  leave(): Promise<void>;
  on(event: 'change', fn: (room: Room) => void): () => void;
}

/** A full room's waiting list. */
export interface Waiting {
  readonly position: number;
  readonly ready: Promise<Room>;
  cancel(): void;
}

export interface Rooms {
  create(options: RoomOptions): Promise<Room>;
  /** A code or a link; when it is full, a place on the waiting list. */
  join(codeOrLink: string, as?: 'player' | 'spectator'): Promise<Room | Waiting>;
  quick(options: { type: string; mode?: string }): Promise<Room>;
  list(options: { type: string; filter?: Readonly<Record<string, unknown>> }): Promise<readonly RoomSummary[]>;
}

export interface NewsItem {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly importance: 'banner' | 'full';
  readonly from: number;
  readonly until?: number;
}

export interface LiveEvent {
  readonly id: string;
  readonly name: string;
  readonly from: number;
  readonly until: number;
  readonly config: Readonly<Record<string, unknown>>;
}

export interface Mail {
  readonly id: string;
  readonly subject: string;
  readonly body: string;
  readonly grant?: Readonly<Record<string, number>>;
  readonly claimed: boolean;
}

export interface World {
  readonly me: PlayerId;
  readonly tick: number;
  /** Input for my own thing of that kind: applied at once, nobody waits. */
  move(input: unknown, kind?: string): void;
  /** An action with consequences: provisional until confirmed. */
  act(name: string, data: unknown): ActionRef;
  /** The things this screen has in its interest, to draw. */
  view<S>(kind: string): ReadonlyMap<ThingId, ThingView<S>>;
  turns<S, M>(kind: string): TurnsHandle<S, M>;
  doc(kind: string, id: string): Promise<DocHandle>;
  presence<T>(kind: string): PresenceHandle<T>;
  secret<T>(kind: string): SecretHandle<T>;
  readonly rooms: Rooms;
  readonly news: { readonly items: readonly NewsItem[]; on(event: 'change', fn: () => void): () => void };
  readonly events: { active(): readonly LiveEvent[] };
  readonly config: { readonly version: string; get<T>(key: string, fallback: T): T };
  readonly inbox: { list(): Promise<readonly Mail[]>; claim(id: string): Promise<void> };
  /** The `?net` readout: every link's route and round trip, the budget, the neighbours. */
  net(): NetReport;
  on(event: 'action', fn: (action: ActionRef) => void): () => void;
  /** Leaves on purpose: the others drop this player at once. */
  leave(): Promise<void>;
}

export declare function joinWorld(options: JoinOptions): Promise<World>;
