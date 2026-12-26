// Mesh2Play — developed by Serot.Dev — MIT License
import { EventBus, Rng, hashState, type Serializable } from '@mesh2play/core';
import type { ComponentType, Data } from './component';

/** Entity id: an increasing integer, never reused. */
export type Entity = number;

/** A system is a function that runs on the world every tick. */
export interface System<Ev extends Record<string, unknown> = Record<string, unknown>> {
  /** Name (for debugging and profiling). */
  name: string;
  /** Execution order: lower first. Ties keep registration order. */
  order?: number;
  run(world: World<Ev>, tick: number): void;
}

/** Complete, serializable picture of the world. */
export interface WorldSnapshot {
  tick: number;
  nextId: number;
  rng: [number, number, number, number];
  components: Record<string, [Entity, Serializable][]>;
  /** Live entities with no component at all (left out when there are none, so older snapshots hash the same). */
  bare?: Entity[];
}

/** Options for `World`. */
export interface WorldOptions {
  /** Seed of the world's randomness (default 1). */
  seed?: number;
}

/** Data tuple of a query: `[Position, Health]` → `[{x,y}, {hp}]`. */
export type ComponentTuple<Cs extends ComponentType<object>[]> = { [K in keyof Cs]: Data<Cs[K]> };

/**
 * Deterministic ECS world.
 *
 * - Entities are numbers; data lives in components.
 * - Systems run in a fixed order on every {@link World.step}.
 * - The whole state (randomness included) fits in a {@link WorldSnapshot}.
 *
 * Iteration order is insertion order, which is identical on every replica
 * that performs the same operations.
 *
 * @example
 * ```ts
 * const world = new World({ seed: 7 });
 * const hero = world.spawn();
 * world.add(hero, Position, { x: 5, y: 5 });
 * for (const [e, pos] of world.query(Position)) pos.x++;
 * ```
 */
export class World<Ev extends Record<string, unknown> = Record<string, unknown>> {
  /** World randomness. Always use it instead of `Math.random`. */
  readonly rng: Rng;
  /** Game events (deaths, level ups…). Not part of the snapshot. */
  readonly events = new EventBus<Ev>();
  /** Current tick. */
  tick = 0;

  private nextId = 1;
  private stores = new Map<string, Map<Entity, object>>();
  private types = new Map<string, ComponentType<object>>();
  private alive = new Set<Entity>();
  private systems: System<Ev>[] = [];

  constructor(opts: WorldOptions = {}) {
    this.rng = new Rng(opts.seed ?? 1);
  }

  // ---------- Entities ----------

  /** Creates an empty entity. */
  spawn(): Entity {
    const id = this.nextId++;
    this.alive.add(id);
    return id;
  }

  /** Removes the entity and all its components. */
  despawn(e: Entity): void {
    if (!this.alive.delete(e)) return;
    for (const store of this.stores.values()) store.delete(e);
  }

  /** Does the entity exist? */
  exists(e: Entity): boolean {
    return this.alive.has(e);
  }

  /** Number of live entities. */
  get size(): number {
    return this.alive.size;
  }

  /** Iterates all live entities. */
  entities(): IterableIterator<Entity> {
    return this.alive.values();
  }

  // ---------- Components ----------

  /** Registers component types (automatic on first use; required before {@link restore}). */
  register(...types: ComponentType<object>[]): this {
    for (const t of types) {
      const prev = this.types.get(t.name);
      if (prev && prev !== t) throw new Error(`Duplicate component name: "${t.name}"`);
      this.types.set(t.name, t);
      if (!this.stores.has(t.name)) this.stores.set(t.name, new Map());
    }
    return this;
  }

  private store<T extends object>(t: ComponentType<T>): Map<Entity, T> {
    if (!this.types.has(t.name)) this.register(t as ComponentType<object>);
    return this.stores.get(t.name) as Map<Entity, T>;
  }

  /** Adds (or replaces) a component with defaults merged with `values`. */
  add<T extends object>(e: Entity, t: ComponentType<T>, values?: Partial<T>): T {
    if (!this.alive.has(e)) throw new Error(`Entity ${e} does not exist`);
    const data = Object.assign(t.create(), values);
    this.store(t).set(e, data);
    return data;
  }

  /** Component data or `undefined`. */
  get<T extends object>(e: Entity, t: ComponentType<T>): T | undefined {
    return this.store(t).get(e);
  }

  /** Like {@link get} but throws if missing. */
  require<T extends object>(e: Entity, t: ComponentType<T>): T {
    const v = this.store(t).get(e);
    if (!v) throw new Error(`Entity ${e} has no "${t.name}"`);
    return v;
  }

  /** Does the entity have this component? */
  has(e: Entity, t: ComponentType<object>): boolean {
    return this.store(t).has(e);
  }

  /** Removes a component. */
  remove(e: Entity, t: ComponentType<object>): void {
    this.store(t).delete(e);
  }

  /**
   * Iterates entities that have ALL the given components.
   * @example `for (const [e, pos, hp] of world.query(Position, Health)) {}`
   */
  *query<Cs extends ComponentType<object>[]>(...types: Cs): IterableIterator<[Entity, ...ComponentTuple<Cs>]> {
    if (types.length === 0) return;
    const stores = types.map((t) => this.store(t));
    // Walk the smallest store and filter by the others.
    let base = 0;
    for (let i = 1; i < stores.length; i++) if (stores[i]!.size < stores[base]!.size) base = i;
    outer: for (const e of stores[base]!.keys()) {
      const row: object[] = [];
      for (const s of stores) {
        const v = s.get(e);
        if (v === undefined) continue outer;
        row.push(v);
      }
      yield [e, ...row] as [Entity, ...ComponentTuple<Cs>];
    }
  }

  /** First match of a query, or `undefined`. */
  first<Cs extends ComponentType<object>[]>(...types: Cs): [Entity, ...ComponentTuple<Cs>] | undefined {
    for (const row of this.query(...types)) return row;
    return undefined;
  }

  // ---------- Systems ----------

  /** Adds a system to the loop. */
  addSystem(system: System<Ev>): this {
    this.systems.push(system);
    // Array.sort is stable: equal order keeps registration order.
    this.systems.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    return this;
  }

  /** Removes a system by name. */
  removeSystem(name: string): this {
    this.systems = this.systems.filter((s) => s.name !== name);
    return this;
  }

  /** Runs every system once and advances the tick. */
  step(): void {
    for (const s of this.systems) s.run(this, this.tick);
    this.tick++;
  }

  // ---------- State ----------

  /** Serializable snapshot of the whole state (entities, components, randomness, tick). */
  snapshot(): WorldSnapshot {
    return this.state(true);
  }

  /** The snapshot; `copy` false shares the live data (only to read it at once, as `hash` does). */
  private state(copy: boolean): WorldSnapshot {
    const components: WorldSnapshot['components'] = {};
    const stores = [...this.stores.values()];
    for (const [name, store] of this.stores) {
      if (store.size) components[name] = [...store].map(([e, d]) => [e, (copy ? structuredClone(d) : d) as Serializable]);
    }
    // An entity spawned but given no component yet would otherwise vanish on restore.
    const bare = [...this.alive].filter((e) => !stores.some((s) => s.has(e)));
    return { tick: this.tick, nextId: this.nextId, rng: this.rng.getState(), components, ...(bare.length ? { bare } : {}) };
  }

  /**
   * Restores a snapshot. Component types must be registered with
   * {@link register} first (systems are left untouched).
   */
  restore(snap: WorldSnapshot): void {
    // Everything is checked before anything changes: a snapshot can come from a peer (a resync,
    // a failover), and one bad row used to leave the world half wiped.
    const bad = (why: string): never => {
      throw new Error(`World.restore: ${why}`);
    };
    if (!snap || typeof snap !== 'object') bad('not a snapshot');
    if (!Number.isSafeInteger(snap.tick) || snap.tick < 0) bad('bad tick');
    if (!Number.isSafeInteger(snap.nextId) || snap.nextId < 1) bad('bad nextId');
    Rng.fromState(snap.rng); // throws on a bad state
    if (!snap.components || typeof snap.components !== 'object') bad('bad components');
    const rows: [Map<Entity, object>, Entity, unknown][] = [];
    for (const [name, list] of Object.entries(snap.components)) {
      const store = this.stores.get(name);
      if (!store) throw new Error(`Component not registered on restore: "${name}"`);
      if (!Array.isArray(list)) bad(`bad rows for "${name}"`);
      for (const row of list) {
        const [e, d] = Array.isArray(row) ? row : bad(`bad row in "${name}"`);
        // An id at or past nextId would be handed out again to a new entity.
        if (!Number.isSafeInteger(e) || e < 1 || e >= snap.nextId) bad(`bad entity ${String(e)} in "${name}"`);
        rows.push([store, e, d]);
      }
    }
    const bare = snap.bare === undefined ? [] : Array.isArray(snap.bare) ? snap.bare : bad('bad bare');
    for (const e of bare) if (!Number.isSafeInteger(e) || e < 1 || e >= snap.nextId) bad(`bad entity ${String(e)}`);
    const copies = rows.map(([, , d]) => structuredClone(d) as object); // may throw too: still nothing changed
    this.tick = snap.tick;
    this.nextId = snap.nextId;
    this.rng.setState(snap.rng);
    this.alive.clear();
    for (const s of this.stores.values()) s.clear();
    rows.forEach(([store, e], i) => {
      this.alive.add(e);
      store.set(e, copies[i]!);
    });
    for (const e of bare) this.alive.add(e);
  }

  /** Fast fingerprint of the whole state, to compare replicas (no copy of the data is made). */
  hash(): number {
    return hashState(this.state(false));
  }
}
