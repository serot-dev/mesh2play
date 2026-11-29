// Mesh2Play — developed by Serot.Dev — MIT License
/** Messages between sector hosts for actions on entities another host owns. */
export type ActionMessage<A> =
  | { t: 'act'; uid: string; origin: string; target: number; tick: number; action: A; hops: number }
  | { t: 'act-ack'; uid: string; applied: boolean };

/** What a host must do after {@link RemoteActions.receive}. */
export type ActionEvent<A> =
  /** Apply this action to an entity you own (exactly once: duplicates never come out here). */
  | { type: 'apply'; uid: string; target: number; action: A; origin: string; tick: number }
  /** An action you sent was applied (`applied`), or its target no longer exists (`gone`). */
  | { type: 'done'; uid: string; applied: boolean };

/** Options for `RemoteActions`. */
export interface RemoteActionsOptions<A> {
  /** This host's id (as the others address it). */
  me: string;
  /** Sends a message to another host (your transport). */
  send: (to: string, msg: ActionMessage<A>) => void;
  /**
   * Who simulates entity `id` now, as this host knows it: `'me'`, another host (the one you
   * handed it to), or `undefined` if it no longer exists (dead, despawned).
   */
  ownerOf: (id: number) => string | undefined;
  /** Ticks without an answer before an action is sent again (default 5). */
  retryTicks?: number;
  /** Ticks an action is retried before giving up (default 200). */
  giveUpTicks?: number;
}

/**
 * Actions on entities another sector host owns: a hit on a monster across a border, a heal on
 * a player who just walked into the next sector, a trade request… The host whose player acts
 * calls `send()`; the owner applies it exactly once, wherever the entity has moved meanwhile:
 *
 * - Lost packets: unanswered actions are sent again (`tick()`).
 * - The target moved: a host that no longer owns it forwards the action to whoever it handed
 *   it to (`ownerOf`), so nothing is lost in the middle of a handoff.
 * - Duplicates: the owner remembers which actions it applied to each entity, and that memory
 *   travels with the entity (`carry()` into the handoff state, `adopt()` on the other side),
 *   so a retry that follows the entity is never applied twice.
 *
 * The owner decides: check the action against its own state (range, cooldown, line of sight)
 * before applying it, as you would for its own players' inputs.
 */
export class RemoteActions<A> {
  private seq = 0;
  private now = 0;
  /** Until the first `tick()`, `now` is unknown: actions sent before it are timed from that tick. */
  private ticked = false;
  private readonly pending = new Map<string, { to: string; msg: ActionMessage<A> & { t: 'act' }; sentAt: number; since: number }>();
  // entity → uid → tick it was applied. Kept for as long as a sender may still retry it
  // (`giveUpTicks`, twice over), however many actions the entity gets: a boss hit by thousands
  // of players used to keep only the last 256, so a late retry was applied a second time.
  private readonly applied = new Map<number, Map<string, number>>();

  constructor(private readonly o: RemoteActionsOptions<A>) {}

  /** Sends `action` on `target` to `to`, the host you believe owns it. Returns the action's uid. */
  send(to: string, target: number, action: A, tick: number): string {
    const uid = `${this.o.me}:${++this.seq}`;
    const msg = { t: 'act' as const, uid, origin: this.o.me, target, tick, action, hops: 0 };
    this.pending.set(uid, { to, msg, sentAt: this.now, since: this.now });
    this.o.send(to, msg);
    return uid;
  }

  /** Handles a message from another host. */
  receive(from: string, msg: ActionMessage<A>): ActionEvent<A>[] {
    if (!msg || typeof msg.uid !== 'string') return [];
    if (msg.t === 'act-ack') {
      if (!this.pending.delete(msg.uid)) return [];
      return [{ type: 'done', uid: msg.uid, applied: msg.applied === true }];
    }
    if (msg.t !== 'act' || !Number.isSafeInteger(msg.target) || typeof msg.origin !== 'string' || !Number.isSafeInteger(msg.hops)) return [];
    // First hop: the sender is the origin, so nobody can act in another host's name. (Later
    // hops come from a host that forwarded it: hosts are the validators of their sectors.)
    if (msg.hops === 0 && msg.origin !== from) return [];
    if (!msg.uid.startsWith(`${msg.origin}:`)) return [];
    const owner = this.o.ownerOf(msg.target);
    if (owner === undefined) {
      this.o.send(msg.origin, { t: 'act-ack', uid: msg.uid, applied: false });
      return [];
    }
    if (owner !== 'me') {
      // Handed over meanwhile: pass it on (a few hops at most, so a loop cannot bounce forever).
      if (msg.hops < 4) this.o.send(owner, { ...msg, hops: msg.hops + 1 });
      return [];
    }
    this.o.send(msg.origin, { t: 'act-ack', uid: msg.uid, applied: true });
    const seen = this.seen(msg.target);
    if (seen.has(msg.uid)) return []; // a retry: applied already
    seen.set(msg.uid, this.now);
    return [{ type: 'apply', uid: msg.uid, target: msg.target, action: msg.action, origin: msg.origin, tick: msg.tick }];
  }

  /** Call once per tick: re-sends unanswered actions, and gives up on very old ones. */
  tick(now: number): ActionEvent<A>[] {
    this.now = now;
    if (!this.ticked) {
      // Made mid-game and used before its first tick: its first actions were stamped 0 and gave
      // up at once (a host that joins at tick 500 is "500 ticks late" on them).
      this.ticked = true;
      for (const p of this.pending.values()) p.sentAt = p.since = now;
      for (const m of this.applied.values()) for (const k of m.keys()) m.set(k, now);
    }
    const out: ActionEvent<A>[] = [];
    for (const [uid, p] of this.pending) {
      if (now - p.since > (this.o.giveUpTicks ?? 200)) {
        this.pending.delete(uid);
        out.push({ type: 'done', uid, applied: false });
      } else if (now - p.sentAt >= (this.o.retryTicks ?? 5)) {
        p.sentAt = now;
        // Ask whoever we now think owns it (it may have moved), or the host we first asked.
        const owner = this.o.ownerOf(p.msg.target);
        this.o.send(owner && owner !== 'me' ? owner : p.to, p.msg);
      }
    }
    return out;
  }

  /** The actions applied to `id` that a sender may still retry; older ones are forgotten. */
  private seen(id: number): Map<string, number> {
    let m = this.applied.get(id);
    if (!m) this.applied.set(id, (m = new Map()));
    const keep = 2 * (this.o.giveUpTicks ?? 200);
    for (const [uid, at] of m) {
      if (at >= this.now - keep) break; // oldest first: the rest are newer
      m.delete(uid);
    }
    return m;
  }

  /** What travels with entity `id` in its handoff state (the actions already applied to it). */
  carry(id: number): string[] {
    return [...this.seen(id).keys()];
  }

  /** On the new owner, with what {@link carry} gave on the old one. */
  adopt(id: number, carried: readonly string[]): void {
    const m = this.seen(id);
    for (const u of carried) if (typeof u === 'string' && !m.has(u)) m.set(u, this.now);
    // Keep oldest first, so forgetting can stop at the first recent one.
    this.applied.set(id, new Map([...m].sort((a, b) => a[1] - b[1])));
  }

  /** Forgets an entity that was destroyed or handed over. */
  forget(id: number): void {
    this.applied.delete(id);
  }
}
