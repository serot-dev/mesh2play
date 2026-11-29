// Mesh2Play — developed by Serot.Dev — MIT License
/** Messages exchanged by two sector hosts during a handoff. */
export type HandoffMessage<S, I> =
  | { t: 'handoff'; id: number; seq: number; tick: number; state: S; inputs: I[] }
  | { t: 'handoff-ack'; id: number; seq: number };

/** What the receiving host must do after {@link SectorHandoff.receive}. */
export type HandoffEvent<S, I> =
  /** You own this entity now: simulate it from `state`, then apply `inputs`. */
  | { type: 'adopt'; id: number; from: string; tick: number; state: S; inputs: I[] }
  /** The neighbour confirmed: keep the entity only as a ghost. */
  | { type: 'released'; id: number; to: string };

/** Options for `SectorHandoff`. */
export interface SectorHandoffOptions<S, I> {
  /** Sends a message to another sector host (your transport). */
  send: (to: string, msg: HandoffMessage<S, I>) => void;
  /**
   * Whether this host should take an entity from `from` (e.g. the layout says
   * `from` is a neighbour and the entity is near the shared border). Default: yes.
   */
  accept?: (id: number, from: string, state: S) => boolean;
  /** Ticks without an ack before the handoff is sent again (default 5). */
  retryTicks?: number;
}

interface Leaving<S, I> {
  to: string;
  seq: number;
  msg: HandoffMessage<S, I>;
  sentAt: number;
}

/**
 * Moves the authority over an entity from one sector host to the next with
 * no gap and no double simulation:
 *
 * 1. The old owner calls `release()` at tick T. From then on it stops
 *    simulating the entity (it keeps it as a ghost), so nothing is applied twice.
 * 2. The new owner gets `adopt` with the state at T and the inputs not applied
 *    yet, simulates it from its next tick and acknowledges. It already had the
 *    entity as a ghost, so players see nothing pop.
 * 3. The old owner gets `released`. Until then `tick()` re-sends the handoff,
 *    so a lost packet only delays it by a few ticks.
 *
 * Duplicates and late packets are harmless: every handoff of an entity has a
 * higher `seq`, and older ones are ignored (or only re-acknowledged).
 * If the neighbour dies, call `abandon(neighbour)` once its tribunal has failed
 * over: you get the entities back and resume them (the replacement resumes
 * from a checkpoint that predates the adoption, so nobody owns them twice).
 *
 * @example
 * ```ts
 * const handoff = new SectorHandoff<UnitState, Input>({ send: (to, m) => links.send(to, m) });
 * // old owner, when ownerOf() says another sector:
 * handoff.release(unit.id, nextHost, tick, snapshot(unit), pendingInputs(unit));
 * // both, on every handoff message:
 * for (const e of handoff.receive(from, msg)) if (e.type === 'adopt') spawnOwned(e); else makeGhost(e.id);
 * // both, every tick:
 * handoff.tick(tick);
 * ```
 */
export class SectorHandoff<S, I> {
  private readonly leaving = new Map<number, Leaving<S, I>>();
  /** Highest handoff seq seen per entity (travels with the entity). */
  private readonly seqs = new Map<number, number>();
  private now = 0;

  constructor(private readonly o: SectorHandoffOptions<S, I>) {}

  /** Entities released but not yet confirmed (do not simulate them). */
  isLeaving(id: number): boolean {
    return this.leaving.has(id);
  }

  /** Hands entity `id` to host `to` with its state at `tick` and the inputs not applied yet. */
  release(id: number, to: string, tick: number, state: S, inputs: I[] = []): void {
    if (this.leaving.has(id)) return;
    const seq = (this.seqs.get(id) ?? 0) + 1;
    this.seqs.set(id, seq);
    const msg: HandoffMessage<S, I> = { t: 'handoff', id, seq, tick, state, inputs };
    this.leaving.set(id, { to, seq, msg, sentAt: this.now });
    this.o.send(to, msg);
  }

  /** Handles a message from another host. Returns what to do. */
  receive(from: string, msg: HandoffMessage<S, I>): HandoffEvent<S, I>[] {
    if (!msg || !Number.isSafeInteger(msg.id) || !Number.isSafeInteger(msg.seq)) return [];
    if (msg.t === 'handoff-ack') {
      const l = this.leaving.get(msg.id);
      if (!l || l.to !== from || l.seq !== msg.seq) return [];
      this.leaving.delete(msg.id);
      return [{ type: 'released', id: msg.id, to: from }];
    }
    if (msg.t !== 'handoff' || !Number.isSafeInteger(msg.tick) || !Array.isArray(msg.inputs)) return [];
    const known = this.seqs.get(msg.id) ?? 0;
    if (msg.seq < known) return [];
    if (msg.seq === known) {
      // Already adopted: the ack was lost. Acknowledge again, adopt nothing.
      if (!this.leaving.has(msg.id)) this.o.send(from, { t: 'handoff-ack', id: msg.id, seq: msg.seq });
      return [];
    }
    if (this.o.accept && !this.o.accept(msg.id, from, msg.state)) return [];
    this.seqs.set(msg.id, msg.seq);
    this.leaving.delete(msg.id); // it came back before our own handoff was confirmed
    this.o.send(from, { t: 'handoff-ack', id: msg.id, seq: msg.seq });
    return [{ type: 'adopt', id: msg.id, from, tick: msg.tick, state: msg.state, inputs: msg.inputs }];
  }

  /** Call once per tick: re-sends handoffs that were not acknowledged in time. */
  tick(now: number): void {
    this.now = now;
    const every = this.o.retryTicks ?? 5;
    for (const l of this.leaving.values()) {
      if (now - l.sentAt < every) continue;
      l.sentAt = now;
      this.o.send(l.to, l.msg);
    }
  }

  /**
   * The host `peer` is gone (its tribunal failed over). Returns the entities
   * that were on their way to it, so you can resume simulating them.
   */
  abandon(peer: string): { id: number; tick: number; state: S; inputs: I[] }[] {
    const out: { id: number; tick: number; state: S; inputs: I[] }[] = [];
    for (const [id, l] of this.leaving) {
      if (l.to !== peer || l.msg.t !== 'handoff') continue;
      this.leaving.delete(id);
      out.push({ id, tick: l.msg.tick, state: l.msg.state, inputs: l.msg.inputs });
    }
    return out;
  }

  /**
   * Everything needed to resume this host's handoffs elsewhere: the warm
   * standby keeps the latest copy and, when it takes over, calls {@link load}.
   * Without it a handoff in flight when the host crashed could leave an entity
   * with two owners (the neighbour adopted it and the standby restored it) or none.
   */
  save(): { leaving: [number, { to: string; seq: number; msg: HandoffMessage<S, I> }][]; seqs: [number, number][] } {
    return { leaving: [...this.leaving].map(([id, l]) => [id, { to: l.to, seq: l.seq, msg: l.msg }]), seqs: [...this.seqs] };
  }

  /** Resumes from {@link save}: pending handoffs are re-sent with the same sequence, so a neighbour that already adopted only re-acknowledges. */
  load(saved: ReturnType<SectorHandoff<S, I>['save']>): void {
    for (const [id, seq] of saved.seqs) this.seqs.set(id, Math.max(seq, this.seqs.get(id) ?? 0));
    for (const [id, l] of saved.leaving) {
      this.leaving.set(id, { ...l, sentAt: this.now });
      this.o.send(l.to, l.msg);
    }
  }

  /** Forgets an entity that was destroyed. */
  forget(id: number): void {
    this.leaving.delete(id);
    this.seqs.delete(id);
  }
}
