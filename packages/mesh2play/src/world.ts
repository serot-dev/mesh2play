// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `joinWorld`: one call for an online game. It signs in (or plays as a guest), syncs with the hub's
 * clock and puts the player in the game's world: linked with the game's players from the start,
 * in a room with seats when it enters one, and otherwise in the open world with the players near
 * it. Every player is in charge of what it controls, so nobody waits for anybody.
 */
import { Rng, engineMark, fnv1a, hashState } from '@mesh2play/core';
import { HubClock, HubError, Published, type HubClient, type HubStatusView, type Publications, type Revocation } from '@mesh2play/hub';
import { Areas, DualTopic, TOPIC_TAG, Topic, canCarry, deviceKind, estimate, type SendOptions, type TopicValue } from '@mesh2play/weave';
import { Mesh2Play, webStorage, type LastRoom, type StoreLike } from './session/game';
import { hashValue, receiptId, signReceipt, signValue, verifyValue, verifyValueLater, type Receipt } from '@mesh2play/proof';
import { COMMITTEE_TAG, Committee, VerifiedWorld, committeeSize, type Action, type AnyKind, type CommitteeSpec, type Gift, type Importance, type Fault, type Outcome, type Links, type Mandate, type OwnSpec, type Position, type SharedContext, type StepContext, type ThingView, type Viewer } from '@mesh2play/verified';
import { RoomsImpl, type LeaveReason, type Room, type RoomHost, type RoomImpl, type RoomOptions, type Rooms } from './rooms';
import { LawfulLinks } from './bans';
import { Passed, PUBLISHED } from './passed';
import { WITNESS, Watched, Watches, giftReceipt, thingName } from './witness';
import { SeatedLinks } from './seats';
import { connectWeb, type Connect, type GameLinks, type NatInfo, type Route } from './transport';
import type { TurnsKind, WorldTurns } from './turns';
import { Following, SharedCrowd, type SharedDown } from './shared-crowd';
import { MandateRoots } from './mandates';

/** How to enter a room right away. */
export type RoomChoice =
  | { quick: { type: string; mode?: string } }
  | { join: string; as?: 'player' | 'spectator' }
  | { create: RoomOptions };

export interface JoinOptions {
  /** The anchor hub's address, or a session made with `Mesh2Play.create` (signed in or not). */
  hub: string | Mesh2Play;
  /** What is shared: a game, an experience or an app, by its id, and the version of its rules: only those with the same two meet. */
  app: { id: string; version: string };
  /**
   * One of the hub's worlds (`worlds()`: the server picker): its players have their own mesh and
   * open world (the rooms `m:<world>:<app>` and `w:<world>:<app>`), and count as its players
   * online. Default: one for the whole game.
   */
  world?: string;
  /**
   * What each thing is, by name: `own`, `presence`, `shared`. One declared `shared` here is known
   * to every player of the game, so one far from it can witness it (`WorldSharedOptions.fresh`).
   */
  things: Readonly<Record<string, AnyKind | SharedKind>>;
  /**
   * `guest`: plays as a guest when no session is stored (the default); `account`: needs a session
   * (signed in before, with the same `store`).
   */
  identity?: 'account' | 'guest';
  /** Where the session and device key are kept with a hub address (default `localStorage` in a browser). */
  store?: StoreLike;
  /** Enter a room at once. */
  room?: RoomChoice;
  /**
   * How far this player sees in the open world, in the units of its things' `position`. With it,
   * and an `own` kind with `position`, a player out of any room is in the game's open world: it
   * links with the players near it and sees their things. `World.sight` changes it (a scope).
   */
  sight?: number;
  /** In a crowd, the most players it sees at once: the nearest, and whom it focuses or deals with (default 16 on computers, 10 on phones). */
  crowd?: number;
  /**
   * With `visibleTo` in a kind: the grid, in the units of `position`, to which this player's place
   * is rounded for the players that may not see it (default a tenth of `sight`, else 1).
   */
  grain?: number;
  /** Ticks per second (default 60). */
  hz?: number;
  /** Run the world on a timer (default true). With false, call `frame()` from the game's loop. */
  run?: boolean;
  /** How the game's players reach each other (default: WebRTC with Weave and the hub's STUN). */
  connect?: Connect;
  /** Carry for other players and keep more neighbours on the game's mesh (default: on computers). */
  bridge?: boolean;
  /**
   * Whether this player watches the shared things of others when the hub draws it (a few KB a second
   * each; default: on computers, and never as a guest), and how many at once at most (default 2).
   */
  witness?: boolean | number;
  /** Milliseconds without news before a player's things move as Echoes, and before it is gone. */
  silence?: number;
  dropAfter?: number;
  /**
   * Spawn this player's own things when it enters a room (default true). A game whose things exist
   * only in its matches (a race) says false and calls `match` when one starts.
   */
  spawn?: boolean;
  /** The clock (tests): the hub's time in ms. Default: the hub's clock, synced at once. */
  now?: () => number;
}

/** A presence kind: set this player's value, read the others'. */
export interface PresenceHandle<T> {
  set(value: T): void;
  readonly others: ReadonlyMap<string, T>;
}

/** Messages to and from the players of a room: see `World.channel`. */
export interface RoomChannel {
  /** To every player in it; how many got it sent. `reliable: false`: at once or never (an input, a state). */
  broadcast(msg: unknown, options?: SendOptions): number;
  send(player: string, msg: unknown, options?: SendOptions): boolean;
  onMessage(fn: (from: string, msg: unknown) => void): () => void;
}

/** One link as the `?net` readout shows it. */
export interface LinkReport {
  readonly peer: string;
  readonly route: Route;
  /** Round trip in ms, when measured. */
  readonly rtt?: number;
  /** Moved by an Echo: no news from it lately. */
  readonly echo: boolean;
}

/** How the world is doing: every link's way and round trip; nothing ever waits. */
export interface NetReport {
  readonly links: readonly LinkReport[];
  readonly waits: 0;
  readonly corrections: number;
  readonly sent: number;
  readonly received: number;
  /** This player's network (`probeNat`): null until known, or with a transport that does not tell. */
  readonly nat: NatInfo | null;
  /** How many neighbours it has on the game's mesh, its edge hub too (0 with a transport that has none). */
  readonly neighbours: number;
  /** The edge hub it is linked with (its address, where it is, and the round trip), if the game has any. */
  readonly edge: { readonly url: string; readonly region?: string; readonly rtt?: number } | null;
  /** How many players it sees in the open world (0 elsewhere). */
  readonly nearby: number;
  /** How many more it sees in the crowd, through its neighbours (`World.crowd`). */
  readonly crowd: number;
  /** How many shared things of others it watches now, as a witness the hub drew. */
  readonly watching: number;
  /** Whether its upload is full now: only the newest of each thing goes, as it can. */
  readonly full: boolean;
}

/** A player in sight beyond those seen closely, as the neighbours see it (`World.crowd`). */
export interface CrowdView {
  readonly id: string;
  /** Where it is now: the last place told, moved on by its speed (for a second at most). */
  readonly place: { readonly x: number; readonly y: number };
  /** What the game shows of it from afar (`far` in its kind), if the kind says. */
  readonly look: unknown;
  /** Milliseconds since a neighbour told of it. */
  readonly age: number;
}

/** A kind of shared thing: its rules, declared once in `JoinOptions.things`. */
export interface SharedKind {
  readonly kind: 'shared';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- its state and its actions are each game's
  readonly spec: WorldSharedOptions<any, any>;
}

/**
 * A kind of thing that belongs to nobody, run by a committee of the players near it. `World.shared`
 * then takes only its name, with what tells one from another after a `:`.
 *
 * @example
 * ```ts
 * const world = await joinWorld({ hub, app, things: { hero, chest: shared<Chest, number>({ spawn, step, gives }) } });
 * const c = world.shared<Chest, number>('chest:north-gate');
 * ```
 */
export function shared<S, A = unknown>(spec: WorldSharedOptions<S, A>): SharedKind {
  return { kind: 'shared', spec };
}

/** Options of `World.shared`: the thing's rules, run by its committee. */
export interface WorldSharedOptions<S, A> {
  spawn(id: string, ctx: StepContext): S;
  /**
   * One tick: depends only on its state, the actions that reached it, the positions given (`near`)
   * and what each player added since the last tick (`ctx.added`, from `add`: each hit once).
   */
  step(state: S, actions: readonly Action<A>[], near: readonly Position[], ctx: SharedContext): S;
  /** How much it is worth: the committee's size follows (`committeeSize`; default `normal`, two members). */
  importance?: Importance;
  /** Members, instead of `importance`. */
  size?: number;
  /** Milliseconds per tick (default 100). */
  tickMs?: number;
  /** Public positions each tick sees (the players near it): the leader's go with the tick. */
  near?(): readonly Position[];
  /**
   * What a tick gives (a chest picked: an item to whoever picked it; a quest's step, with a `kind`
   * and `data`), from the state before it and after it. Once the tick is confirmed, the members
   * sign a receipt for each gift (not the one that gets it) and its leader sends it to the hub,
   * which keeps it once: the hub needs judges with standing among them, or `committeeValuePerHour`
   * (two signers at least, within what a player may get with them an hour; they only give and note).
   * `Gift.id` must be unique for good (`fight-12/chest-3`).
   */
  gives?(before: S, after: S, tick: number): readonly Gift[];
  /**
   * Whether it is as new: nobody has done much to it yet (a boss above nine tenths of its health, a
   * chest closed). With `witnessedValuePerHour` on the hub, a thing declared in `things` that
   * gives something is watched by a player far from it, drawn by the hub; what it gives with that
   * player's signature is worth more and is not on hold. It vouches only for what it saw from when
   * the thing was new, so say it for things that go on after they give. Default: as it was spawned.
   */
  fresh?(state: S): boolean;
  /**
   * In the open world, kept while nobody keeps it (a boss killed stays dead, a chest opened stays
   * open; a room's things end with it). After players do something to it, once they stop for 2 s
   * (every 30 s while they go on), its committee signs its state and its leader keeps it on the
   * hub, in a space the hub lists in `committeeSpaces` (`space`, `'sleep'` by default; two accounts
   * sign it). What time alone does to it is never kept: `wake` gives it again.
   *
   * The next committee that starts from `spawn` wakes from it: `wake(state, sleptMs)` gives what
   * the thing is after that long with nobody near (a boss healed, moved along its path, loot gone),
   * or undefined if what was kept is no longer valid (it starts as spawned). It must be what `step`
   * would give with nobody near, worked out at once (not tick by tick), and the same on every
   * screen: each member works it out from the hub itself and checks the leader's. Kept with
   * another `version` (the game changed what its state holds): not woken. A committee of one never
   * keeps it: there are not two accounts to sign (it wakes from what was kept before).
   */
  sleep?: { readonly space?: string; readonly version?: number; wake?(state: S, sleptMs: number): S | undefined };
  /**
   * Who should lead it now, from its state (the player with the ball): the lead is handed to it
   * (a second apart at least, never two at once), so what it does to the thing waits for nobody.
   * While it says someone, the lead stays with that player, not with the one nearest the others.
   */
  lead?(state: S): string | null | undefined;
  /**
   * Fair order, in ms (default 0): each action runs only once that long has passed since it was
   * made, so one made earlier by a player farther from the leader goes first (a race to a chest).
   * Every action waits that much more for everyone: 150 to 250 for a contested pick, 0 for a fight.
   * Within a tick actions always go in the order they were made.
   */
  fair?: number;
  /**
   * What a member of its committee shows (`state`): `'always'` (default) the tick due by the clock,
   * predicted from the actions it has, never waiting for the leader's; `'late'` the leader's newest
   * tick, predicted only while its ticks are late. Outside the committee a screen shows the newest
   * state it got, and while the next is late runs it on by itself (no actions, no positions, nothing
   * added: timers, attacks landing, movement; a second's worth at most), so it never stops; the
   * leader's state replaces it when it comes.
   */
  predict?: 'always' | 'late';
  /**
   * Whether a player may keep it now (near it and alive, say; default: any of those here), asked of
   * this player and of each one it sees, from what this screen knows (their positions). One that
   * may not is never in its committee and never starts one; it still follows it. One that may no
   * longer (killed, and back elsewhere) is out of its committee at once, its leader handing the lead
   * to its substitute first: nobody waits. Asked often: a little margin keeps a player at the edge
   * from going in and out.
   */
  keep?(player: string): boolean;
  /**
   * Followed by a crowd (a world boss): its state reaches everyone through two trees whose root is
   * the committee's leader, and what each player adds goes up them; a new leader takes the trees
   * over, shown by its mandate, so nobody follows a false one and no hit counts twice. Without it,
   * the leader sends the state to each player here, as in a room. `fanout` and `checks` as for
   * `topic`. In a crowd, `act` goes to the committee directly when linked with a member, and up the
   * trees to the leader otherwise. `map`: counts the players following it by cells of this size, as
   * a topic's `map` does (`WorldShared.map`): the whole crowd's shape.
   */
  crowd?: boolean | { readonly fanout?: number; readonly checks?: number; readonly map?: number };
}

/** Options of `World.ambient`. */
export interface WorldAmbientOptions<S> {
  /**
   * Its state at a tick (tick 0 is the hub clock's 0): depends only on the tick and `ctx` (its
   * random numbers are the same on every screen for the same tick). Called once a tick at most.
   */
  at(tick: number, ctx: StepContext): S;
  /** Milliseconds per tick (default 1000). */
  tickMs?: number;
  /** Settings of its own, before those the staff published (`ctx.config`). */
  config?: Readonly<Record<string, unknown>>;
}

/** A thing nobody owns (`World.ambient`): its state now, the same on every screen. */
export interface WorldAmbient<S> {
  readonly id: string;
  readonly state: S;
  readonly tick: number;
  /** Each new tick's state. */
  onState(fn: (state: S, tick: number) => void): () => void;
  close(): void;
}

/** A shared thing (a boss, the ball, a door): see `World.shared`. */
export interface WorldShared<S, A> {
  readonly id: string;
  /**
   * The state as this screen shows it, and its tick. A member: the tick due by the clock (see
   * `predict`), predicted past the leader's newest from the actions it has. Outside the committee:
   * the newest state it got (while the leader's ticks are late, what its substitute predicts), run
   * on by itself while the next is late. Past the leader's newest it is `predicted`; the leader's
   * tick replaces it when it comes, and if the leader went, the substitute carries on from it.
   */
  readonly state: S;
  readonly tick: number;
  /** Whether `state` is predicted (past the leader's newest tick here): nothing of value goes by it. */
  readonly predicted: boolean;
  /** The leader's newest tick this screen has (`tick` is past it while predicted): how old what it knows is. */
  readonly newest: number;
  /** The last tick two members agreed on: what is kept (loot, a score) goes by it. */
  readonly confirmed: number;
  /**
   * Fewer members than its importance asks for (a room of one or two, say): what it gives of value
   * should wait for more, or be checked by the hub, even when confirmed.
   */
  readonly provisional: boolean;
  readonly leader: string | null;
  readonly members: readonly string[];
  /** Does something to it: run once, in the next tick of whoever leads. Returns the action's id. */
  act(name: string, data: A): string;
  /**
   * Does something whose outcome matters (picks up a chest, opens a door that may be locked): as
   * `act`, and `outcome` says how it went once the tick it ran in is confirmed: `confirmed`,
   * `conflict` (the step refused it with `ctx.refuse`: another got there first) or `undone` (it
   * never ran: lost, or too late; it runs within 3 s of being made or never). Show it at once and
   * keep it only once confirmed. Eight wait at most (one more is undone at once). A player outside
   * the committee hears it with the state its leader sends it; with `crowd`, with the newest 64
   * attempts that go down the trees.
   */
  attempt(name: string, data: A): { readonly id: string; readonly outcome: Promise<Outcome> };
  /** Adds to this player's total for it (a hit's damage, points): counted once, signed, whoever leads; its step sees it in `ctx.added`. */
  add(amount: number): void;
  /** With `crowd`: steps from the leader down its trees (0: this player leads; Infinity: no place yet). Without: 0 in the committee, 1 outside it. */
  readonly depth: number;
  /** With `crowd.map`: how many of the players following it are in each cell (centres), as its leader counted once a second. */
  map(): { readonly cells: readonly { readonly x: number; readonly y: number; readonly players: number }[]; readonly age: number } | undefined;
  /** Each new state this screen gets, its tick, and whether it is confirmed. */
  onState(fn: (state: S, tick: number, confirmed: boolean) => void): () => void;
  close(): void;
}

/** Options of `World.topic`. */
export interface WorldTopicOptions {
  /** Who publishes and hears what goes up: the one player whose thing it is (the speaker). */
  root: string;
  /**
   * Every message the root publishes reaches every player, in order (a chat, a document's edits);
   * default: only the newest matters (a state), older ones are skipped.
   */
  ordered?: boolean;
  /** How the values players `set` combine on the way up: added (default), the largest or the smallest. */
  reduce?: 'sum' | 'max' | 'min';
  /**
   * Through two trees (default) or one. With two, each player passes things on in one only: a
   * player that goes, stalls or lies is on one way of each at most, so nobody waits while a tree
   * mends and every total still arrives. One: half the messages down, but those below a player that
   * goes wait about a second, and those below a liar may not be counted.
   */
  paths?: 1 | 2;
  /** How often totals and values go up (default 250 ms). */
  upMs?: number;
  /** How many players this one passes things on to (default 8 on computers, 2 on phones). */
  fanout?: number;
  /** At the root: players' totals checked a second at most (default 1000 on computers, 200 on phones); the rest wait their turn. */
  checks?: number;
  /** Counts the players in it by cells of this size (in the units of `position`): `map()`. */
  map?: number;
}

/** What one player sends to hundreds (the slides of a talk, a commentary): see `World.topic`. */
export interface WorldTopic<D, V extends TopicValue = number> {
  readonly name: string;
  readonly isRoot: boolean;
  /** The root: to everyone in the tree, signed with its device key. */
  publish(data: D): void;
  /** Adds to this player's total (a hit, a point): the root counts it once, signed, whatever happens on the way. */
  add(amount: number): void;
  /** This player's value now (a vote, a level): the root sees everyone's combined (`reduce`). */
  set(value: V): void;
  /** What the root published, checked: the newest only, or every one in order (`ordered`). */
  onData(fn: (data: D, n: number) => void): () => void;
  /** `ordered`: messages too old to be given again (`from` to `to` were skipped): fetch the state another way. */
  onGap(fn: (from: number, to: number) => void): () => void;
  /** At the root, when totals grew: everyone's sum, and how much each player's grew (each hit once). */
  onTotal(fn: (total: number, added: ReadonlyMap<string, number>) => void): () => void;
  /** At the root: a player's total as counted. */
  totalOf(player: string): number;
  /** At the root, every `upMs`: everyone's values combined. */
  onValue(fn: (value: V) => void): () => void;
  /** The last thing the root published. */
  readonly latest: D | undefined;
  /** Steps from the root, and players in this one's part of the tree (itself too). */
  readonly depth: number;
  readonly size: number;
  /** With `map`: how many players of the tree are in each cell (centres), as the root counted once a second. */
  map(): { readonly cells: readonly { readonly x: number; readonly y: number; readonly players: number }[]; readonly age: number } | undefined;
  /** Out of the tree. */
  close(): void;
}

export interface World {
  /** This player's key: its id in the mesh. */
  readonly me: string;
  readonly account: string;
  /** Accounts, saves, store and the rest of the hub (`Mesh2Play`). */
  readonly session: Mesh2Play;
  readonly hub: HubClient;
  /**
   * What the staff publishes, for this player: news, notices, events and the game's settings. Every
   * screen turns each on at its time, whoever told it. A thing's rules read the settings in
   * `ctx.config`: the same on every screen at the same tick.
   */
  readonly published: Published;
  /** The hub's status, once known: maintenance, the newest version of the game (event `status`). */
  readonly status: HubStatusView | null;
  /** The tick of the current match. */
  readonly tick: number;
  /** The room this player is in, if any. */
  readonly room: Room | null;
  readonly rooms: Rooms;
  /** Where it plays: in a room, in the open world (`world`), or `alone`. */
  readonly scene: 'room' | 'world' | 'alone';
  /** The hub's time, ms: the same on every screen (to schedule a start). */
  now(): number;
  /** Input for this player's thing of that kind: applied at once, nobody waits. */
  move(input: unknown, kind?: string, name?: string): void;
  /** Where this player heads or whom it chases: its Echo uses it if it drops. */
  guide(value: unknown, kind?: string, name?: string): void;
  /**
   * Does something to a player's thing; its owner applies it (to this player's own: here, next
   * tick). It carries the thing's tick as this screen showed it (`Action.seen`): a shot is checked
   * against where the target was when the shooter saw it.
   */
  affect(player: string, action: string, data: unknown, kind?: string, thing?: string): string;
  /**
   * Does something to every thing within `radius` of `center` (an explosion, an aura): each owner
   * applies it to its things that were inside at this tick, this player's own ones too. In the
   * open world it is carried one step past this player's links, signed so nobody can forge it.
   */
  affectArea(center: { readonly x: number; readonly y: number }, radius: number, action: string, data: unknown, kind?: string): string;
  /**
   * The players in sight beyond those seen closely (`players`): in a crowd, the rest, as the
   * neighbours see them about twice a second. Draw them lighter; to act on one, act or `focus`:
   * it comes near within half a second.
   */
  crowd(): ReadonlyMap<string, CrowdView>;
  /** How far this player sees in the open world, from now on (a scope, a tower). */
  sight(distance: number): void;
  /** Players to get at full rate besides the nearest (whom it aims at, its team). The rest come less often. */
  focus(players: readonly string[]): void;
  /**
   * Joins the tree of what one player sends to hundreds (the slides of a talk, a commentary): what its
   * `root` publishes reaches everyone in it, signed, each player passing it on to a few; what the
   * players add goes up merged, so the root hears a few messages whatever the crowd. Every player
   * that follows it calls this with the same name and root (the root too). In any scene.
   */
  topic<D = unknown, V extends TopicValue = number>(name: string, options: WorldTopicOptions): WorldTopic<D, V>;
  /**
   * A thing run for everybody by a small committee of the players here (a boss, the ball, a door):
   * one leads and the others run each tick too and confirm it; when the leader goes, another carries
   * on from the last tick, and no action is lost or run twice. Every player calls this with the
   * same id and rules; the others see the state the leader sends. Of a kind declared in `things`
   * (`shared`), only its id: the kind's name, and after a `:` which one it is (`chest:north-gate`).
   */
  shared<S, A = unknown>(id: string, options?: WorldSharedOptions<S, A>): WorldShared<S, A>;
  /**
   * Something played in turns, or one move at a time (chess, cards, a quiz, a vote), of a kind
   * declared in `things` with `turns`, or given here. Every player opens it with the same id.
   */
  turns<S, M>(id: string, kind?: TurnsKind<S, M>): WorldTurns<S, M>;
  /**
   * A thing nobody owns and nobody keeps (day and night, the weather, a patrol's route, a market's
   * prices): every screen works out its state from the hub's time with `at`, the same everywhere,
   * with no committee and no message. Every player calls this with the same id and `at`.
   */
  ambient<S>(id: string, options: WorldAmbientOptions<S>): WorldAmbient<S>;
  /** Runs another thing for everybody (a bot), seen as `me/name`. */
  spawn(kind: string, name: string, state?: unknown): void;
  despawn(kind: string, name: string): void;
  /** The things of `kind` to draw, by id. */
  view<S>(kind: string): ReadonlyMap<string, ThingView<S>>;
  presence<T>(kind: string): PresenceHandle<T>;
  /**
   * Starts a new match in the room: every own thing spawns again (unless `spawn: false`) and tick 0
   * is `start` (the hub's time; default now). Every player calls it with the same `id` and `start`,
   * e.g. when a race begins. The others drop this player from the match before at once. `config` is
   * what `ctx.config` adds for its own things. A shared thing is of the room, not of the match: name
   * it after the match (`goal:<match>`) for a new one in each.
   */
  match(id: string, options?: { start?: number; config?: Readonly<Record<string, unknown>>; spawn?: boolean }): void;
  /** Runs the ticks that are due (the world's timer does it too). */
  frame(): void;
  /**
   * The room's players, linked one by one with this one and their seats checked: for a piece of
   * your own over them (`Netplay`, `lockstep`). Null out of a room, and in one whose players do not
   * all link with each other (more than 16 seats).
   */
  readonly channel: RoomChannel | null;
  /** A message to the room's players, or to the players that see this one in the open world (or to one player): chat, a vote. */
  send(msg: unknown, to?: string): void;
  /** The players in the room with a valid seat now, or those this one sees in the open world. */
  readonly players: readonly string[];
  on(event: 'message', fn: (from: string, msg: unknown) => void): () => void;
  /** A player is here: seated in the room, or come into sight in the open world. */
  on(event: 'join', fn: (player: string) => void): () => void;
  /** A player is no longer here: it left, was kicked, or went out of sight in the open world (`far`). */
  on(event: 'leave', fn: (player: string, why: 'left' | 'kicked' | 'far') => void): () => void;
  /**
   * Entered a room, or out of it (`why`): left, kicked, closed by staff, `lapsed` (the signal was
   * gone longer than the room keeps a seat, and the place was taken meanwhile) or `elsewhere` (its
   * account entered it on another device, or in another tab: it is in a room once).
   */
  on(event: 'room', fn: (room: Room | null, why?: LeaveReason) => void): () => void;
  on(event: 'affected', fn: (action: Action<unknown>, kind: string, name: string) => void): () => void;
  on(event: 'tick', fn: (tick: number) => void): () => void;
  /**
   * A player here plays another version of the game (`version`), once for each: they do not see each
   * other's things, and each version keeps its own shared things (their rules may differ). The one
   * with the older one should reload; the hub's `clientVersion` says which is the newest.
   */
  on(event: 'version', fn: (player: string, version: string) => void): () => void;
  /**
   * The hub's staff banned this player until then (`until`, the hub's time; 0: until lifted): nobody
   * here sees it any more. `null`: not any more. `session.verdicts()` says why, and appeals.
   */
  on(event: 'banned', fn: (until: number | null) => void): () => void;
  /** The hub's status changed: in maintenance (only staff gets in; those playing go on without the hub), a newer version of the game. */
  on(event: 'status', fn: (status: HubStatusView) => void): () => void;
  /** The `?net` readout. */
  net(): NetReport;
  /** Leaves the room or the open world, and stops. */
  leave(): Promise<void>;
}

const APP = 'm2p.m';
/** A shared thing's state, from its leader (or, predicted, its substitute) to the players not in its committee. */
const SHARED = 'm2p.sh';
/** A player outside a committee asks its leader for its mandates (it is shown them with its next states), or for its states (`f`: it follows it). */
const SHARED_MD = 'm2p.sm';
/**
 * In a crowded place the leader sees only the players nearest it, and one it does not see may be
 * right by the thing: it goes on getting the states this long after it was last seen or asked, and
 * asks this often. Past `FOLLOW_MANY`, the console tells the game that `crowd` is for that; past
 * `FOLLOW_TICK`, each gets one of every two, of every three… (the one that waits longest first), so
 * that nobody is left without them and its leader's upload stays as it was.
 */
const FOLLOW_KEEP_MS = 3000;
const FOLLOW_ASK_MS = 1000;
/** What a phone weighs to keep what is shared, against a computer's 1. */
const PHONE_WEIGHT = 0.3;
const FOLLOW_MANY = 32;
const FOLLOW_TICK = 64;
const FOLLOW_MOST = 1024;
/**
 * In the open world, who keeps each thing here, told to one player in sight this often, each time
 * another: two committees that started apart, in a place so crowded that neither sees the other,
 * are found so (`SHARED_MD` with `q` shows the mandates), and a newcomer finds the one there is.
 * What is news (a thing it has just come to, or whose leader it has just heard of) goes sooner, for a
 * while: a hundred that come at once all know who keeps it in a few seconds.
 */
const SHARED_WHO = 'm2p.sg';
const WHO_MS = 2000;
const WHO_NEWS_MS = 250;
const WHO_NEWS_FOR_MS = 4000;
/** One nobody is known to keep, for this long (there may be nobody). */
const WHO_NONE_FOR_MS = 12_000;
const WHO_MOST = 64;
/** A leader (or its substitute) shows the mandates to each player outside its committee with this many of its first states of a term. */
const MD_SENDS = 5;
/** A player outside a committee whose leader has been silent this long takes another chain of mandates that holds together (the committee gave way to another). */
const ROOTS_QUIET_MS = 1500;
/** Signatures of a committee's receipts, to its leader; and, from it, which ones the hub has. */
const GIFT = 'm2p.gf';
/** A receipt not taken by the hub within this long is let go (its gift is lost: a member keeps trying meanwhile). */
const GIFT_KEEP_MS = 10 * 60_000;
/**
 * What a sleeping thing keeps on the hub: its state, the version of what it holds (`sleep.version`),
 * when it was kept, and what had run and been counted by then (`Committee.counts`: a total or an
 * action sent again to those that wake it is not counted twice).
 */
type SleepData = { s: unknown; sv: number; at: number; c?: ReturnType<Committee<unknown, unknown>['counts']> };
/** Bytes a sleeping thing's data may take on the hub (it takes 64 KiB): what is left past its state is for what was counted. */
const SLEEP_BYTES = 60_000;
/** A sleeping thing's key on the hub: as it is when the hub takes it, else a hash of it. */
const sleepKey = (k: string) => (/^[\w.:-]{1,128}$/.test(k) ? k : `h-${hashValue(k).slice(0, 48)}`);
/** A committee's signatures of what a thing slept with go between its leader and its members. */
const SLEEP = 'm2p.sl';
/**
 * A thing kept on the hub (`sleep`), after players did something to it: once they stopped for this
 * long, or this long after it was last kept while they go on; once in this long at most; a member
 * signs it with a time this near its own.
 */
const SLEEP_QUIET_MS = 2000, SLEEP_BUSY_MS = 30_000, SLEEP_EVERY_MS = 5000, SLEEP_CLOCK_MS = 5000;
/** A thing woken from what was kept this long ago is kept again, though nobody did anything to it: the hub lets go of what nobody writes for long (`committeeKeepDays`). */
const SLEEP_RENEW_MS = 7 * 86_400_000;
/** What most of a committee found wrong with its leader, as told to the hub; the rest (another engine, an older copy, something left out) an honest one does too, and is not told. */
const FAULTS: Readonly<Partial<Record<Fault, string>>> = {
  hash: 'another hash than most of its committee',
  total: 'a total it did not show its player signed',
  action: 'an action it did not show its player signed',
};

/** A list of attempts and how they went, `[id, tick, refused]`, as a leader sends it (64 at most). */
const triedOf = (v: unknown): [string, number, 0 | 1][] => {
  const out: [string, number, 0 | 1][] = [];
  if (Array.isArray(v)) for (const x of v.slice(0, 64)) if (Array.isArray(x) && typeof x[0] === 'string' && Number.isSafeInteger(x[1]) && (x[2] === 0 || x[2] === 1)) out.push([x[0], x[1] as number, x[2]]);
  return out;
};
/**
 * A shared thing here: its committee, what to show of it outside the committee (what its leader
 * last sent, or its substitute predicted), when this one last sent it.
 */
type SharedEntry = {
  /** The game's id for it (its key in the map is the wire's, which says its room too). */
  id: string;
  c: Committee<unknown, unknown>;
  /** This player went to another place: only what it gave is still signed and sent (for that match). */
  over?: { at: number; giftsOf: string };
  seen?: SharedDown;
  /** Outside the committee: what this screen shows, run on from `seen` (`d`) to tick `n`; when `seen` came, and how many ticks behind the clock its states usually come. */
  shown?: { d: SharedDown; n: number; s: unknown };
  /** In the committee: the last real tick here (`d`) and what this screen shows (tick `n`), to go on from if it is taken out. */
  kept?: { d: SharedDown; n: number; s: unknown };
  seenAt?: number;
  lag?: number;
  follow: Following;
  /** When it last ran through those it sends the states to (the leader, or its substitute). */
  sentAt: number;
  sentTo?: Map<string, Follower>;
  /** When this player last asked each of those that keep it for them (its leader, its substitute). */
  followAt?: Map<string, number>;
  /** Who leads it as this player last told the others (`SHARED_WHO`), and since when. */
  who?: { l: string | undefined; since: number };
  tickMs: number;
  fns: Set<(state: unknown, tick: number, confirmed: boolean) => void>;
  /** Followed by a crowd: its committee and trees together (`SharedCrowd`). */
  crowd?: SharedCrowd<unknown, unknown>;
  /** Receipts for what it gave (`gives`), by id: the members that must sign, the signatures here, and whether the hub has it. */
  gifts: Map<string, GiftReceipt>;
  /** The leader its signatures last went to. */
  giftsTo?: string | null;
  /** It gives something: whoever watches it from outside its committee, and the name the hub keeps its gifts by. */
  valued?: boolean;
  watched?: { thing: string; w: Watched };
  /** Outside the committee (in a room): who leads it, by the mandates its leaders showed; when that one was last heard (and which it was), and when they were last asked for. */
  roots?: MandateRoots;
  rootAt?: number;
  rootWas?: string;
  /** How long its states usually take from one to the next; since when this player follows that leader; when it last asked others who keeps it. */
  every?: number;
  rootSince?: number;
  aroundAt?: number;
  mdAskedAt?: number;
  /** To whom it showed the mandates of this term, with how many states, and of which committee. */
  mdTo?: Map<string, { term: number; r: number | undefined; n: number }>;
  /** Kept on the hub while nobody keeps it (`sleep`): where, its version there, what it last kept, and the signatures being gathered. */
  sleep?: { space: string; key: string; sv: number; version?: number; kept?: string; at: number; acted: number; newer?: boolean; renew?: boolean; dirty?: number; asking?: { v: number; h: string; at: number; n: number; data: SleepData; sigs: Map<string, string>; sent?: boolean } };
};
/** Who gets a thing's states from its leader: when it was last `seen`, or last asked; when one last went to it, of what tick, and how many times more the same goes. */
type Follower = { seen: number; at: number; n: number; again: number };
const follower = (seen: number): Follower => ({ seen, at: -Infinity, n: -1, again: 0 });
type GiftReceipt = { receipt: Receipt; members: string[]; sigs: Map<string, string>; at: number; done: boolean; sending: boolean; triedAt: number };
/** When the hub says something newer was published, or somebody banned, each player asks for it within this long, unless a neighbour brings it first; on the way in, it waits this long for it. */
const PUBLISHED_MS = 5000, PUBLISHED_WAIT_MS = 1500;
const SOLO: Links = { broadcast: () => 0, onMessage: () => () => {} };
/** A shared thing whose ticks change nothing is sent to those outside its committee this often. */
const QUIET_SEND_MS = 1000;
/** The open world's tick 0 is the hub clock's 0: the same tick for every player, whenever it came. */
const WORLD_EPOCH = 0;
/** A player that looks elsewhere gets one update of each thing every 200 ms at most. */
const LOW_MS = 200;
/** A room with more seats than this plays by areas, when the game has places and a sight (a battle royale). */
const BIG_ROOM = 16;
/** A tree's census as map cells (their centres in the units of `position`). */
function cellsOf(c: { readonly cells: Readonly<Record<string, number>>; readonly age: number } | undefined, size: number) {
  if (!c) return undefined;
  const cells = Object.entries(c.cells).flatMap(([k, players]) => {
    const [x, y] = k.split(':').map(Number);
    return Number.isFinite(x) && Number.isFinite(y) ? [{ x: x! * size, y: y! * size, players }] : [];
  });
  return { cells, age: c.age };
}
/** The crowd's messages: what a player sees, told to those that see it; actions carried for others. */
const CROWD = 'm2p.c';
/** Twice a second, to the 12 nearest players that see it, the 24 it sees nearest to each of them. */
const CROWD_MS = 500;
const CROWD_TO = 12;
const CROWD_MOST = 24;
/** A player told of is kept 1.5 s, and moved on by its speed for 1 s at most. */
const CROWD_KEEP = 1500;
/** Who may see what is worked out every 100 ms per player, and a thing seen stays sent 300 ms after it hides (no flicker at an edge). */
const SEE_MS = 100;
const HIDE_MS = 150;
const ZERO = { x: 0, y: 0 };
const r2 = (n: number) => Math.round(n * 100) / 100;
type Msg = Record<string, unknown>;
const isMsg = (v: unknown): v is Msg => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

type Handler = (...a: never[]) => void;
type Event = 'message' | 'join' | 'leave' | 'room' | 'affected' | 'tick' | 'version' | 'banned' | 'status';

class WorldImpl implements World, RoomHost {
  room: RoomImpl | null = null;
  readonly rooms: Rooms;
  scene: 'room' | 'world' | 'alone' = 'alone';
  /** The game's links, without the players the staff banned. */
  private readonly links: GameLinks;
  private readonly lawful: LawfulLinks;
  readonly published: Published;
  /** What is published, passed from player to player. */
  private readonly passing: Passed;
  status: HubStatusView | null = null;
  /** The shared things of others this player watches from outside. */
  private readonly watches: Watches;
  private seated: SeatedLinks | null = null;
  private verified!: VerifiedWorld;
  /** The open world's areas, when the game has one (an `own` kind with `position`, and a sight). */
  private readonly areas: Areas;
  private readonly placeKind: string | undefined;
  private range: number;
  private areaAt = -Infinity;
  /** When each watcher that looks elsewhere last got an update of each thing. */
  private readonly lowAt = new Map<string, number>();
  private readonly worldFns = new Set<(from: string, msg: unknown) => void>();
  /** The room this player is in plays by areas (a big room). */
  private big = false;
  /** Players announced as here (`join`) in the open world or a big room: in sight, and seated in a room. */
  private readonly announced = new Set<string>();
  /** The trees this player is in (`topic`), by name. */
  private readonly topics = new Map<string, Topic<unknown, TopicValue> | DualTopic<unknown, TopicValue>>();
  /**
   * The shared things of this place, by their id on the wire (a room's are its own: `boss@room`), and
   * those left a moment ago with loot still to sign.
   */
  private readonly sharedThings = new Map<string, SharedEntry>();
  /** Every shared thing the game asked for (`shared`), to start it again in each place. */
  private readonly sharedAsked = new Map<string, { start(): void; stop(): void }>();
  /** Things nobody owns (`ambient`): each tells its listeners when its tick changes. */
  private readonly ambients = new Map<string, { frame(): void }>();
  private topicsAt = -Infinity;
  /** When this player last told one in sight who keeps each thing, and whose turn it is. */
  private whoAt = -Infinity;
  private whoAllAt = -Infinity;
  private whoTurn = 0;
  /** The links the trees need now (kept for them, let go when none does). */
  private readonly topicLinks = new Set<string>();
  /** What was said on the console already (`say`). */
  private readonly said = new Set<string>();
  /** This player's place, as last given to the areas. */
  private here: { x: number; y: number } | null = null;
  /** A kind decides who may see its things (`visibleTo`): states go only to them, places are rough. */
  private readonly hiding: boolean;
  private readonly eyesKind: string | undefined;
  private readonly grain: number;
  /** Who may see this player's things, per player and thing: worked out at `at`, last seen fully at `seenAt`. */
  private readonly vis = new Map<string, { peer: string; kind: string; name: string; v: boolean | 'far'; at: number; seenAt: number }>();
  /** The tick of the last state sent of each own thing: a hidden one's older states are dropped if they come late. */
  private readonly sentTick = new Map<string, number>();
  /** In a room that hides players: each one's rough place and eyes, told when they change. */
  private readonly beacons = new Map<string, { p?: { x: number; y: number }; eyes: unknown; at: number }>();
  private beaconAt = -Infinity;
  private beaconSent = '';
  private recheckAt = -Infinity;
  private matchId = '';
  /** What its shared things' gifts are named after: the place, whatever the game's version (one chest gives once, though the game was updated). */
  private giftsOf = '';
  /** Players of another version of the game, told of already (`version`). */
  private readonly otherVersions = new Set<string>();
  /** A small room's links when things may be hidden: each state only to the players that may see it. */
  private readonly roomLinks: Links = {
    broadcast: (msg, o) => {
      let n = 0;
      for (const p of this.seated?.players.keys() ?? []) if (this.allowed(p, msg) && this.seated!.send(p, msg, o)) n++;
      return n;
    },
    send: (peer, msg, o) => this.seated?.send(peer, msg, o),
    onMessage: (fn) => this.seated?.onMessage(fn) ?? (() => {}),
  };
  private crowdAt = -Infinity;
  /** The crowd told by the neighbours: who, where, how fast, its look, when and by whom. */
  private readonly crowdSeen = new Map<string, { p: { x: number; y: number }; v: { x: number; y: number }; look: unknown; at: number; via: string }>();
  /** Short ids, per player told (this player's) and per player telling (theirs): a key is 64 characters. */
  private readonly tellIds = new Map<string, { ids: Map<string, number>; next: number; since: number; at: number }>();
  private readonly heardIds = new Map<string, Map<number, string>>();
  /** Area actions already carried on, and actions carried for each player this second. */
  private readonly relayed = new Set<string>();
  private readonly carried = new Map<string, { at: number; n: number }>();
  /** A big room's links for the match: to the seated players that see this one, the rest less often. */
  private readonly bigLinks: Links = {
    broadcast: (msg, o) => this.toWatchers(msg, o),
    send: (peer, msg, o) => this.seated?.send(peer, msg, o) || this.carry(peer, msg),
    onMessage: (fn) => this.seated?.onMessage(fn) ?? (() => {}),
  };
  /** The open world's links for the match: to whoever sees this player, the rest less often. */
  private readonly openLinks: Links = {
    broadcast: (msg, o) => this.toWatchers(msg, o),
    send: (peer, msg, o) => this.links.send(peer, msg, o) || this.carry(peer, msg),
    onMessage: (fn) => {
      this.worldFns.add(fn);
      return () => this.worldFns.delete(fn);
    },
  };
  private readonly fns = new Map<Event, Set<Handler>>();
  private readonly offs: (() => void)[] = [];
  private matchOffs: (() => void)[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private resync: ReturnType<typeof setInterval> | null = null;
  /** Counts moves between scenes: a move that finishes after a newer one started gives way. */
  private moves = 0;
  private stopped = false;
  private unhide: () => void = () => {};
  /** The page is in the background. */
  private hidden = false;

  constructor(
    readonly session: Mesh2Play,
    readonly hub: HubClient,
    readonly me: string,
    readonly account: string,
    private readonly hubKey: string,
    /** This device's secret key: it signs the actions others may carry. */
    private readonly secret: string,
    private readonly clock: () => number,
    all: GameLinks,
    private readonly o: JoinOptions,
  ) {
    this.lawful = new LawfulLinks({ links: all, me, hubKey, ask: (have) => hub.bans(have), now: clock, onMe: (until) => this.emit('banned', until) });
    const links = (this.links = this.lawful.links);
    this.published = new Published({
      hub, hubKey, now: clock,
      reader: {
        account, version: o.app.version, device: ({ p: 'computer', t: 'tablet', m: 'phone' } as const)[deviceKind()], roles: session.account?.roles ?? [],
        ...(o.world !== undefined ? { world: o.world } : {}),
        ...((l) => (l ? { language: l } : {}))((globalThis as { navigator?: { language?: string } }).navigator?.language),
      },
    });
    let had: { at: number; h: string; doc: Publications } | undefined;
    this.passing = new Passed({
      tag: PUBLISHED, links, now: clock,
      mine: () => {
        const doc = this.published.document;
        return doc && (had?.doc === doc ? had : (had = { at: doc.at, h: hashValue(doc.list).slice(0, 16), doc }));
      },
      take: (doc) => this.published.take(doc),
      ask: () => this.published.refresh(),
    });
    links.onHub?.((s) => {
      this.status = s;
      if (s.published > (this.published.document?.at ?? 0)) this.passing.soon(PUBLISHED_MS);
      this.lawful.newer(s.bans, PUBLISHED_MS);
      this.emit('status', s);
    });
    this.rooms = new RoomsImpl(this);
    this.placeKind = Object.keys(o.things).find((k) => {
      const kind = o.things[k]!;
      return kind.kind === 'own' && typeof (kind.spec as OwnSpec<unknown, unknown>).position === 'function';
    });
    this.range = o.sight !== undefined && Number.isFinite(o.sight) && o.sight >= 0 ? o.sight : 0;
    this.watches = new Watches({
      me, secret, hubKey, now: clock,
      send: (to, m) => void links.send(to, m, { reliable: true }),
      most: typeof o.witness === 'number' ? o.witness : 2,
      may: () => !!(o.witness ?? canCarry()) && !this.stopped && session.account?.guest !== true,
      open: (id, place, wire, members) => this.watch(id, place, wire, members),
    });
    const own = (k: string) => (o.things[k]!.kind === 'own' ? (o.things[k]!.spec as OwnSpec<unknown, unknown>) : undefined);
    this.hiding = Object.keys(o.things).some((k) => typeof own(k)?.visibleTo === 'function');
    this.eyesKind = Object.keys(o.things).find((k) => typeof own(k)?.eyes === 'function');
    this.grain = o.grain !== undefined && o.grain > 0 ? o.grain : this.range > 0 ? this.range / 10 : 1;
    this.areas = new Areas({
      me,
      links: { send: (p, m, x) => links.send(p, m, x), connect: (p) => links.connect(p), release: (p) => links.release(p) },
      contacts: () => links.contacts,
      most: o.crowd ?? (canCarry() ? 16 : 10),
      now: clock,
      ...(this.hiding ? { grain: this.grain } : {}),
    });
    this.areas.onSight((p, seen, why) => {
      if (seen) return this.announce(p);
      this.verified.forget(p); // out of sight: gone at once, not drawn as an Echo
      if (this.announced.delete(p)) this.emit('leave', p, why === 'left' ? 'left' : 'far');
    });
    links.onMessage((from, msg) => this.fromNet(from, msg));
    // A link closed: a tree's child gone, or its parent lost; or a witness.
    links.onStatus((peer, st) => {
      if (st !== 'closed') return;
      for (const x of [this.beacons, this.heardIds, this.tellIds, this.carried]) x.delete(peer);
      for (const t of this.topics.values()) t.gone(peer);
      for (const e of this.sharedThings.values()) {
        e.watched?.w.gone(peer);
        // The leader this player follows is gone: whoever goes on is taken as soon as somebody shows it (`overdue`).
        if (e.rootWas === peer && !e.c.keeping) e.rootAt = e.rootSince = undefined;
      }
    });
    this.match('solo', { spawn: o.spawn });
  }

  get tick(): number {
    return this.verified.tick;
  }

  get players(): readonly string[] {
    if (this.seated && !this.big) return [...this.seated.players.keys()];
    return this.byAreas ? [...this.announced].sort() : [];
  }

  /** In the open world or a big room: each player links with those near it. */
  private get byAreas(): boolean {
    return this.scene === 'world' || this.big;
  }

  /** A player in sight (and, in a room, seated) is here. */
  private announce(p: string): void {
    if (this.announced.has(p) || (this.big && !this.seated?.players.has(p))) return;
    this.announced.add(p);
    this.emit('join', p);
  }

  now(): number {
    return this.clock();
  }

  start(hubClock: HubClock | null): void {
    if (this.published.document) this.passing.asked(); // (a moment ago, on the way in)
    // Closing or reloading the page leaves at once: the room's place is free, the neighbours know.
    const g = globalThis as { addEventListener?: (t: string, f: () => void) => void; removeEventListener?: (t: string, f: () => void) => void };
    const hide = () => {
      this.stopSharedThings();
      this.watches.close();
      if (this.room) {
        this.keepRoom(); // to come back to it (`rooms.resume`)
        this.verified.leave(); // the others drop this player from the match at once
        this.seated?.bye();
        if (this.big) this.areas.leave();
        void this.hub.leaveRoom(this.room.id).catch(() => {});
      } else this.leaveWorld();
    };
    g.addEventListener?.('pagehide', hide);
    // Sent to the background (another tab, a phone locked): nobody is at the buttons, so this player's
    // thing stops (`setAway`); and the browser slows the page down, so each shared thing it leads goes
    // to its substitute first, before the others find it slow.
    const doc = (globalThis as { document?: { visibilityState?: string; addEventListener?: (t: string, f: () => void) => void; removeEventListener?: (t: string, f: () => void) => void } }).document;
    const away = () => {
      this.hidden = doc?.visibilityState === 'hidden';
      this.verified.setAway(this.hidden);
      if (this.hidden) for (const e of this.sharedThings.values()) if (e.c.isLeader && e.c.substitute) e.c.handTo(e.c.substitute);
      if (!this.hidden) void this.room?.renew(); // back: its seat, and who is in the room, now and not in a while
    };
    doc?.addEventListener?.('visibilitychange', away);
    this.unhide = () => {
      g.removeEventListener?.('pagehide', hide);
      doc?.removeEventListener?.('visibilitychange', away);
    };
    if (this.o.run !== false) {
      this.timer = setInterval(() => this.frame(), 1000 / (this.o.hz ?? 60));
      (this.timer as { unref?: () => void }).unref?.();
    }
    // The hub's clock drifts from this device's: measured again every 5 minutes. And a world left
    // open for days (a board nobody closes, an edge hub) keeps its session.
    this.resync = setInterval(() => {
      void hubClock?.sync().catch(() => {});
      this.session.keepSession();
    }, 300_000);
    (this.resync as { unref?: () => void }).unref?.();
  }

  // ---------- the match ----------

  match(id: string, options: { start?: number; config?: Readonly<Record<string, unknown>>; spawn?: boolean } = {}): void {
    for (const off of this.matchOffs) off();
    this.verified?.leave(); // the others drop this player from the match before at once
    const spectator = this.room?.seat.as === 'spectator';
    const where = this.room ? this.room.id : this.scene === 'world' ? 'world' : 'solo';
    this.matchId = `${this.o.app.id}@${this.o.app.version}/${where}/${id}`;
    this.giftsOf = `${this.o.app.id}/${where}/${id}`;
    this.vis.clear();
    this.sentTick.clear();
    this.verified = new VerifiedWorld({
      me: this.me,
      links: this.big ? this.bigLinks : this.seated ? (this.hiding ? this.roomLinks : this.seated) : this.scene === 'world' ? this.openLinks : SOLO,
      things: Object.fromEntries(Object.entries(this.o.things).filter((x): x is [string, AnyKind] => x[1].kind !== 'shared')),
      match: this.matchId,
      hz: this.o.hz,
      now: this.clock,
      start: options.start,
      config: this.settings(options.config),
      spawn: !spectator && options.spawn !== false,
      silence: this.o.silence,
      dropAfter: this.o.dropAfter,
      sign: (v) => signValue(this.secret, v),
      verify: (by, v, sig) => {
        try {
          return verifyValue(by, v, sig);
        } catch {
          return false; // not a key
        }
      },
      member: (by) => this.scene !== 'room' || this.seated?.as(by) === 'player',
    });
    this.verified.setAway(this.hidden); // (a match that starts while the page is in the background)
    this.matchOffs = [
      this.verified.on('affected', (a, kind, name) => {
        this.areas.touch(a.by); // whoever hits this player is looked at for a while
        this.emit('affected', a, kind, name);
      }),
      this.verified.on('tick', (t) => this.emit('tick', t)),
    ];
  }

  /** The settings of each tick: what is published for everybody, and `own` over it. */
  private settings(own?: Readonly<Record<string, unknown>>): (at: number) => Readonly<Record<string, unknown>> {
    if (!own) return (at) => this.published.configAt(at);
    let of: Readonly<Record<string, unknown>> | undefined, both = own;
    return (at) => {
      const now = this.published.configAt(at);
      if (now !== of) [of, both] = [now, Object.freeze({ ...now, ...own })];
      return both;
    };
  }

  frame(): void {
    if (this.stopped) return;
    this.lawful.tick();
    this.passing.tick();
    this.published.tick();
    this.verified.frame();
    for (const a of this.ambients.values()) a.frame();
    if (this.sharedThings.size) this.tickShared();
    if (this.watches.size) this.watches.tick();
    if (this.topics.size || this.sharedThings.size || this.watches.size || this.topicLinks.size) {
      const now = this.clock();
      if (now - this.topicsAt >= 100) {
        this.topicsAt = now;
        for (const t of this.topics.values()) t.tick();
        this.holdTopicLinks();
      }
    }
    if (!this.byAreas) {
      // A room that hides things: each player's rough place and eyes, and what the far ones see of it.
      if (!this.hiding || !this.seated) return;
      this.placeHere();
      const now = this.clock();
      this.beacon(now);
      this.recheck(now);
      this.tellCrowd(now);
      return;
    }
    this.placeHere();
    const now = this.clock();
    if (this.hiding) this.recheck(now);
    if (now - this.areaAt < 100) return;
    this.areaAt = now;
    this.areas.tick();
    if (this.lowAt.size > 512) this.lowAt.clear();
    this.tellCrowd(now);
  }

  move(input: unknown, kind?: string, name?: string): void {
    this.verified.move(input, kind, name);
  }

  guide(value: unknown, kind?: string, name?: string): void {
    this.verified.guide(value, kind, name);
  }

  affect(player: string, action: string, data: unknown, kind?: string, thing?: string): string {
    if (player !== this.me) this.areas.touch(player); // looked at a while: it comes near
    return this.verified.affect(player, action, data, kind, thing);
  }

  affectArea(center: { readonly x: number; readonly y: number }, radius: number, action: string, data: unknown, kind?: string): string {
    return this.verified.affectArea(center, radius, action, data, kind);
  }

  crowd(): ReadonlyMap<string, CrowdView> {
    const out = new Map<string, CrowdView>();
    if (!this.byAreas && !this.hiding) return out;
    const now = this.clock();
    const close = this.placeKind ? this.verified.view(this.placeKind) : new Map<string, ThingView<unknown>>();
    for (const [id, c] of [...this.crowdSeen]) {
      const age = now - c.at;
      if (age > CROWD_KEEP) {
        this.crowdSeen.delete(id);
        continue;
      }
      // Drawn from its own states: not one of the crowd.
      const v = close.get(id);
      if (v && !v.echo) continue;
      const t = Math.min(age, 1000) / 1000;
      const place = { x: c.p.x + c.v.x * t, y: c.p.y + c.v.y * t };
      if (this.byAreas && this.here && Math.hypot(place.x - this.here.x, place.y - this.here.y) > this.range * 1.1) continue;
      out.set(id, { id, place, look: c.look, age });
    }
    return out;
  }

  /**
   * The round trip between two players (ms), for the trees (placed where things reach them
   * soonest): measured when one is this player, else as their places on the Netmap tell.
   */
  private readonly distanceOf = (a: string, b: string): number | undefined => {
    const other = a === this.me ? b : b === this.me ? a : undefined;
    const rtt = other === undefined ? undefined : this.links.rttOf?.(other);
    if (rtt !== undefined) return rtt;
    const pa = this.links.placeOf?.(a), pb = this.links.placeOf?.(b);
    return pa && pb ? estimate(pa, pb) : undefined;
  };

  topic<D = unknown, V extends TopicValue = number>(name: string, o: WorldTopicOptions): WorldTopic<D, V> {
    this.topics.get(name)?.leave();
    const links = this.links;
    const options = {
      me: this.me, name, root: o.root,
      links: {
        send: (p: string, m: unknown, x?: { reliable?: boolean }) => links.send(p, m, x),
        // Opened at once to ask for a place; kept and let go with the others' (`holdTopicLinks`).
        connect: (p: string) => (links.hold ? links.hold(p) : links.connect(p)),
        release: () => {},
      },
      near: () => links.peers,
      fanout: o.fanout ?? (canCarry() ? 8 : 2),
      ...this.signing(),
      checks: o.checks ?? (canCarry() ? 1000 : 200),
      ...(o.ordered ? { ordered: true } : {}),
      ...(o.reduce ? { reduce: o.reduce } : {}),
      ...(o.upMs !== undefined ? { upMs: o.upMs } : {}),
      ...(o.map ? { cell: () => this.cellOf(o.map!) } : {}),
      ...(this.links.placeOf ? { distance: this.distanceOf } : {}),
      now: this.clock,
    };
    const t = o.paths === 1 ? new Topic<D, V>(options) : new DualTopic<D, V>(options);
    this.topics.set(name, t as unknown as Topic<unknown, TopicValue>);
    const size = o.map;
    return {
      name,
      get isRoot() {
        return t.isRoot;
      },
      publish: (data) => void t.publish(data),
      add: (n) => t.add(n),
      set: (v) => t.set(v),
      onData: (fn) => t.onData(fn),
      onGap: (fn) => t.onGap(fn),
      onTotal: (fn) => t.onTotal(fn),
      totalOf: (p) => t.totalOf(p),
      onValue: (fn) => t.onValue(fn),
      get latest() {
        return t.latest;
      },
      get depth() {
        return t.depth;
      },
      get size() {
        return t.size;
      },
      map: () => (size ? cellsOf(t.census, size) : undefined),
      close: () => {
        t.leave();
        if (this.topics.get(name) === (t as unknown as Topic<unknown, TopicValue>)) this.topics.delete(name);
        this.holdTopicLinks();
      },
    };
  }

  ambient<S>(id: string, o: WorldAmbientOptions<S>): WorldAmbient<S> {
    const tickMs = o.tickMs ?? 1000, config = this.settings(o.config);
    if (!(tickMs > 0)) throw new Error(`ambient ${id}: tickMs must be above 0`);
    let n = Number.NaN, st: S | undefined;
    const fns = new Set<(state: S, tick: number) => void>();
    const tickNow = () => Math.floor(this.clock() / tickMs);
    const stateAt = (tick: number): S => {
      if (tick !== n) {
        let rng: Rng | undefined;
        st = o.at(tick, { tick, dt: tickMs / 1000, owner: `ambient/${id}`, random: () => (rng ??= new Rng(fnv1a(`${this.o.world ?? ''}:${this.o.app.id}|ambient/${id}|${tick}`))).float(), config: config(tick * tickMs) });
        n = tick;
      }
      return st as S;
    };
    const entry = {
      frame: () => {
        if (!fns.size) return;
        const t = tickNow();
        if (t === n) return;
        const s = stateAt(t);
        for (const fn of [...fns]) fn(s, t);
      },
    };
    this.ambients.set(id, entry);
    return {
      id,
      get state() {
        return stateAt(tickNow());
      },
      get tick() {
        return tickNow();
      },
      onState: (fn) => (fns.add(fn), () => fns.delete(fn)),
      close: () => {
        if (this.ambients.get(id) === entry) this.ambients.delete(id);
      },
    };
  }

  shared<S, A = unknown>(id: string, options?: WorldSharedOptions<S, A>): WorldShared<S, A> {
    const o = options ?? (this.kindOf(id) as WorldSharedOptions<S, A> | undefined);
    if (!o) throw new Error(`shared ${id}: give its rules, or declare '${id.split(':')[0]}' in \`things\` (\`shared\`)`);
    if (o.importance === 'ambient') throw new Error(`shared ${id}: an ambient thing has no committee (use world.ambient)`);
    this.sharedAsked.get(id)?.stop();
    const fns = new Set<(state: S, tick: number, confirmed: boolean) => void>();
    const me = this.me;
    // It is of the place it is in: the open world's boss is not the one of a room. Going to another
    // place starts that one's (this player joins its committee, or follows it).
    let at = this.startShared(id, o, fns);
    const asked = {
      start: () => void (at = this.startShared(id, o, fns)),
      stop: () => this.stopShared(at.wire, at.entry),
    };
    this.sharedAsked.set(id, asked);
    const mine = () => at.c.keeping || !at.entry.seen;
    // Outside the committee: what it shows, run on from the newest state it got (or that state).
    const shown = () => (at.entry.shown?.d === at.entry.seen ? at.entry.shown : undefined);
    return {
      id,
      get state() {
        return (mine() ? at.c.view : (shown()?.s ?? at.entry.seen!.s)) as S;
      },
      get tick() {
        return mine() ? at.c.viewAt : (shown()?.n ?? at.entry.seen!.n);
      },
      get confirmed() {
        return mine() ? at.c.confirmed : at.entry.seen!.c;
      },
      get predicted() {
        return mine() ? at.c.predicted : at.entry.seen!.b !== undefined || (shown()?.n ?? -Infinity) > at.entry.seen!.n;
      },
      get newest() {
        return mine() ? at.c.at : (at.entry.seen!.b ?? at.entry.seen!.n);
      },
      get provisional() {
        const m = mine();
        return (m ? !at.c.awake : at.entry.seen!.w === 0) || (m ? at.c.members : at.entry.seen!.m).length < at.ideal();
      },
      get leader() {
        return at.c.leader;
      },
      get members() {
        return at.c.members;
      },
      act: (name, data) => (at.crowd ? at.crowd.act(name, data) : at.c.act({ name, data })),
      attempt: (name, data) => (at.crowd ? at.crowd.attempt(name, data) : at.c.attempt({ name, data })),
      add: (amount) => (at.crowd ? at.crowd.add(amount) : at.c.add(amount)),
      get depth() {
        return at.crowd ? at.crowd.trees.depth : at.c.members.includes(me) ? 0 : 1;
      },
      map: () => (at.crowd && at.map ? cellsOf(at.crowd.trees.census, at.map) : undefined),
      onState: (fn) => (fns.add(fn), () => fns.delete(fn)),
      close: () => {
        if (this.sharedAsked.get(id) !== asked) return;
        this.sharedAsked.delete(id);
        asked.stop();
      },
    };
  }

  turns<S, M>(id: string, kind = this.declared(id) as TurnsKind<S, M> | undefined): WorldTurns<S, M> {
    if (!kind?.open) throw new Error(`turns ${id}: give its kind, or declare '${id.split(':')[0]}' in \`things\` with \`turns\``);
    const config = this.settings();
    return kind.open(this.shared(id, kind.spec), this.me, () => (typeof config === 'function' ? config(this.clock()) : config));
  }

  get channel(): RoomChannel | null {
    return this.big ? null : this.seated;
  }

  /** The shared things of the place left stop here (its other players go on with them). */
  private stopSharedThings(): void {
    for (const a of this.sharedAsked.values()) a.stop();
  }

  /** Those of the place this player is in now start. */
  private startSharedThings(): void {
    for (const a of this.sharedAsked.values()) a.start();
  }

  private stopShared(wire: string, e: SharedEntry): void {
    if (this.sharedThings.get(wire) !== e || e.over) return;
    // Its committee is told: it goes on at once.
    if (!e.crowd) e.c.leave();
    if (e.crowd) {
      e.crowd.leave();
      const name = `m2p.sh:${wire}`;
      if (this.topics.get(name) === (e.crowd.trees as unknown as Topic<unknown, TopicValue>)) this.topics.delete(name);
      this.holdTopicLinks();
    }
    // What it gave a moment ago is still signed and sent to the hub.
    if ([...e.gifts.values()].some((r) => !r.done)) e.over = { at: this.clock(), giftsOf: this.giftsOf };
    else this.sharedThings.delete(wire);
  }

  /** The rules of a thing by its id, if its kind is declared in `things`. */
  private declared(id: string): SharedKind | undefined {
    const name = id.split(':', 1)[0]!, kind = Object.hasOwn(this.o.things, name) ? this.o.things[name] : undefined;
    return kind?.kind === 'shared' ? kind : undefined;
  }

  private kindOf(id: string): WorldSharedOptions<unknown, unknown> | undefined {
    return this.declared(id)?.spec;
  }

  /** What a committee, and whoever watches one from outside, runs a thing by. */
  private rulesOf<S, A>(id: string, wire: string, o: WorldSharedOptions<S, A>, sleep: WorldSharedOptions<S, A>['sleep']) {
    const at = sleep && { space: sleep.space ?? 'sleep', key: this.sleepsAt(id), sv: sleep.version ?? 1 };
    return {
      me: this.me, id: wire, tickMs: o.tickMs ?? 100, spec: { spawn: (_, ctx) => o.spawn(id, ctx), step: o.step } satisfies CommitteeSpec<S, A>,
      ...(o.gives ? { gives: o.gives as (before: unknown, after: unknown, tick: number) => readonly Gift[] } : {}),
      // What it slept with, read from the hub when a committee starts from spawn.
      ...(sleep && at ? { slept: () => this.slept(this.sharedThings.get(wire)?.sleep ?? at), wake: (kept: unknown, ms: number) => this.woken(kept, ms, sleep) } : {}),
      ...(o.fair ? { fair: o.fair } : {}),
      engine: engineMark(),
      config: this.settings(),
      onError: (what: string, error: unknown) => this.say(`${id}|${what}`, `\`${what}\` of '${id}' failed${what === 'step' ? ' (it gives a new state, plain JSON, and never changes the one it gets)' : ''}; the thing goes on without it:`, error),
      ...this.signing(),
      now: this.clock,
    };
  }

  private sleepsAt(id: string): string {
    return sleepKey(`${this.o.world ?? ''}.${this.o.app.id}.${id}`);
  }

  /** The name the hub keeps a thing's gifts by: its place (`game/room or world/match`) and its id. (Each world of the game has its own chests, the same in every version of the game.) */
  private thingOf(place: string, id: string): string {
    return thingName(`${this.o.world ? `${this.o.world}/` : ''}${place}|${id}`);
  }

  /** A thing of others, watched from outside: only what this game has, where it says it is. */
  private watch(id: string, place: string, wire: string, members: () => readonly string[]): ReturnType<ConstructorParameters<typeof Watches>[0]['open']> {
    const o = this.kindOf(id), [game, where, match, more] = place.split('/');
    const world = where === 'world' && match === 'world';
    if (!o?.gives || more !== undefined || game !== this.o.app.id || !match || !(world || /^[0-9a-f]{16}$/.test(where ?? ''))) return undefined;
    if (wire !== `${id}@${world ? '' : `${where}/`}${this.o.app.version}`) return undefined;
    const trees = `m2p.sh:${wire}`;
    const c = new Committee<unknown, unknown>({
      ...this.rulesOf(id, wire, o, world ? o.sleep : undefined), audit: true, size: 5,
      candidates: () => members().map((p) => ({ id: p })),
      links: { send: (p, m, x) => this.links.send(p, { t: WITNESS, k: 'c', i: wire, m }, x) },
      // (With a crowd, what players do is signed as its trees sign it.)
      ...(o.crowd ? { totalsAs: trees, actsAs: `${trees}/o` } : {}),
    });
    const spawned = hashState(c.state);
    return { c, thing: this.thingOf(place, id), fresh: (s) => (o.fresh ? o.fresh(s) === true : hashState(s) === spawned) };
  }

  /** At each member of a thing that gives something: who watches it, under the name of its match now. */
  private watchedTick(wire: string, e: SharedEntry): void {
    if (!e.valued || !e.c.keeping) return void (e.watched = undefined);
    const thing = this.thingOf(this.giftsOf, e.id);
    if (e.watched?.thing !== thing)
      e.watched = {
        thing,
        w: new Watched({
          wire, id: e.id, place: this.giftsOf, thing, me: this.me, hubKey: this.hubKey, now: this.clock,
          send: (to, m) => this.links.send(to, m, { reliable: true }),
          ask: (t) => this.hub.drawWitnesses(`m:${this.o.world ? `${this.o.world}:` : ''}${this.o.app.id}`.slice(0, 64), t),
        }),
      };
    // (Only of a kind every player knows: nobody else could run it.)
    if (this.kindOf(e.id)) e.watched.w.tick(e.c.isLeader, e.c.members);
  }

  /** A shared thing in this place: its committee (and trees), its messages under the place's own id. */
  private startShared<S, A>(id: string, o: WorldSharedOptions<S, A>, fns: Set<(state: S, tick: number, confirmed: boolean) => void>) {
    // (Of this version of the game: another's step gives another state, and neither would be lying.)
    const wire = `${id}@${this.room ? `${this.room.id}/` : ''}${this.o.app.version}`;
    // (A room's things end with it: none sleeps.)
    const sleep = this.room ? undefined : o.sleep;
    const tickMs = o.tickMs ?? 100;
    // Who may keep it: this player (if it may) and those here (the room's players, or those it
    // sees, and the members it is linked with); a phone counts less (each says what it is once
    // linked, so all choose the same ones). In the open world, also those its neighbours see near
    // it (the crowd): in a packed crowd those that may keep it are seldom among one's nearest few,
    // and a committee that lost a member must find another (it links with them when it takes them).
    // (One that plays another version has its own.)
    // (Spectators watch: they neither keep it nor do anything to it.)
    const may = (p: string) => !this.otherVersions.has(p) && this.seated?.as(p) !== 'spectator' && (o.keep?.(p) ?? true);
    // In a room, only its players act on it (in a big one, some never link with this player, which cannot tell).
    const acts = (p: string) => !this.room || !this.seated || this.seated.as(p) === 'player' || (this.big && this.seated.as(p) === undefined);
    const candidates = () => {
      const weight = (p: string) => ((this.links.carries?.(p) ?? (p !== this.me || canCarry())) ? 1 : PHONE_WEIGHT);
      const out: { id: string; weight: number; far?: boolean }[] = may(this.me) ? [{ id: this.me, weight: weight(this.me) }] : [];
      const here = new Set(this.players);
      const linked = new Set(this.links.peers);
      for (const p of this.sharedThings.get(wire)?.c.members ?? []) if (p !== this.me && linked.has(p)) here.add(p);
      for (const p of here) if (may(p)) out.push({ id: p, weight: weight(p) });
      if (this.byAreas) {
        const now = this.clock();
        for (const [p, c] of this.crowdSeen) if (now - c.at <= CROWD_KEEP && !here.has(p) && p !== this.me && may(p)) out.push({ id: p, weight: weight(p), far: true });
      }
      return out;
    };
    // As many as its importance asks for: in a room, of its players (all known); in the open world,
    // as many as it asks for, waited for a while (then it starts with those it sees, provisional).
    const size = () => o.size ?? committeeSize({ importance: o.importance ?? 'normal', cheaters: 0.1, candidates: this.room ? candidates().length : Infinity });
    // How far a member is from the players near it: the mean round trip on the Netmap to some of
    // them (this one, those it sees, the crowd its neighbours see), with its claimed place checked
    // against the round trip this player measured to it (one that claims to be nearer is not taken).
    const latency = (m: string): number | undefined => {
      const placeOf = this.links.placeOf!;
      const place = placeOf(m);
      if (!place) return undefined;
      const mine = placeOf(this.me), rtt = m === this.me ? undefined : this.links.rttOf?.(m);
      if (mine && rtt !== undefined && rtt > 1.5 * estimate(mine, place) + 30) return Infinity;
      let sum = 0, n = 0;
      for (const p of new Set([this.me, ...this.players, ...this.crowdSeen.keys()])) {
        if (n >= 32) break;
        const at = p === m ? undefined : placeOf(p);
        if (!at) continue;
        sum += estimate(place, at);
        n++;
      }
      return n ? sum / n : undefined;
    };
    // How many it asks for whoever is here: with fewer, it is provisional (what it gives of value waits).
    const ideal = () => o.size ?? committeeSize({ importance: o.importance ?? 'normal', cheaters: 0.1, candidates: Infinity });
    const common = {
      ...this.rulesOf(id, wire, o, sleep), candidates, size, ideal, may, acts,
      // Whoever watches it for what it gives gets each tick too.
      auditors: () => this.sharedThings.get(wire)?.watched?.w.witnesses ?? [],
      // (Places come rounded to `grain`, and are shown a moment late.)
      ...(o.near ? { near: o.near, nearSlack: 2 * this.grain } : {}),
      ...(o.predict ? { predict: o.predict } : {}),
      ...(o.lead ? { lead: o.lead as (state: unknown) => string | null | undefined } : {}),
      // How much earlier than it came an action may say it was made: half its actor's round trip and a little.
      ...(this.links.rttOf ? { rttOf: (p: string) => this.links.rttOf!(p) } : {}),
      ...(this.links.sameNetwork ? { sameNetwork: (m: string) => this.links.sameNetwork!(m) } : {}),
      // A leader most of its committee found at fault: replaced by them. What an honest one hardly does is told to the hub too, which takes it as a hint, not as proof.
      onFault: (leader: string, term: number, n: number, what: Fault) => {
        if (what === 'engine') this.say(`${id}|engine`, `the step of '${id}' gives another state in another browser: use whole numbers, or \`dmath\` instead of \`Math.sin\`, \`cos\`, \`atan2\`, \`exp\`, \`pow\`… (its leader was replaced; nobody is taken for a cheat)`);
        else if (FAULTS[what]) void this.hub.report(leader, 'fault', `shared ${id.slice(0, 64)}: term ${term}, tick ${n}: ${FAULTS[what]}`).catch(() => {});
      },
      ...(this.links.placeOf ? { latency } : {}),
      // In the open world a newcomer waits to see those near it before it may start a committee.
      ...(this.room ? {} : { waitMs: 4000 }),
    };
    const links = this.links;
    // (To a witness, which is no player of this place, in an envelope of its own.)
    const send = (p: string, m: unknown, x?: { reliable?: boolean }) => (this.sharedThings.get(wire)?.watched?.w.has(p) ? links.send(p, { t: WITNESS, k: 'c', i: wire, m }, x) : links.send(p, m, x));
    const crowdOf = typeof o.crowd === 'object' ? o.crowd : o.crowd ? {} : undefined;
    const crowd = crowdOf
      ? new SharedCrowd<S, A>({
          ...common,
          links: {
            send,
            // Opened at once to ask for a place; kept and let go with the other trees' (`holdTopicLinks`).
            connect: (p) => (links.hold ? links.hold(p) : links.connect(p)),
            get peers() {
              return links.peers;
            },
          },
          fanout: crowdOf.fanout ?? (canCarry() ? 8 : 2),
          checks: crowdOf.checks ?? (canCarry() ? 1000 : 200),
          ...(crowdOf.map ? { cell: () => this.cellOf(crowdOf.map!) } : {}),
          ...(this.links.placeOf ? { distance: this.distanceOf } : {}),
        })
      : undefined;
    const follow = crowd ? crowd.following : new Following(tickMs);
    const proof = () => {
      const m = entry.roots?.current?.proof;
      return m && [m];
    };
    const c = crowd ? crowd.committee : new Committee<S, A>({ ...common, shown: () => follow.last, proof, links: { send } });
    // (Here again a moment after leaving: what it gave then is still to be signed and sent.)
    const gifts = this.sharedThings.get(wire)?.gifts ?? new Map<string, GiftReceipt>();
    const entry: SharedEntry = { id, c: c as unknown as Committee<unknown, unknown>, follow, sentAt: -Infinity, tickMs, fns: fns as unknown as SharedEntry['fns'], gifts, ...(crowd ? { crowd: crowd as unknown as SharedCrowd<unknown, unknown> } : {}) };
    // Outside its committee (without a crowd, whose trees check them): followed by the leader's mandates.
    // (A member hears its leader in its committee.)
    if (!crowd) entry.roots = new MandateRoots(wire, common.verify, () => Math.min(this.clock() - (entry.rootAt ?? -Infinity), c.silent), this.clock, ROOTS_QUIET_MS);
    const roots = entry.roots;
    if (roots) {
      let passed = '';
      // Its own committee's while it is in it (out of it, it goes on from there).
      c.onMandate((m) => {
        if (!c.members.includes(this.me) && !m.g) return;
        const r = roots.take(c.mandates), cur = roots.current;
        if (r !== 'root' && r !== 'kept' && (cur?.root !== m.l || cur.run !== m.term)) roots.reset(c.mandates);
        // It led, and gave way to another committee's leader: those following it are shown that one, with what this one signed.
        if (m.l === passed || !m.g?.some((h) => h.from === this.me)) return;
        passed = m.l;
        for (const p of new Set([...this.players, ...(entry.sentTo?.keys() ?? [])])) if (!c.members.includes(p)) this.links.send(p, { t: SHARED_MD, i: wire, md: [m] }, { reliable: true });
      });
      c.onGiveWay((h) => roots.gaveWay(h));
      // Whom it follows now, known at once to its part in the committee too (it may be one of that one's members already).
      roots.onRoot(() => {
        const m = roots.current?.proof;
        if (m) c.observe(m.term, m.r?.m ?? m.m);
        entry.rootSince = this.clock();
      });
      // Another committee for the same thing (two that started apart, neither seeing the other): the leader this player follows judges it.
      roots.onRival((m) => {
        const l = c.leader;
        if (l === this.me || c.members.includes(this.me)) c.met([m]);
        else if (l) this.links.send(l, { t: COMMITTEE_TAG, i: wire, k: 'r', md: [m] }, { reliable: true });
      });
    }
    if (sleep) entry.sleep = { space: sleep.space ?? 'sleep', key: this.sleepsAt(id), sv: sleep.version ?? 1, at: -Infinity, acted: 0 };
    // What a confirmed tick gave: a receipt this member signs (unless it gets it), to the leader, which sends it to the hub.
    if (o.gives) {
      entry.valued = true;
      c.onGift((g) => this.gave(wire, entry, g));
    }
    this.sharedThings.set(wire, entry);
    if (crowd) {
      // Its state down the trees: what a player outside its committee shows.
      crowd.onDown((d) => {
        entry.seen = d;
        this.followed(entry);
      });
      this.topics.set(`m2p.sh:${wire}`, crowd.trees as unknown as Topic<unknown, TopicValue>);
    }
    // In the committee: what it shows, ticks and (while the leader's are late) predictions. Going in or
    // out of it, the screen goes on from the last it showed.
    c.onView((st, n, predicted) => {
      if (entry.over || !c.keeping) return;
      entry.seen = { term: c.currentTerm, n: c.at, s: c.state, c: c.confirmed, m: [...c.members], z: c.origin, ...(c.awake ? {} : { w: 0 as const }) };
      entry.shown = { d: entry.seen, n, s: st };
      entry.kept = entry.shown; // (what it goes on from, if it is taken out before the next frame)
      for (const fn of [...fns]) fn(st, n, !predicted && n <= c.confirmed);
    });
    return { wire, entry, c, crowd, ideal, map: crowdOf?.map };
  }

  /** The committees tick; a leader sends each new state to the players here that are not in its committee. */
  private tickShared(): void {
    const now = this.clock();
    if (this.byAreas) this.tellWho(now);
    for (const [id, e] of this.sharedThings) {
      // Left for another place: only what it gave is still signed and sent, a minute at most.
      if (e.over) {
        this.giftsTick(id, e, now);
        if (now - e.over.at > 60_000 || ![...e.gifts.values()].some((r) => !r.done)) this.sharedThings.delete(id);
        continue;
      }
      // Outside the committee: what it shows runs on while the leader's states are late.
      this.followed(e);
      if (this.byAreas && !e.crowd && !e.c.keeping) this.overdue(id, e, now);
      if (e.valued) this.watchedTick(id, e);
      if (e.gifts.size) this.giftsTick(id, e, now);
      // Kept on the hub while nobody keeps it: its leader keeps it there each time it settles.
      if (e.sleep && e.c.isLeader) this.keepAsleep(id, e, now);
      // Followed by a crowd: its leader sends each state down the trees.
      if (e.crowd) {
        e.crowd.tick();
        continue;
      }
      e.c.tick();
      // The leader sends each state; its substitute, while the leader's ticks are late, what it predicts.
      const lead = e.c.isLeader, sub = !lead && e.c.substitute === this.me && e.c.late && e.c.predicted;
      if ((!lead && !sub) || now - e.sentAt < e.tickMs) continue;
      e.sentAt = now;
      // Those in sight, and those that asked. To each: what changed since the last it got, at once (and
      // twice more, a tick and three ticks later: what is lost on the way would not be seen until the
      // next); while nothing does (a chest nobody opens), once a second.
      const to = (e.sentTo ??= new Map<string, Follower>()), due: [string, Follower][] = [];
      for (const p of this.players) (to.get(p) ?? to.set(p, follower(now)).get(p)!).seen = now;
      for (const [p, x] of to) {
        if (now - x.seen > FOLLOW_KEEP_MS) to.delete(p);
        else if (!e.c.members.includes(p) && (sub || e.c.changedAt > x.n || (x.again && now - x.at > (x.again > 1 ? 0 : 2.5) * e.tickMs) || now - x.at >= QUIET_SEND_MS)) due.push([p, x]);
      }
      if (!due.length) continue;
      if (due.length > FOLLOW_TICK) due.sort(([, x], [, y]) => x.at - y.at).splice(FOLLOW_TICK);
      if (to.size > FOLLOW_MANY) this.say(`${e.id}|many`, `'${e.id}' is followed by ${to.size} players, each sent its state one by one: declare it with \`crowd: true\``);
      const msg = { t: SHARED, i: id, term: e.c.currentTerm, m: e.c.members, n: e.c.viewAt, s: e.c.view, c: e.c.confirmed, z: e.c.origin, ...(sub ? { b: e.c.at } : {}), ...(e.c.awake ? {} : { w: 0 }) };
      const term = e.c.currentTerm, roster = e.c.mandate?.r?.n;
      for (const [p, x] of due) {
        x.again = e.c.changedAt > x.n ? 2 : Math.max(0, x.again - 1);
        x.n = e.c.viewAt;
        x.at = now;
        // With the leader's state, how each one's attempts went (its own only). And its mandates, with
        // its first few states of a term, twice when its committee changes, or when asked: nobody
        // follows a leader, or takes what a substitute predicts, without them.
        const tr = lead ? e.c.triedBy(p) : undefined;
        const was = e.mdTo?.get(p), shown = was?.term === term ? (was.r === roster ? was.n : Math.min(was.n, MD_SENDS - 2)) : 0;
        const md = shown < MD_SENDS;
        if (md) {
          const told = (e.mdTo ??= new Map());
          told.set(p, { term, r: roster, n: shown + 1 });
          if (told.size > 256) told.delete(told.keys().next().value!);
        }
        this.links.send(p, { ...msg, ...(tr && tr.tried.length ? { o: tr.tried, os: tr.since } : {}), ...(md ? { md: e.c.mandates.slice(-2) } : {}), ...(x.seen < now ? { f: 1 } : {}) }, { reliable: false, key: `s:${id}` });
      }
    }
  }

  /** A shared thing's state from its leader (or predicted by its substitute): what a player outside its committee shows. */
  private sharedIn(from: string, msg: Record<string, unknown>): void {
    const e = this.sharedThings.get(msg.i as string);
    const term = msg.term, n = msg.n, c = msg.c, m = msg.m, b = msg.b, z = msg.z;
    if (!e || e.over || typeof term !== 'number' || typeof n !== 'number' || typeof c !== 'number' || !Array.isArray(m) || m.length > 16 || (b !== undefined && typeof b !== 'number')) return;
    if (z !== undefined && (typeof z !== 'number' || !Number.isFinite(z))) return;
    const members = m.filter((x): x is string => typeof x === 'string');
    // A leader's state (from the leader it names); a prediction from the substitute it names.
    if (members[0] !== from && (b === undefined || members[1] !== from)) return;
    // Only from the leader its mandates show (signed by most of the committee before it), or that
    // leader's substitute: one that just says it leads is not followed, and is asked for them.
    if (e.roots) {
      if (Array.isArray(msg.md) && msg.md.length <= 8) e.roots.take(msg.md);
      const cur = e.roots.current;
      if (!cur || cur.run !== term || cur.root !== members[0] || (b !== undefined && !(cur.proof.r?.m ?? cur.proof.m).includes(from))) {
        const now = this.clock();
        if (now - (e.mdAskedAt ?? -Infinity) >= 1000 && (!cur || term >= cur.run)) {
          e.mdAskedAt = now;
          this.links.send(from, { t: SHARED_MD, i: msg.i }, { reliable: true });
          // Another committee's leader: shown the one this player follows, so that the two become one.
          if (cur && b === undefined && cur.root !== from) this.links.send(from, { t: COMMITTEE_TAG, i: msg.i, k: 'r', md: [cur.proof] }, { reliable: true });
        }
        return;
      }
      // (What its substitute predicts is not word from it.)
      if (b === undefined) {
        const at = this.clock();
        if (e.rootWas === cur.root && e.rootAt !== undefined) e.every = ((e.every ?? at - e.rootAt) + at - e.rootAt) / 2;
        e.rootAt = at;
        e.rootWas = cur.root;
      }
      // Its leader does not see this player (a crowded place): it goes on sending to those that ask.
      if (msg.f === 1) this.followOn(msg.i as string, e);
    }
    const d: SharedDown = { term, n, s: msg.s, c, m: members, ...(b !== undefined ? { b } : {}), ...(z !== undefined ? { z } : {}), ...(msg.w === 0 ? { w: 0 as const } : {}) };
    // How this player's attempts went (from the leader, with its state).
    if (b === undefined && z !== undefined) e.c.heard(triedOf(msg.o), typeof msg.os === 'number' ? msg.os : n, c, z);
    if (!e.follow.take(d, from, members[0] ?? null, members[1] ?? null, this.clock())) return;
    e.seen = e.follow.shown;
    if (b === undefined) e.c.observe(term, members);
    this.followed(e);
  }

  /** The committee of a thing this player follows from outside: as its mandates show it. */
  private keepersOf(e: SharedEntry): readonly string[] {
    const p = e.roots?.current?.proof;
    return p ? (p.r?.m ?? p.m) : e.c.members;
  }

  /**
   * Whom this player tells who keeps each thing: those in sight. In a big room, also its area
   * neighbours, however far: they join everybody in it, so that a room of few, spread out, has one
   * committee for each thing and not one for each group that sees no other.
   */
  private around(): readonly string[] {
    if (!this.big) return this.players;
    return [...new Set([...this.players, ...this.areas.neighbours.filter((p) => this.seated?.players.has(p))])];
  }

  /** Who keeps each thing here, to one of those around (`SHARED_WHO`). */
  private tellWho(now: number): void {
    if (now - this.whoAt < WHO_NEWS_MS) return;
    const all = now - this.whoAllAt >= WHO_MS, d: [string, string?][] = [];
    for (const [id, e] of this.sharedThings) {
      if (e.over || !e.roots || d.length >= WHO_MOST) continue;
      const l = e.roots.current?.root;
      if (!e.who || e.who.l !== l) e.who = { l, since: now };
      if (all || now - e.who.since < (l ? WHO_NEWS_FOR_MS : WHO_NONE_FOR_MS)) d.push(l ? [id, l.slice(0, 16)] : [id]);
    }
    this.whoAt = now;
    if (all) this.whoAllAt = now;
    const near = this.around(), to = near[this.whoTurn++ % near.length];
    if (to && d.length) this.links.send(to, { t: SHARED_WHO, d }, { reliable: false, key: SHARED_WHO });
  }

  /** What another player says of who keeps each thing: where this one knows another leader, it shows it, and is shown the other. */
  private whoIn(from: string, d: unknown): void {
    if (!Array.isArray(d)) return;
    for (const x of d.slice(0, WHO_MOST)) {
      const e = Array.isArray(x) ? this.sharedThings.get(x[0] as string) : undefined, cur = e?.roots?.current;
      if (!e || e.over || !e.roots) continue;
      if (cur ? cur.root.slice(0, 16) !== x[1] : x[1] !== undefined) this.links.send(from, { t: SHARED_MD, i: x[0], q: x[1] === undefined ? 0 : 1, md: cur ? [cur.proof] : [] }, { reliable: true });
    }
  }

  /**
   * Outside a committee, in the open world: its leader's states do not come. Nothing yet, or for
   * longer than a quiet one takes: it may not see this player, and is asked for them (`followOn`).
   * Late for how often they come, or its link closed: it may have gone with those that would tell,
   * and three of those in sight are asked who keeps it now (one that knows of another shows it).
   */
  private overdue(wire: string, e: SharedEntry, now: number): void {
    const l = this.keepersOf(e)[0];
    if (l === undefined) return;
    const heard = e.rootWas === l ? (e.rootAt ?? -Infinity) : -Infinity;
    if (now - Math.max(heard, e.followAt?.get(l) ?? -Infinity) > 1.5 * QUIET_SEND_MS) this.followOn(wire, e);
    const late = Math.min(1.5 * QUIET_SEND_MS, Math.max(5 * e.tickMs, 3 * (e.every ?? 0)));
    if (now - Math.max(heard, e.rootSince ?? -Infinity) <= late || now - (e.aroundAt ?? -Infinity) < WHO_NEWS_MS) return;
    e.aroundAt = now;
    const near = this.around(), root = e.roots?.current?.root.slice(0, 16);
    for (let i = 0; i < Math.min(3, near.length); i++) this.links.send(near[this.whoTurn++ % near.length]!, { t: SHARED_WHO, d: [root === undefined ? [wire] : [wire, root]] }, { reliable: false });
  }

  /** Asks a thing's leader for its states, and its substitute for what it predicts, once a second at most: they send them for a while to whoever does. */
  private followOn(wire: string, e: SharedEntry): void {
    const now = this.clock();
    const asked = (e.followAt ??= new Map<string, number>());
    // (Its link with one of them may be opening: that one is asked as soon as it is.)
    for (const p of this.keepersOf(e).slice(0, 2)) if (p !== this.me && now - (asked.get(p) ?? -Infinity) >= FOLLOW_ASK_MS && this.links.send(p, { t: SHARED_MD, i: wire, f: 1 }, { reliable: true })) {
      if (asked.size >= 8) asked.clear();
      asked.set(p, now);
    }
  }

  /** A gift of a confirmed tick: its receipt, signed here unless this player gets it, to the leader (or counted, at the leader). */
  private gave(id: string, e: SharedEntry, g: Gift): void {
    const receipt = giftReceipt(this.thingOf(e.over?.giftsOf ?? this.giftsOf, e.id), g);
    if (!receipt) return;
    const rid = receiptId(receipt);
    const had = e.gifts.get(rid);
    // Those that must sign: the committee but the one that gets it (nine at most, as the hub takes).
    const members = e.c.members.filter((m) => m !== g.player).slice(0, 9);
    const r: GiftReceipt = had ?? { receipt, members, sigs: new Map(), at: this.clock(), done: false, sending: false, triedAt: -Infinity };
    if (!had) e.gifts.set(rid, r);
    else if (!had.receipt.kind) Object.assign(had, { receipt, members });
    // Signatures that came before this one knew of it are checked now.
    for (const [m, sig] of [...r.sigs]) if (!r.members.includes(m) || !verifyValue(m, receipt, sig)) r.sigs.delete(m);
    if (this.me !== g.player && r.members.includes(this.me)) r.sigs.set(this.me, signReceipt(this.secret, this.me, receipt).sig);
    this.giftSend(id, e, rid, r);
  }

  /** A receipt's signature here to the leader; at the leader, sent to the hub once most of those that must sign did. */
  private giftSend(id: string, e: SharedEntry, rid: string, r: GiftReceipt): void {
    if (r.done) return;
    if (!e.c.isLeader) {
      const mine = r.sigs.get(this.me), l = e.c.leader;
      if (mine && l && l !== this.me) this.links.send(l, { t: GIFT, i: id, k: 's', r: rid, s: mine }, { reliable: true });
      return;
    }
    if (r.sending || r.sigs.size < Math.floor(r.members.length / 2) + 1) return;
    // A witness that knows the thing's state is about to sign it too.
    if (e.watched?.w.waits(rid, r.receipt, r.at)) return;
    const witness = e.watched?.w.of(rid, r.receipt);
    r.sending = true;
    r.triedAt = this.clock();
    const signatures = [...r.sigs].map(([node, sig]) => ({ node, sig }));
    void this.hub.submitReceipts([{ receipt: r.receipt, signatures, members: r.members, ...(witness ? { witness } : {}) }]).then(
      ({ results }) => {
        if (results[0]?.status === 'rejected') this.say(`${e.id}|refused`, `the hub did not take something '${e.id}' gave: fewer than two others signed it (and no witness), more than a player may get an hour (\`committeeValuePerHour\`), for a guest, given already, or a score on a board that is not in \`committeeBoards\``);
        // The hub has it (kept, waiting for an audit, or refused): its members stop sending it.
        r.done = true;
        for (const m of r.members) if (m !== this.me) this.links.send(m, { t: GIFT, i: id, k: 'd', r: [rid] }, { reliable: true });
      },
      () => void (r.sending = false), // tried again in a while
    );
  }

  /**
   * What a thing slept with (`sleep`), read from the hub by each member of a committee that starts
   * from spawn (it rejects while the hub does not answer: it is asked again).
   */
  private async slept(s: Pick<NonNullable<SharedEntry['sleep']>, 'space' | 'key' | 'sv' | 'version' | 'newer' | 'kept' | 'renew'>): Promise<{ v: number; at: number; s: unknown; c?: unknown } | undefined> {
    const r = await this.hub.sharedGet(s.space, s.key);
    s.version = r.version;
    const d = r.data as Partial<SleepData> | null;
    if (!r.version || !d || typeof d !== 'object' || typeof d.at !== 'number' || !Number.isFinite(d.at)) return undefined;
    // Kept by a newer version of the game: not woken here, nor written over.
    s.newer = typeof d.sv === 'number' && d.sv > s.sv;
    s.kept = hashValue([d.s, d.c ?? null]);
    s.renew = this.clock() - d.at > SLEEP_RENEW_MS;
    return { v: r.version, at: d.at, s: d, ...(d.c ? { c: d.c } : {}) };
  }

  /** What it slept with, woken (the same on every member): undefined if kept with another version, or no longer valid. */
  private woken<S>(kept: unknown, ms: number, o: NonNullable<WorldSharedOptions<S, unknown>['sleep']>): S | undefined {
    const d = kept as Partial<SleepData> | null;
    if (!d || typeof d !== 'object' || d.sv !== (o.version ?? 1) || !('s' in d)) return undefined;
    const s = structuredClone(d.s) as S;
    return o.wake ? o.wake(s, ms) : s;
  }

  /** What a thing keeps on the hub now, the same on every member at the same tick. */
  private sleepData(e: SharedEntry, at: number): SleepData {
    const c = e.c.counts(SLEEP_BYTES - JSON.stringify(e.c.state ?? null).length);
    return { s: e.c.state, sv: e.sleep!.sv, at, ...(c ? { c } : {}) };
  }

  /** What the committee signs to keep a thing on the hub: as the hub checks it (`committeeSpaces`). */
  private sleepValue(s: NonNullable<SharedEntry['sleep']>, version: number, data: SleepData) {
    return { t: 'm2p.shared', space: s.space, key: s.key, version, data };
  }

  /**
   * At the leader, once the committee decided whether it woke: a thing players did something to
   * since it was kept, with two members at least, has its state signed by them and kept on the hub;
   * once they stopped a while, or every half a minute while they go on. What time alone does to it
   * is never kept: `wake` gives it again.
   */
  private keepAsleep(id: string, e: SharedEntry, now: number): void {
    const s = e.sleep!, c = e.c;
    if (s.asking) {
      if (s.asking.sent || now - s.asking.at <= 3000) return;
      s.asking = undefined;
    }
    if (s.newer || !c.awake || c.members.length < 2 || (c.actedAt <= s.acted && !s.renew)) return;
    // Since when players did what is not kept yet: kept once they stop a while, or after a while if they go on.
    s.dirty ??= now;
    if (now - s.at < SLEEP_EVERY_MS || ((c.at - c.actedAt) * e.tickMs < SLEEP_QUIET_MS && now - s.dirty < SLEEP_BUSY_MS)) return;
    s.at = now;
    // Its version there first (this one leads a committee that did not start from spawn).
    if (s.version === undefined) {
      void this.hub.sharedGet(s.space, s.key).then((r) => {
        s.version ??= r.version;
        const d = r.data as Partial<SleepData> | null;
        if (!d || typeof d !== 'object' || !('s' in d)) return;
        s.newer = typeof d.sv === 'number' && d.sv > s.sv;
        s.kept ??= hashValue([d.s, d.c ?? null]);
        // (Long there: kept again, though this one was given the thing awake and never read when.)
        s.renew = typeof d.at === 'number' && this.clock() - d.at > SLEEP_RENEW_MS;
      }, () => {});
      return;
    }
    const data = this.sleepData(e, now);
    const h = hashValue([data.s, data.c ?? null]);
    if (h === s.kept && !s.renew) {
      s.acted = c.actedAt;
      s.dirty = undefined;
      return;
    }
    s.asking = { v: s.version, h, at: now, n: c.actedAt, data, sigs: new Map([[this.me, signValue(this.secret, this.sleepValue(s, s.version, data))]]) };
    for (const m of c.members) if (m !== this.me) this.links.send(m, { t: SLEEP, i: id, k: 'p', v: s.version, h, at: now }, { reliable: true });
  }

  /**
   * A member asked by its leader to sign what a thing settled with (the same state here), and the
   * leader getting the signatures: once most of the committee (two at least) signed, kept on the hub.
   */
  private sleepIn(from: string, m: Record<string, unknown>): void {
    const e = this.sharedThings.get(m.i as string);
    const s = e?.sleep;
    if (!e || !s || typeof m.v !== 'number' || typeof m.h !== 'string') return;
    if (m.k === 'p') {
      // The same state here, kept at about this time (it is how long it slept when it wakes).
      if (e.c.leader !== from || !e.c.awake || !e.c.members.includes(this.me) || typeof m.at !== 'number' || Math.abs(m.at - this.clock()) > SLEEP_CLOCK_MS) return;
      const data = this.sleepData(e, m.at);
      if (hashValue([data.s, data.c ?? null]) !== m.h) return;
      const sig = signValue(this.secret, this.sleepValue(s, m.v, data));
      this.links.send(from, { t: SLEEP, i: m.i, k: 's', v: m.v, h: m.h, s: sig }, { reliable: true });
      return;
    }
    const a = s.asking;
    if (m.k !== 's' || !a || a.v !== m.v || a.h !== m.h || typeof m.s !== 'string' || !e.c.members.includes(from) || !verifyValue(from, this.sleepValue(s, a.v, a.data), m.s)) return;
    a.sigs.set(from, m.s);
    if (a.sent || a.sigs.size < Math.max(2, Math.floor(e.c.members.length / 2) + 1)) return;
    a.sent = true;
    void this.hub.sharedPut(s.space, s.key, a.v, a.data, [...a.sigs]).then(
      (r) => {
        s.version = r.version;
        s.kept = a.h;
        s.renew = false;
        s.acted = Math.max(s.acted, a.n);
        s.dirty = undefined;
        if (s.asking === a) s.asking = undefined;
      },
      (err: unknown) => {
        if (s.asking === a) s.asking = undefined;
        // Kept by another meanwhile (two woke it): its version again, then this one.
        if (err instanceof HubError && err.code === 'conflict') s.version = undefined;
        // The hub takes none (no `committeeSpaces`, or not two accounts): tried again in a minute.
        else s.at = this.clock() + 60_000;
      },
    );
  }

  /** Signatures of a committee's receipts (to its leader), and which ones the hub has (from it). */
  private giftIn(from: string, m: Record<string, unknown>): void {
    const e = typeof m.i === 'string' ? this.sharedThings.get(m.i) : undefined;
    if (!e) return;
    if (m.k === 'd' && Array.isArray(m.r) && from === e.c.leader) {
      for (const rid of m.r.slice(0, 64)) if (typeof rid === 'string') {
        const r = e.gifts.get(rid);
        if (r) r.done = true;
      }
      return;
    }
    if (m.k !== 's' || typeof m.r !== 'string' || typeof m.s !== 'string' || m.s.length > 256 || !e.c.isLeader) return;
    const r = e.gifts.get(m.r);
    if (!r) {
      // Before this one knew of it (it confirmed later): kept until it does, a few at most.
      if (e.gifts.size < 256 && e.c.members.includes(from)) e.gifts.set(m.r, { receipt: { kind: '', player: '', data: {}, sector: 0, tick: 0, checkpoint: '', value: 0 }, members: [], sigs: new Map([[from, m.s]]), at: this.clock(), done: false, sending: false, triedAt: -Infinity });
      return;
    }
    if (r.done || !r.members.includes(from) || !r.receipt.kind || !verifyValue(from, r.receipt, m.s)) {
      if (!r.receipt.kind && e.c.members.includes(from)) r.sigs.set(from, m.s);
      return;
    }
    r.sigs.set(from, m.s);
    this.giftSend(m.i as string, e, m.r, r);
  }

  /** Receipts not yet with the hub: again to a new leader, again to the hub after a while; let go after ten minutes. */
  private giftsTick(id: string, e: SharedEntry, now: number): void {
    const to = e.c.leader;
    const moved = to !== e.giftsTo;
    e.giftsTo = to;
    for (const [rid, r] of e.gifts) {
      if (r.done || now - r.at > GIFT_KEEP_MS) {
        if (now - r.at > GIFT_KEEP_MS || now - r.at > 60_000) e.gifts.delete(rid);
        continue;
      }
      if (!r.receipt.kind) continue;
      if (moved || (e.c.isLeader && !r.sending && (now - r.triedAt > 5000 || (r.triedAt === -Infinity && e.watched)))) this.giftSend(id, e, rid, r);
    }
  }

  /**
   * Outside a shared thing's committee: what this screen shows. The newest state it got; while the
   * next is late (half a tick past how far behind the clock the leader's states usually come here),
   * that state run on by itself, as far behind the clock as usual (what the thing does on its own,
   * as far as a member would predict: `Committee.ahead`); and never a tick older than the one it showed of the same term. Told
   * when it changes.
   */
  private followed(e: SharedEntry): void {
    const now = this.clock(), kept = e.kept;
    if (e.c.keeping) {
      const c = e.c;
      e.kept = { d: { term: c.currentTerm, n: c.at, s: c.state, c: c.confirmed, m: [...c.members], z: c.origin, ...(c.awake ? {} : { w: 0 as const }) }, n: c.viewAt, s: c.view };
      return;
    }
    // Out of the committee (it goes on without this player): on from what it showed, until the leader's states come.
    if (kept) {
      e.kept = undefined;
      const [l = null, sub = null] = kept.d.m;
      if (l !== null) e.follow.take(kept.d, l, l, sub, now);
      const d = e.follow.shown;
      // (Unless a newer leader's state is here already.)
      if (d && d.term === kept.d.term && d.m[0] === l && d.n <= kept.n) {
        e.seen = d;
        e.shown = { d, n: kept.n, s: kept.s };
        e.seenAt = now;
        e.lag = Math.max(0, (now - kept.d.z!) / e.tickMs - kept.n);
      }
    }
    const d = e.seen;
    if (!d) return;
    const was = e.shown, same = was?.d === d;
    if (!same) e.seenAt = now;
    // (Another committee's, which goes on instead of the one it followed: its ticks are counted apart.)
    if (was && was.d.z !== d.z) e.lag = undefined;
    let top = d.n;
    if (d.z !== undefined) {
      // How far behind the clock the leader's states come here, as usual: down at once, up slowly.
      const clock = (now - d.z) / e.tickMs;
      if (!same && d.b === undefined) e.lag = e.lag === undefined || clock - d.n < e.lag ? clock - d.n : e.lag + (clock - d.n - e.lag) / 16;
      if (e.lag !== undefined) top = Math.min(Math.floor(clock - e.lag - 0.5), Math.floor(clock));
    } else if (now - (e.seenAt ?? now) >= 2 * e.tickMs) top = d.n + Math.floor((now - e.seenAt!) / e.tickMs);
    if (was && was.d.term === d.term && was.d.m[0] === d.m[0]) top = Math.max(top, was.n);
    top = Math.max(d.n, Math.min(top, d.n + e.c.ahead));
    if (same && top <= was!.n) return;
    if (top <= d.n) {
      e.shown = { d, n: d.n, s: d.s };
      for (const fn of [...e.fns]) fn(d.s, d.n, d.b === undefined && d.n <= d.c);
      return;
    }
    const s = same ? e.c.extrapolate(was!.s, was!.n, top) : e.c.extrapolate(d.s, d.n, top);
    e.shown = { d, n: top, s };
    for (const fn of [...e.fns]) fn(s, top, false);
  }

  /** A match of this game in another version: said once for each player. */
  private versionIn(from: string, match: string): void {
    const { id, version } = this.o.app;
    if (!match.startsWith(`${id}@`) || match.startsWith(`${id}@${version}/`) || this.otherVersions.has(from) || this.otherVersions.size >= 1000) return;
    const at = match.indexOf('/');
    if (at < 0) return;
    this.otherVersions.add(from);
    this.emit('version', from, match.slice(id.length + 1, at).slice(0, 64));
  }

  /** A word to the developer on the console: once for each `key`. */
  private say(key: string, text: string, ...more: unknown[]): void {
    if (this.said.has(key) || this.said.size >= 64) return;
    this.said.add(key);
    console.error(`Mesh2Play: ${text}`, ...more);
  }

  /**
   * How this player signs what it says to trees and committees, and checks what others say: of this
   * game and world, so nothing signed in one is worth anything in another.
   */
  private signing() {
    const w = `${this.o.world ?? ''}/${this.o.app.id}`;
    return {
      sign: (v: unknown) => signValue(this.secret, { w, v }),
      verify: (p: string, v: unknown, s: string) => verifyValue(p, { w, v }, s),
      verifyLater: (p: string, v: unknown, s: string) => verifyValueLater(p, { w, v }, s),
    };
  }

  /** The links every tree needs now are held; those none needs any more are let go. */
  private holdTopicLinks(): void {
    const need = new Set<string>();
    for (const t of this.topics.values()) for (const p of t.peers) need.add(p);
    // The other members of each committee this player is in: kept linked, whoever it sees.
    for (const e of this.sharedThings.values()) if (!e.over && e.c.members.includes(this.me)) for (const p of e.c.members) if (p !== this.me) need.add(p);
    // Those that keep one this player follows without seeing them (a crowded place): its states come from them.
    if (this.byAreas) for (const e of this.sharedThings.values()) if (!e.over && !e.crowd && !e.c.keeping) for (const p of this.keepersOf(e).slice(0, 2)) if (p !== this.me) need.add(p);
    // And whoever watches one, or is asked to; and those whose thing this player watches.
    for (const e of this.sharedThings.values()) if (!e.over && e.watched) for (const p of [...e.watched.w.witnesses, e.watched.w.calling]) if (p !== undefined) need.add(p);
    for (const p of this.watches.peers()) need.add(p);
    for (const p of need) if (!this.topicLinks.has(p)) {
      this.topicLinks.add(p);
      if (this.links.hold) this.links.hold(p);
      else this.links.connect(p);
    }
    for (const p of [...this.topicLinks]) if (!need.has(p)) {
      this.topicLinks.delete(p);
      this.links.unhold?.(p);
    }
  }

  /** This player's cell for a tree's map: where its own thing is now (in any scene). */
  private cellOf(size: number): string | undefined {
    if (!this.placeKind) return undefined;
    const state = this.verified.mine(this.placeKind);
    if (state === undefined) return undefined;
    const p = (this.o.things[this.placeKind]!.spec as OwnSpec<unknown, unknown>).position!(state);
    return `${Math.round(p.x / size)}:${Math.round(p.y / size)}`;
  }

  sight(distance: number): void {
    if (!Number.isFinite(distance) || distance < 0) return;
    const before = this.range;
    this.range = distance;
    if (before === 0 && distance > 0 && this.scene === 'alone' && !this.room) void this.roam();
  }

  focus(players: readonly string[]): void {
    this.areas.focus(players);
  }

  spawn(kind: string, name: string, state?: unknown): void {
    this.verified.spawn(kind, name, state);
  }

  despawn(kind: string, name: string): void {
    this.verified.despawn(kind, name);
  }

  view<S>(kind: string): ReadonlyMap<string, ThingView<S>> {
    return this.verified.view<S>(kind);
  }

  presence<T>(kind: string): PresenceHandle<T> {
    const verified = () => this.verified;
    return {
      set: (value: T) => verified().presence<T>(kind).set(value),
      get others() {
        return verified().presence<T>(kind).others;
      },
    };
  }

  send(msg: unknown, to?: string): void {
    const body = { t: APP, m: msg };
    if (this.seated && !this.big) {
      if (to === undefined) this.seated.broadcast(body);
      else this.seated.send(to, body);
    } else if (this.byAreas) {
      if (to === undefined) this.toWatchers(body, { reliable: true });
      else this.links.send(to, body);
    }
  }

  // ---------- the open world ----------

  /** Into the open world, if the game has one (things with a place, and a sight). */
  async roam(): Promise<void> {
    if (!this.placeKind || !(this.range > 0) || this.stopped || this.room) return;
    const seq = ++this.moves;
    await this.links.enter('world');
    if (seq !== this.moves || this.stopped) return;
    this.scene = 'world';
    this.match('world', { spawn: this.o.spawn, start: WORLD_EPOCH });
    this.placeHere();
  }

  private placeHere(): void {
    if (!this.placeKind) return;
    const state = this.verified.mine(this.placeKind);
    if (state === undefined) return;
    const p = (this.o.things[this.placeKind]!.spec as OwnSpec<unknown, unknown>).position!(state);
    this.here = { x: p.x, y: p.y };
    if (this.byAreas) this.areas.place(this.here, this.range, this.myEyes());
  }

  // ---------- who may see what ----------

  /** What this player sees with (`eyes` of its own thing), if the game says. */
  private myEyes(): unknown {
    if (!this.eyesKind) return undefined;
    const state = this.verified.mine(this.eyesKind);
    return state === undefined ? undefined : (this.o.things[this.eyesKind]!.spec as OwnSpec<unknown, unknown>).eyes!(state);
  }

  private rough(p: { x: number; y: number }): { x: number; y: number } {
    return { x: Math.round(p.x / this.grain) * this.grain, y: Math.round(p.y / this.grain) * this.grain };
  }

  /**
   * A player that might see things, as this one knows it: its rough place (it tells a new one as
   * soon as it enters another cell) and its eyes.
   */
  private viewerOf(peer: string): Viewer | undefined {
    const spread = this.grain * Math.SQRT1_2;
    if (this.byAreas) {
      const w = this.areas.where(peer);
      return w && { place: w.place, spread, eyes: w.eyes };
    }
    const b = this.beacons.get(peer);
    return b && this.clock() - b.at < 3000 ? { ...(b.p ? { place: b.p } : {}), spread, eyes: b.eyes } : undefined;
  }

  /** A thing's visibility to a player, by its kind's rule; unknown players see nothing. */
  private visibility(spec: OwnSpec<unknown, unknown>, state: unknown, peer: string): boolean | 'far' {
    if (!spec.visibleTo) return true;
    const viewer = this.viewerOf(peer);
    return viewer ? spec.visibleTo(state, viewer) : false;
  }

  /**
   * Whether one of this player's things may be shown to `peer`, worked out every 100 ms; seen, it
   * stays seen 300 ms more. When it stops, `peer` is told to drop it at once (no Echo through a wall).
   */
  private canSee(peer: string, kind: string, name: string, state: unknown): boolean | 'far' {
    const key = `${peer}|${kind}|${name}`;
    const now = this.clock();
    const c = this.vis.get(key);
    if (c && now - c.at < SEE_MS) return c.v;
    const rule = this.visibility(this.o.things[kind]!.spec as OwnSpec<unknown, unknown>, state, peer);
    const seenAt = rule === true ? now : (c?.seenAt ?? -Infinity);
    const v = rule !== true && c?.v === true && now - seenAt < HIDE_MS ? true : rule;
    this.vis.delete(key); // the least recently checked go first when there are too many
    this.vis.set(key, { peer, kind, name, v, at: now, seenAt });
    if (this.vis.size > 4096) this.vis.delete(this.vis.keys().next().value!);
    if (c?.v === true && v !== true) {
      const n = this.sentTick.get(`${kind}|${name}`);
      this.links.send(peer, { t: 'm2p.v', w: this.matchId, o: 'h', k: kind, ...(name ? { x: name } : {}), ...(n !== undefined ? { n } : {}) }, { reliable: true });
    }
    return v;
  }

  /**
   * Every 100 ms, the things a player may see are checked again even when no state is going to it:
   * one it may no longer see is dropped from its screen at once.
   */
  private recheck(now: number): void {
    if (now - this.recheckAt < SEE_MS) return;
    this.recheckAt = now;
    for (const [key, c] of [...this.vis]) {
      if (c.v !== true || now - c.at < SEE_MS) continue;
      const state = c.name ? this.verified.view(c.kind).get(`${this.me}/${c.name}`)?.state : this.verified.mine(c.kind);
      if (state === undefined) this.vis.delete(key);
      else this.canSee(c.peer, c.kind, c.name, state);
    }
  }

  /** Whether a message of the match may go to `peer`: a state of a kind that hides, only if it may be seen. */
  private allowed(peer: string, msg: unknown): boolean {
    if (!this.hiding || !isMsg(msg) || msg.o !== 's' || typeof msg.k !== 'string') return true;
    const kind = this.o.things[msg.k];
    if (kind?.kind !== 'own' || !(kind.spec as OwnSpec<unknown, unknown>).visibleTo) return true;
    const name = typeof msg.x === 'string' ? msg.x : '';
    if (typeof msg.n === 'number') this.sentTick.set(`${msg.k}|${name}`, msg.n);
    return this.canSee(peer, msg.k, name, msg.s) === true;
  }

  /** In a room that hides things, twice a second: this player's rough place and eyes to every seated player. */
  private beacon(now: number): void {
    if (now - this.beaconAt < 100) return;
    const eyes = this.myEyes();
    const msg = { t: CROWD, k: 'b', ...(this.here ? { p: [this.rough(this.here).x, this.rough(this.here).y] } : {}), ...(eyes !== undefined ? { y: eyes } : {}) };
    const text = JSON.stringify(msg);
    // As soon as it enters another cell or its eyes change, else once a second.
    if (text === this.beaconSent && now - this.beaconAt < 1000) return;
    this.beaconAt = now;
    this.beaconSent = text;
    for (const p of this.seated?.players.keys() ?? []) this.links.send(p, msg, { reliable: true });
  }

  // ---------- the crowd ----------

  /**
   * Twice a second, to the nearest players that see this one: the players it sees (first hand, from
   * their owners), those within each one's sight, with short ids.
   */
  private tellCrowd(now: number): void {
    if (now - this.crowdAt < CROWD_MS || !this.placeKind || !this.here) return;
    this.crowdAt = now;
    const spec = this.o.things[this.placeKind]!.spec as OwnSpec<unknown, unknown>;
    type Entry = { id: string; p: { x: number; y: number }; v: { x: number; y: number }; look: unknown; state: unknown };
    // First hand: the players it sees closely (in a small room, every one is linked with every other).
    const seen: Entry[] = [];
    if (this.byAreas)
      for (const v of this.verified.view(this.placeKind).values()) {
        if (v.owner === this.me || v.name !== '' || v.echo || !this.announced.has(v.owner)) continue;
        seen.push({ id: v.owner, p: spec.position!(v.state), v: this.areas.where(v.owner)?.speed ?? ZERO, look: spec.far?.(v.state), state: v.state });
      }
    const here = this.here;
    const mine = this.verified.mine(this.placeKind);
    // To whom: in the areas, the nearest players that see it; in a room that hides things, every seated player.
    const watchers: { id: string; at?: { place: { x: number; y: number }; sight: number } }[] = this.byAreas
      ? this.areas
          .audience()
          .map((w) => ({ id: w.id, at: this.areas.where(w.id) }))
          .filter((w): w is { id: string; at: NonNullable<typeof w.at> } => !!w.at && (!this.big || !!this.seated?.players.has(w.id)))
          .sort((a, b) => Math.hypot(a.at.place.x - here.x, a.at.place.y - here.y) - Math.hypot(b.at.place.x - here.x, b.at.place.y - here.y))
          .slice(0, CROWD_TO)
      : [...(this.seated?.players.keys() ?? [])].map((id) => ({ id }));
    for (const [id, book] of [...this.tellIds]) if (now - book.at > 30_000) this.tellIds.delete(id);
    for (const w of watchers) {
      const far = (e: { p: { x: number; y: number } }) => (w.at ? Math.hypot(e.p.x - w.at.place.x, e.p.y - w.at.place.y) : 0);
      const list: Entry[] = [];
      for (const e of seen) {
        if (e.id === w.id || (w.at && far(e) > w.at.sight * 1.1)) continue;
        // What `w` may see of it, by its kind's rule: nothing, or only its far view at a rough place.
        const v = this.hiding ? this.visibility(spec, e.state, w.id) : true;
        if (v === false) continue;
        list.push(v === 'far' ? { ...e, p: this.rough(e.p), v: ZERO } : e);
      }
      list.sort((a, b) => far(a) - far(b)).splice(CROWD_MOST);
      // This player itself, to one that may only see it from afar.
      if (this.hiding && mine !== undefined && this.canSee(w.id, this.placeKind, '', mine) === 'far')
        list.unshift({ id: this.me, p: this.rough(here), v: ZERO, look: spec.far?.(mine), state: mine });
      if (!list.length) continue;
      let book = this.tellIds.get(w.id);
      // Every 10 s the short ids start again: a player that came back has none of them.
      const fresh = !book || now - book.since > 10_000 || book.next > 4000;
      if (fresh) this.tellIds.set(w.id, (book = { ids: new Map(), next: 0, since: now, at: now }));
      book!.at = now;
      const defs: [number, string][] = [];
      const rows = list.map((e) => {
        let i = book!.ids.get(e.id);
        if (i === undefined) {
          book!.ids.set(e.id, (i = book!.next++));
          defs.push([i, e.id]);
        }
        const row: unknown[] = [i, e.p.x, e.p.y, r2(e.v.x), r2(e.v.y)];
        if (e.look !== undefined) row.push(e.look);
        return row;
      });
      this.links.send(w.id, { t: CROWD, k: 'd', ...(fresh ? { z: 1 } : {}), ...(defs.length ? { a: defs } : {}), e: rows }, { reliable: true });
    }
  }

  /** What a neighbour sees (`d`), or an action it asks this player to carry to one it reaches (`f`). */
  private crowdIn(from: string, m: Msg): void {
    if (this.scene === 'room' && !this.seated?.players.has(from)) return;
    const now = this.clock();
    if (m.k === 'b') {
      // A seated player's rough place and eyes (a room that hides things).
      const p = Array.isArray(m.p) && finite(m.p[0]) && finite(m.p[1]) ? { x: m.p[0], y: m.p[1] } : undefined;
      if (m.y === undefined || JSON.stringify(m.y).length <= 512) this.beacons.set(from, { ...(p ? { p } : {}), eyes: m.y, at: now });
      return;
    }
    if (m.k === 'd') {
      let book = this.heardIds.get(from);
      if (!book || m.z === 1) this.heardIds.set(from, (book = new Map()));
      if (Array.isArray(m.a)) for (const d of m.a.slice(0, 256)) if (Array.isArray(d) && typeof d[0] === 'number' && typeof d[1] === 'string' && d[1].length <= 256 && book.size < 5000) book.set(d[0], d[1]);
      if (!Array.isArray(m.e)) return;
      for (const row of m.e.slice(0, 64)) {
        if (!Array.isArray(row) || row.length < 5) continue;
        const id = book.get(row[0] as number);
        const [x, y, vx, vy] = row.slice(1, 5);
        if (!id || id === this.me || !finite(x) || !finite(y) || !finite(vx) || !finite(vy)) continue;
        this.crowdSeen.set(id, { p: { x, y }, v: { x: vx, y: vy }, look: row[5], at: now, via: from });
        // The areas learn where it is now: in a crowd, which ones are nearest.
        if (this.byAreas) this.areas.hear(id, { x, y }, { x: vx, y: vy });
      }
      if (this.crowdSeen.size > 2000) for (const id of [...this.crowdSeen.keys()].slice(0, this.crowdSeen.size - 2000)) this.crowdSeen.delete(id);
      return;
    }
    if (m.k === 'f' && typeof m.to === 'string' && isMsg(m.m) && typeof m.m.s === 'string') {
      // Carried for a neighbour, to a player this one reaches.
      if (this.carries(from) && this.links.route(m.to) === 'direct') this.links.send(m.to, m.m, { reliable: true });
    }
  }

  /** Whether this player carries one more action for `from`: 30 a second at most. */
  private carries(from: string): boolean {
    const now = this.clock(), c = this.carried.get(from);
    const turn = c && now - c.at < 1000 ? c : { at: now, n: 0 };
    this.carried.set(from, turn);
    return ++turn.n <= 30;
  }

  /** An action to a player this one cannot reach: carried by the neighbour that sees it (it is signed). */
  private carry(peer: string, msg: unknown): boolean {
    const c = this.crowdSeen.get(peer);
    if (!c || !isMsg(msg) || typeof msg.s !== 'string') return false;
    return this.links.send(c.via, { t: CROWD, k: 'f', to: peer, m: msg }, { reliable: true });
  }

  /** An area action from its author, carried once to this player's neighbours inside it. */
  private relayArea(from: string, msg: unknown): void {
    if (!isMsg(msg) || msg.t !== 'm2p.v' || msg.o !== 'A' || msg.h !== undefined || msg.b !== from || typeof msg.s !== 'string' || typeof msg.id !== 'string') return;
    const c = msg.c, r = msg.r;
    if (!Array.isArray(c) || !finite(c[0]) || !finite(c[1]) || !finite(r) || this.relayed.has(msg.id) || !this.carries(from)) return;
    this.relayed.add(msg.id);
    if (this.relayed.size > 1000) this.relayed.delete(this.relayed.values().next().value!);
    for (const n of this.areas.neighbours) {
      if (n === from || (this.big && !this.seated?.players.has(n))) continue;
      const at = this.areas.where(n);
      if (at && Math.hypot(at.place.x - c[0], at.place.y - c[1]) <= r * 1.1) this.links.send(n, { ...msg, h: 1 }, { reliable: true });
    }
  }

  /** Out of the open world: the watchers and the neighbours are told at once. */
  private leaveWorld(): void {
    if (this.scene !== 'world') return;
    this.verified.leave();
    this.leaveAreas();
    this.scene = 'alone';
  }

  private leaveAreas(): void {
    this.areas.leave();
    this.lowAt.clear();
    this.announced.clear();
    this.crowdSeen.clear();
    this.tellIds.clear();
    this.heardIds.clear();
    this.vis.clear();
    this.here = null;
  }

  /** To the players that see this one (seated, in a room): at once to those that look at it, the rest every 200 ms per thing (600 while the upload is full). */
  private toWatchers(msg: unknown, o?: { reliable?: boolean; urgent?: boolean; key?: string }): number {
    const reliable = o?.reliable !== false;
    const urgent = reliable || !!o?.urgent;
    const now = this.clock();
    const low = this.links.full ? LOW_MS * 3 : LOW_MS;
    let n = 0;
    for (const w of this.areas.audience()) {
      if (this.big && !this.seated?.players.has(w.id)) continue;
      if (!this.allowed(w.id, msg)) continue;
      if (!urgent && !w.full) {
        const k = `${w.id}|${o?.key ?? ''}`;
        if (now - (this.lowAt.get(k) ?? -Infinity) < low) continue;
        this.lowAt.set(k, now);
      }
      if (this.links.send(w.id, msg, { reliable, ...(urgent ? { urgent } : {}), ...(o?.key !== undefined ? { key: o.key } : {}) })) n++;
    }
    return n;
  }

  /** Between a thing's committee and whoever watches it: at one of them. */
  private witnessIn(from: string, m: Record<string, unknown>): void {
    if (m.k === 'a') return this.watches.asked(from, m);
    const e = typeof m.i === 'string' ? this.sharedThings.get(m.i) : undefined;
    if (!e || e.over || !e.watched) return this.watches.receive(from, m);
    if (m.k !== 'c') return void e.watched.w.receive(from, m);
    if (!e.watched.w.has(from) || !isMsg(m.m)) return;
    if (e.crowd) e.crowd.receive(from, m.m);
    else e.c.receive(from, m.m);
  }

  private fromNet(from: string, msg: unknown): void {
    if (isMsg(msg) && msg.t === 'm2p.v' && typeof msg.w === 'string') this.versionIn(from, msg.w);
    if (isMsg(msg) && msg.t === TOPIC_TAG) {
      for (const t of this.topics.values()) t.receive(from, msg);
      return;
    }
    if (isMsg(msg) && msg.t === COMMITTEE_TAG) {
      const e = this.sharedThings.get(msg.i as string);
      if (e?.over) return;
      // Told who keeps it, and this player knows none: that one, its mandate right (in a crowd its members may be nobody this player sees).
      if (e?.roots && !e.roots.current && msg.k === 'x' && Array.isArray(msg.md)) e.roots.take(msg.md.slice(-1));
      return void (e?.crowd ? e.crowd.receive(from, msg) : e?.c.receive(from, msg));
    }
    if (isMsg(msg) && msg.t === WITNESS) return this.witnessIn(from, msg);
    if (isMsg(msg) && msg.t === PUBLISHED) return this.passing.heard(from, msg);
    if (isMsg(msg) && msg.t === SHARED) return this.sharedIn(from, msg);
    // Asked for its mandates: shown with its next states.
    if (isMsg(msg) && msg.t === SHARED_MD) {
      const e = this.sharedThings.get(msg.i as string);
      // Who keeps it as another player knows it (`tellWho`): a newcomer takes it; another committee than the one this player follows is for the leaders to settle (`onRival`).
      if (msg.q !== undefined) {
        const cur = e?.roots?.current, l = (Array.isArray(msg.md) ? (msg.md[0] as Mandate | undefined) : undefined)?.l;
        if (!e?.roots || e.over) return;
        if (l !== undefined && l !== cur?.root) e.roots.take((msg.md as unknown[]).slice(0, 1));
        if (msg.q === 1 && cur && cur.root !== l) this.links.send(from, { t: SHARED_MD, i: msg.i, q: 0, md: [cur.proof] }, { reliable: true });
        return;
      }
      // The leader it followed gave way to another committee's: that one's mandate; else, a player that asks for this one's.
      if (Array.isArray(msg.md)) return void (msg.md.length === 1 && Array.isArray((msg.md[0] as Mandate | null)?.g) && (msg.md[0] as Mandate).g!.some((h) => h?.from === from) && e?.roots?.take(msg.md));
      if (msg.f === 1) {
        // It keeps it no more (it gave way, or was taken out, as this was asked): told who does, not left to wait.
        const cur = e?.roots?.current;
        if (e && !e.over && cur && !this.keepersOf(e).slice(0, 2).includes(this.me)) return void this.links.send(from, { t: SHARED_MD, i: msg.i, q: 0, md: [cur.proof] }, { reliable: true });
        const to = e && (e.sentTo ??= new Map<string, Follower>()), was = to?.get(from);
        if (was) was.seen = this.clock();
        else if (to && to.size < FOLLOW_MOST) to.set(from, follower(this.clock()));
        return;
      }
      // Its mandates, with a state now and not the next that is due.
      const x = e?.sentTo?.get(from);
      if (x) x.at = -Infinity;
      return void e?.mdTo?.delete(from);
    }
    if (isMsg(msg) && msg.t === SHARED_WHO) return this.whoIn(from, msg.d);
    if (isMsg(msg) && msg.t === GIFT) return this.giftIn(from, msg);
    if (isMsg(msg) && msg.t === SLEEP) return this.sleepIn(from, msg);
    if (this.areas.receive(from, msg)) return;
    // Hidden by its owner: what the neighbours told of it before goes too.
    if (isMsg(msg) && msg.t === 'm2p.v' && msg.o === 'h' && msg.k === this.placeKind && msg.x === undefined) this.crowdSeen.delete(from);
    if (isMsg(msg) && msg.t === CROWD) return void ((this.byAreas || this.hiding) && this.crowdIn(from, msg));
    if (this.scene !== 'world') return; // in a room, its seats read the links
    this.relayArea(from, msg);
    for (const fn of [...this.worldFns]) fn(from, msg);
    const m = msg as { t?: unknown; m?: unknown } | null;
    if (m && typeof m === 'object' && m.t === APP) this.emit('message', from, m.m);
  }

  // ---------- the room ----------

  async entered(room: RoomImpl): Promise<void> {
    const seq = ++this.moves;
    this.stopSharedThings();
    if (this.room) {
      const old = this.room;
      old.stop();
      if (this.big) {
        this.leaveAreas();
        this.big = false;
      }
      this.dropSeats();
      await this.hub.leaveRoom(old.id).catch(() => {});
    }
    this.leaveWorld();
    this.room = room;
    this.scene = 'room';
    // A big room plays by areas: each player links with those near it, not with all.
    const big = room.max > BIG_ROOM && !!this.placeKind && this.range > 0;
    await this.links.enter({ room: room.id, ...(big ? { areas: true } : {}) });
    if (seq !== this.moves || this.room !== room) return;
    this.big = big;
    const seated = new SeatedLinks({ links: this.links, room: room.id, me: this.me, hubKey: this.hubKey, seat: () => room.seat, now: this.clock });
    this.seated = seated;
    this.offs.push(
      seated.onMessage((from, msg) => {
        const m = msg as { t?: unknown; m?: unknown };
        if (m && typeof m === 'object' && m.t === APP) this.emit('message', from, m.m);
      }),
      // In a big room, a player is here once seated and in sight; it goes out of sight, leaves or is kicked.
      seated.on('join', (p) => {
        this.verified.readmit(p);
        this.beaconSent = ''; // a newcomer hears this player's rough place and eyes at once
        return this.big ? this.areas.inSight.includes(p) && this.announce(p) : this.emit('join', p);
      }),
      seated.on('leave', (p, why) => {
        if (!this.big) this.emit('leave', p, why);
        else if (why === 'kicked' && this.announced.delete(p)) this.emit('leave', p, why);
      }),
      seated.onMessage((from, msg) => this.big && this.relayArea(from, msg)),
      seated.on('revoked', (p) => this.verified.remove(p)),
      seated.on('out', (why) => room.out(why)),
    );
    for (const r of room.raw.revoked) seated.revoke(r, false);
    this.match('room', { spawn: this.o.spawn });
    this.startSharedThings();
    if (big) this.placeHere();
    this.keepRoom();
    this.unlockRoom();
    void this.roomLock({}, () => new Promise<void>((done) => (this.room === room ? (this.unlockRoom = done) : done())));
    this.emit('room', room);
  }

  left(room: RoomImpl, why: LeaveReason): void {
    if (this.room !== room) return;
    // Leaving on purpose: the others drop this player at once. The room's links stay a moment so the
    // goodbye goes out; then the open world, if the game has one.
    if (why === 'left') this.verified.leave();
    if (this.big) {
      this.leaveAreas(); // the neighbours see this player go at once
      this.big = false;
    }
    const seq = ++this.moves;
    this.stopSharedThings();
    this.dropSeats();
    this.room = null;
    this.forgetRoom();
    this.unlockRoom();
    this.scene = 'alone';
    this.match('solo', { spawn: this.o.spawn });
    this.startSharedThings();
    this.emit('room', null, why);
    const next = () => {
      if (seq !== this.moves || this.stopped) return;
      if (this.placeKind && this.range > 0) void this.roam().catch(() => {});
      else void this.links.enter(null).catch(() => {});
    };
    if (why === 'left') setTimeout(next, 500);
    else next();
  }

  revoked(r: Revocation): void {
    this.seated?.revoke(r);
  }

  changed(room: RoomImpl, asked: number): void {
    if (this.room === room) this.seated?.keep(new Set(room.members.map((m) => m.account)), asked);
  }

  renewed(): void {
    this.seated?.renewed();
    this.keepRoom();
  }

  /** Notes the room this device is in, for `rooms.resume`: if the page goes away without a word, this is what is left. */
  private keepRoom(): void {
    const room = this.room;
    if (room) void this.session.remember(`room.${this.o.app.id}`, { code: room.code, as: room.seat.as, at: this.clock() } satisfies LastRoom).catch(() => {});
  }

  forgetRoom(): void {
    void this.session.remember(`room.${this.o.app.id}`, null).catch(() => {});
  }

  async lastRoom(): Promise<LastRoom | null> {
    const last = await this.session.lastRoom(this.o.app.id);
    if (!last) return null;
    // (A page being reloaded frees its lock a moment after the new one starts.)
    const free = await this.roomLock({ signal: AbortSignal.timeout(1000) }, () => true);
    return free === false ? null : last;
  }

  /**
   * A tab in a room holds a lock, which the browser frees when the tab goes, however it goes: so another
   * tab of the same player does not take its room from it. False if it is held; undefined without locks.
   */
  private async roomLock(options: object, run: (held: unknown) => unknown): Promise<unknown> {
    const { document, navigator } = globalThis as { document?: unknown; navigator?: { locks?: { request(name: string, o: object, fn: (l: unknown) => unknown): Promise<unknown> } } };
    if (!document || !navigator?.locks) return undefined;
    return navigator.locks.request(`mesh2play.room.${this.o.app.id}.${this.me}`, options, run).catch(() => false);
  }

  /** Frees the lock of the room this player is in. */
  private unlockRoom: () => void = () => {};

  private dropSeats(): void {
    this.beacons.clear();
    this.crowdSeen.clear();
    for (const off of this.offs.splice(0)) off();
    this.seated?.close();
    this.seated = null;
  }

  // ---------- the rest ----------

  on(event: Event, fn: Handler): () => void {
    let set = this.fns.get(event);
    if (!set) this.fns.set(event, (set = new Set()));
    set.add(fn);
    return () => set.delete(fn);
  }

  private emit(event: Event, ...a: unknown[]): void {
    for (const fn of [...(this.fns.get(event) ?? [])]) (fn as (...x: unknown[]) => void)(...a);
  }

  net(): NetReport {
    const s = this.verified.stats();
    const silent = new Set<string>();
    for (const kind of Object.keys(this.o.things)) for (const v of this.verified.view(kind).values()) if (v.echo) silent.add(v.owner);
    return {
      links: this.links.peers.map((peer) => ({ peer, route: this.links.route(peer), rtt: s.rtt.get(peer), echo: silent.has(peer) })),
      waits: 0,
      corrections: s.corrections,
      sent: s.sent,
      received: s.received,
      nat: this.links.nat ?? null,
      neighbours: this.links.neighbours?.length ?? 0,
      edge: ((a) => (a ? { url: a.url, ...(a.region ? { region: a.region } : {}), ...(a.rtt === undefined ? {} : { rtt: a.rtt }) } : null))(this.links.edge),
      nearby: this.byAreas ? this.announced.size : 0,
      crowd: this.crowd().size,
      watching: this.watches.size,
      full: !!this.links.full,
    };
  }

  async leave(): Promise<void> {
    for (const t of this.topics.values()) t.leave();
    this.stopSharedThings();
    this.topics.clear();
    this.sharedAsked.clear();
    this.sharedThings.clear();
    this.watches.close();
    if (this.room) await this.room.leave();
    this.leaveWorld();
    ++this.moves;
    this.stopped = true;
    this.verified.dispose();
    if (this.timer) clearInterval(this.timer);
    if (this.resync) clearInterval(this.resync);
    this.unhide();
    // The goodbyes go out before the links close.
    const t = setTimeout(() => this.links.close(), 500);
    (t as { unref?: () => void }).unref?.();
  }
}

/**
 * Joins a game's world: signs in (a stored session, or a guest), syncs with the hub's clock, links
 * with the game's players and returns the world: in a room if `room` says so, otherwise in the open
 * world when the game has one (an `own` kind with `position`, and `sight`). It rejects with the hub's
 * code if it cannot (`HubError`: `banned`, `maintenance`…).
 *
 * @example
 * ```ts
 * const world = await joinWorld({
 *   hub: 'https://my-hub.example',
 *   app: { id: 'race', version: '1.0.0' },
 *   things: { runner },
 *   room: { quick: { type: 'race' } },
 * });
 * world.move({ right: true });
 * for (const r of world.view<Runner>('runner').values()) draw(r.state, r.echo);
 * ```
 */
export async function joinWorld(o: JoinOptions): Promise<World> {
  const session = typeof o.hub === 'string'
    ? await Mesh2Play.create({ hubUrl: o.hub, store: o.store ?? webStorage() })
    : o.hub;
  const hub = session.hub;
  if (!hub) throw new Error('Mesh2Play: joinWorld needs a hub');
  if (!session.account) {
    // (Not in again as a guest by itself: it is told, and may ask why and appeal. `playAsGuest` first, if the game lets it.)
    if (session.banned) throw new HubError('banned', 403, { account: session.banned });
    if (o.identity === 'account') throw new Error('Mesh2Play: sign in first (identity: account)');
    await session.playAsGuest();
  }
  const key = await session.deviceKey();
  const me = key.publicKey;
  let clock: HubClock | null = null;
  let now = o.now;
  if (!now) {
    const c = new HubClock(hub);
    await c.sync();
    clock = c;
    now = () => c.now();
  }
  // (What is published, asked at the same time: known before the first tick, unless the hub is slow.)
  const published = hub.publications().catch(() => undefined);
  const hubKey = await hub.hubKey();
  // Linked with the game's players from the start: the game's mesh first, then the scene.
  if (o.world !== undefined && !/^[\w.-]{1,24}$/.test(o.world)) throw new Error('world: letters, digits, `_`, `.` or `-`, 24 at most');
  const net = await (o.connect ?? connectWeb)({ hub, me, app: o.world ? `${o.world}:${o.app.id}` : o.app.id, sign: (v) => signValue(key.secretKey, v), ...(o.bridge !== undefined ? { bridge: o.bridge } : {}) });
  const world = new WorldImpl(session, hub, me, session.account!.id, hubKey, key.secretKey, now, net, o);
  let slow: ReturnType<typeof setTimeout> | undefined;
  world.published.take(await Promise.race([published, new Promise<undefined>((r) => (slow = setTimeout(() => r(undefined), PUBLISHED_WAIT_MS)))]));
  clearTimeout(slow);
  world.start(clock);
  try {
    if (!o.room) await world.roam();
    else if ('quick' in o.room) await world.rooms.quick(o.room.quick);
    else if ('create' in o.room) await world.rooms.create(o.room.create);
    else {
      const r = await world.rooms.join(o.room.join, o.room.as);
      if ('ready' in r) await r.ready;
    }
  } catch (e) {
    await world.leave(); // nobody gets this world: its links and timers go
    throw e;
  }
  return world;
}
