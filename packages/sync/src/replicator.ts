// Mesh2Play — developed by Serot.Dev — MIT License
/** Flat replicated view of an entity: field → value (numbers, strings, booleans). */
export type EntityState = Record<string, number | string | boolean | null>;

/** Packet for one client: full state of new entities, changed fields of known ones. */
export interface DeltaPacket {
  /** Server tick. */
  tick: number;
  /** New entities: full state. */
  spawn?: [id: number, state: EntityState][];
  /** Known entities: only the fields that changed. */
  update?: [id: number, changes: EntityState][];
  /** Entities no longer visible. */
  despawn?: number[];
}

/** Options for `Replicator`. */
export interface ReplicatorOptions {
  /**
   * Max entity updates per packet (bandwidth budget). When exceeded, closer /
   * longer-waiting entities go first and the rest are sent next tick. Default: no limit.
   */
  maxUpdates?: number;
  /**
   * Set when packets travel on an unreliable channel (they can be lost,
   * duplicated or reordered). Each packet then carries every change since the
   * last tick the client acknowledged, so losing packets never loses state:
   * have clients send back `ReplicaStore.tick` and call `ack(client, tick)`.
   * Without it, packets must use a reliable, ordered channel.
   */
  acks?: boolean;
}

/** What one client has of one entity. */
interface Known {
  /** State the client is known to have (deltas are computed against it). */
  acked: EntityState;
  /** Its version; -1 while the spawn itself is not acknowledged. */
  version: number;
  /** Sent but not acknowledged yet (acks mode). */
  pending: { tick: number; version: number; state: EntityState }[];
  /** Accumulated priority while a change waits to be sent. */
  debt: number;
  /** Last round the entity was visible to this client. */
  mark: number;
}

interface ClientView {
  known: Map<number, Known>;
  /** Acks mode: what travelled in each packet not yet confirmed (tick → entities), so an ack touches only those. */
  packets: Map<number, Known[]>;
  /** Despawns not acknowledged yet: id → tick (acks mode). */
  gone: Map<number, number>;
  round: number;
  /** First tick of this client's session ({@link Replicator.welcome}): nothing older is built or acknowledged. */
  from: number;
}

interface Shared {
  tick: number;
  version: number;
  state: EntityState;
}

interface Candidate {
  id: number;
  k: Known;
  sh: Shared;
  prio: number;
}

/** Higher priority first; ties by id so every run picks the same set. */
const before = (a: Candidate, b: Candidate) => a.prio > b.prio || (a.prio === b.prio && a.id < b.id);

/** Moves the `k` best candidates to the front (unordered), in O(n). */
function selectTop(c: Candidate[], k: number): void {
  let lo = 0, hi = c.length - 1;
  while (lo < hi) {
    const pivot = c[(lo + hi) >> 1]!;
    let i = lo, j = hi;
    while (i <= j) {
      while (before(c[i]!, pivot)) i++;
      while (before(pivot, c[j]!)) j--;
      if (i <= j) {
        [c[i], c[j]] = [c[j]!, c[i]!];
        i++;
        j--;
      }
    }
    if (k - 1 <= j) hi = j;
    else if (k - 1 >= i) lo = i;
    else return;
  }
}

/** A copy without `undefined` fields (a field set to undefined is a removed field). */
const clean = (s: EntityState): EntityState => {
  const out: EntityState = {};
  for (const k in s) if (s[k] !== undefined) out[k] = s[k]!;
  return out;
};

const changed = (a: EntityState, b: EntityState): boolean => {
  for (const k in b) if (a[k] !== b[k]) return true;
  for (const k in a) if (!(k in b)) return true;
  return false;
};

/**
 * Delta replication per client: sends each client ONLY what changed since
 * what that client already has, with an optional per-packet budget prioritised
 * by distance and waiting time (the "priority accumulator" of Unreal and
 * Netcode for Entities: an entity that waits gains priority, so far ones are
 * sent less often but never starve). Combine it with `AOIGrid.near()` to
 * choose what each client sees.
 *
 * Cost stays low in a crowd: whether an entity changed is decided once per
 * tick and shared by every client; field deltas are only computed for the
 * entities that make it into a packet.
 *
 * @example
 * ```ts
 * // Unreliable channel (the usual for game state): acknowledgements make it lossless.
 * const rep = new Replicator({ maxUpdates: 64, acks: true });
 * // every network tick, per client:
 * const visible = [...aoi.near(me.x, me.y)].map((id) => [id, viewOf(id), distance(id)] as const);
 * const packet = rep.build(clientId, tick, visible);
 * if (packet) conn.send({ t: 'delta', ...packet }, { reliable: false });
 * // when the client's input arrives with the last tick it applied (mirror.tick):
 * rep.ack(clientId, msg.ackTick);
 * ```
 */
export class Replicator {
  private clients = new Map<string | number, ClientView>();
  private shared = new Map<number, Shared>();
  /** Clients sent a new session (`welcome`) that have not confirmed it yet. */
  private waiting = new Map<string | number, number>();

  constructor(private readonly o: ReplicatorOptions = {}) {}

  /** Forgets a client (on disconnect). When it comes back, start a session with {@link welcome}. */
  drop(client: string | number): void {
    this.clients.delete(client);
    this.waiting.delete(client);
  }

  /**
   * Starts a new session with a client: after a (re)connect, or when this
   * host takes over from another. Forgets what the client had and sends it
   * nothing until it confirms with {@link ready}, so no state can land
   * before the client cleared its old view. Send the returned `fromTick` on
   * a reliable channel; the client calls `ReplicaStore.reset(fromTick)` and
   * answers with the same `fromTick`.
   *
   * @example
   * ```ts
   * // host, when a player says hello:
   * conn.send({ t: 'welcome', fromTick: rep.welcome(id, tick + 1) }, { reliable: true });
   * // client:
   * mirror.reset(msg.fromTick); conn.send({ t: 'ready', fromTick: msg.fromTick }, { reliable: true });
   * // host:
   * rep.ready(id, msg.fromTick);
   * ```
   */
  welcome(client: string | number, fromTick: number): number {
    this.clients.delete(client);
    this.waiting.set(client, fromTick);
    return fromTick;
  }

  /**
   * The client confirmed the session that starts at `fromTick`. A late
   * confirmation of an older session is ignored (it could otherwise let
   * state through before the latest reset).
   */
  ready(client: string | number, fromTick: number): void {
    if (this.waiting.get(client) !== fromTick) return;
    this.waiting.delete(client);
    // The client's mirror stands at fromTick - 1: a packet built for an older tick would be
    // ignored by it, and its ack of fromTick - 1 would then confirm what it never applied.
    this.clients.set(client, { known: new Map(), packets: new Map(), gone: new Map(), round: 0, from: fromTick });
  }

  /** Forgets an entity that was destroyed (frees its shared history). */
  forget(id: number): void {
    this.shared.delete(id);
  }

  /** Forces a full resend to a client (e.g. after a reconnect); the client calls `ReplicaStore.reset(fromTick)`. */
  reset(client: string | number): void {
    const v = this.clients.get(client);
    v?.known.clear();
    v?.gone.clear();
  }

  /**
   * The client confirms it applied the packet of `tick` (acks mode): send
   * back `ReplicaStore.tick`. Later packets are computed from that state, so
   * they stay small; anything not confirmed keeps being sent.
   */
  ack(client: string | number, tick: number): void {
    const view = this.clients.get(client);
    if (!view || tick < view.from) return;
    // Only what travelled in packet `tick` is confirmed. Older unconfirmed sends
    // are superseded by it; if the entity was not in that packet, they stay pending.
    for (const k of view.packets.get(tick) ?? []) {
      const i = k.pending.findIndex((p) => p.tick === tick);
      if (i < 0) continue;
      k.acked = k.pending[i]!.state;
      k.version = k.pending[i]!.version;
      k.pending.splice(0, i + 1);
    }
    for (const t of view.packets.keys()) {
      if (t > tick) break; // ticks were added in increasing order
      view.packets.delete(t);
    }
    for (const [id, t] of view.gone) if (t <= tick) view.gone.delete(id);
  }

  private sent(view: ClientView, k: Known, tick: number, sh: Shared): void {
    if (!this.o.acks) {
      // Reliable channel: what is sent is what the client has.
      k.acked = sh.state;
      k.version = sh.version;
      return;
    }
    k.pending.push({ tick, version: sh.version, state: sh.state }); // shared snapshots are replaced, never mutated
    if (k.pending.length > 64) k.pending.shift(); // a client that never acks: keep memory bounded
    let list = view.packets.get(tick);
    if (!list) {
      view.packets.set(tick, (list = []));
      if (view.packets.size > 64) view.packets.delete(view.packets.keys().next().value!);
    }
    list.push(k);
  }

  /**
   * Builds the packet for a client.
   * @param tick network tick; must grow by at least 1 between rounds (changes are detected once per tick).
   * @param visible entities the client should see now: `[id, state, distance?]`.
   * @param maxUpdates budget for this client only (overrides the option), e.g. when a
   *        client receives from several hosts and splits its budget between them.
   * @returns the packet, or `null` if nothing changed.
   */
  build(
    client: string | number,
    tick: number,
    visible: Iterable<readonly [id: number, state: EntityState, distance?: number]>,
    maxUpdates?: number,
  ): DeltaPacket | null {
    if (this.waiting.has(client)) return null;
    let view = this.clients.get(client);
    if (view && tick < view.from) return null;
    if (!view) this.clients.set(client, (view = { known: new Map(), packets: new Map(), gone: new Map(), round: 0, from: -Infinity }));
    const round = ++view.round;
    const spawn: DeltaPacket['spawn'] = [];
    const spawns: Candidate[] = [];
    const candidates: Candidate[] = [];

    for (const [id, state, distance = 0] of visible) {
      let sh = this.shared.get(id);
      if (!sh) this.shared.set(id, (sh = { tick, version: 0, state: clean(state) }));
      else if (sh.tick !== tick) {
        sh.tick = tick;
        const next = clean(state);
        if (changed(sh.state, next)) {
          sh.version++;
          sh.state = next;
        }
      }
      view.gone.delete(id);
      let k = view.known.get(id);
      if (!k) view.known.set(id, (k = { acked: {}, version: -1, pending: [], debt: 0, mark: round }));
      k.mark = round;
      if (k.version === -1) {
        // Not known to be spawned on the client: (re)send the full state. Spawns share the
        // budget (closest first), or a crowd walking into view would flood the client.
        spawns.push({ id, k, sh, prio: 1e9 / (1 + Math.max(0, distance + 1)) });
        continue;
      }
      if (k.version === sh.version) {
        k.debt = 0;
        continue;
      }
      // Priority grows every tick an entity waits and is higher for close ones.
      k.debt += 1000 / (1 + distance);
      candidates.push({ id, k, sh, prio: k.debt });
    }

    const left: number[] = [];
    for (const [id, k] of view.known) {
      if (k.mark !== round) {
        view.known.delete(id);
        left.push(id);
        if (this.o.acks) view.gone.set(id, tick); // repeated until confirmed
      }
    }
    const despawn = this.o.acks ? [...view.gone.keys()] : left;

    let max = maxUpdates ?? this.o.maxUpdates;
    if (max !== undefined && spawns.length > max) {
      selectTop(spawns, max);
      spawns.length = max; // the others are spawned in the next packets
    }
    for (const { id, k, sh } of spawns) {
      spawn.push([id, { ...sh.state }]);
      this.sent(view, k, tick, sh);
    }
    if (max !== undefined) max = Math.max(0, max - spawn.length);
    if (max !== undefined && candidates.length > max) {
      selectTop(candidates, max);
      candidates.length = max;
    }
    const update: DeltaPacket['update'] = [];
    for (const { id, k, sh } of candidates) {
      // The client may hold the confirmed state or any state sent since: send every
      // field where one of those differs from now, so the result is exact either way.
      const changes: EntityState = {};
      if (!k.pending.length) {
        for (const f in sh.state) if (k.acked[f] !== sh.state[f]) changes[f] = sh.state[f]!;
        for (const f in k.acked) if (!(f in sh.state)) changes[f] = null;
      } else {
        // Every field of the current state, the confirmed one and those in flight (no allocations: this is the hot path).
        const cur = sh.state;
        const touched = (f: string, v: EntityState[string] | undefined) => {
          if (k.acked[f] !== v) return true;
          for (const p of k.pending) if (p.state[f] !== v) return true;
          return false;
        };
        for (const f in cur) if (touched(f, cur[f])) changes[f] = cur[f]!;
        for (const f in k.acked) if (!(f in cur)) changes[f] = null;
        for (const p of k.pending) for (const f in p.state) if (!(f in cur) && !(f in changes)) changes[f] = null;
      }
      update.push([id, changes]);
      this.sent(view, k, tick, sh);
      k.debt = 0;
    }

    if (!spawn.length && !update.length && !despawn.length) return null;
    const packet: DeltaPacket = { tick };
    if (spawn.length) packet.spawn = spawn;
    if (update.length) packet.update = update;
    if (despawn.length) packet.despawn = despawn;
    return packet;
  }
}

/**
 * Client-side mirror: applies {@link DeltaPacket}s to rebuild the full state of
 * every visible entity.
 *
 * @example
 * ```ts
 * const mirror = new ReplicaStore();
 * net.onMessage((m) => m.t === 'delta' && mirror.apply(m));
 * for (const [id, e] of mirror.entities) draw(id, e);
 * ```
 */
const isState = (s: unknown): s is EntityState => {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return false;
  for (const [k, v] of Object.entries(s)) {
    if (k === '__proto__') return false;
    if (v !== null && typeof v !== 'string' && typeof v !== 'boolean' && !(typeof v === 'number' && Number.isFinite(v))) return false;
  }
  return true;
};
const entries = (l: unknown): boolean =>
  l === undefined || (Array.isArray(l) && l.every((e) => Array.isArray(e) && e.length === 2 && Number.isSafeInteger(e[0]) && isState(e[1])));

function checkPacket(p: DeltaPacket): void {
  const o = p as unknown as Record<string, unknown>;
  if (!o || typeof o !== 'object' || !Number.isSafeInteger(o.tick) || (o.tick as number) < 0 || !entries(o.spawn) || !entries(o.update)
    || !(o.despawn === undefined || (Array.isArray(o.despawn) && o.despawn.every((x) => Number.isSafeInteger(x))))) {
    throw new TypeError('ReplicaStore: malformed packet');
  }
}

/** Client-side copy of replicated entities, updated from replicator packets. */
export class ReplicaStore {
  readonly entities = new Map<number, EntityState>();
  /**
   * Tick at which each entity last changed. With a bandwidth budget, far or
   * crowded entities are updated less often: extrapolate them by their age
   * (`tick - changedAt.get(id)`) if you replicate a velocity.
   */
  readonly changedAt = new Map<number, number>();
  /** Tick of the last applied packet. */
  tick = -1;

  /**
   * Starts over for a new session: after a reconnect, or when another host
   * takes over. Clears every entity (the new session spawns what exists, and
   * would never despawn what the client kept from the old one) and ignores
   * packets older than `fromTick` (still in flight from the old session).
   * The host calls `Replicator.drop(client)` or `reset(client)` at the same
   * time and tells the client `fromTick` on a reliable channel.
   */
  reset(fromTick = 0): void {
    this.entities.clear();
    this.changedAt.clear();
    this.tick = fromTick - 1;
  }

  /**
   * Applies a packet. Returns ids spawned, updated and despawned.
   * A malformed packet (it may come from the network as JSON) throws a
   * `TypeError` and changes nothing.
   */
  apply(p: DeltaPacket): { spawned: number[]; updated: number[]; despawned: number[] } {
    checkPacket(p);
    const spawned: number[] = [], updated: number[] = [], despawned: number[] = [];
    // Older or duplicated packets (unreliable channels) carry nothing newer: skip them.
    if (p.tick <= this.tick) return { spawned, updated, despawned };
    this.tick = p.tick;
    for (const [id, s] of p.spawn ?? []) {
      this.entities.set(id, { ...s });
      this.changedAt.set(id, p.tick);
      spawned.push(id);
    }
    for (const [id, ch] of p.update ?? []) {
      const e = this.entities.get(id);
      if (!e) continue;
      Object.assign(e, ch);
      this.changedAt.set(id, p.tick);
      updated.push(id);
    }
    for (const id of p.despawn ?? []) if (this.entities.delete(id)) {
      this.changedAt.delete(id);
      despawned.push(id);
    }
    return { spawned, updated, despawned };
  }
}

/** Rounds a value to a step (e.g. positions to 1/100) so tiny changes are not resent. */
export const quantize = (value: number, step: number): number => Math.round(value / step) * step;
