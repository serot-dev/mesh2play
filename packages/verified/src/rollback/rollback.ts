// Mesh2Play — developed by Serot.Dev — MIT License
/** Player identifier inside a session. */
export type PlayerId = string;

/**
 * What a rollback session needs from your simulation. It MUST be deterministic
 * (same state + same inputs = same result).
 */
export interface RollbackSim<S, I> {
  snapshot(): S;
  restore(state: S): void;
  /** Advances one tick with every player's input for that tick. */
  step(inputs: Readonly<Record<PlayerId, I>>): void;
}

/** Options for `RollbackSession`. */
export interface RollbackOptions<I> {
  /** All players of the session (local one included). */
  players: PlayerId[];
  /** The local player. */
  local: PlayerId;
  /** Input used before anything is known (e.g. "no buttons pressed"). */
  emptyInput: I;
  /** Ticks of local input delay (0 = instant; 1–2 reduce rollbacks). Default 0. */
  inputDelay?: number;
  /** How far the prediction may run ahead of confirmed inputs before stalling. Default 12. */
  maxPrediction?: number;
  /**
   * Predicts a remote input from its last known one. Default: repeat it. `ahead` is how many ticks
   * after that last real input this one is (1 = the next tick): repeat it for a few ticks and then
   * assume the player stopped, so a wrong guess is never more than a few ticks of movement.
   */
  predict?: (player: PlayerId, last: I, ahead: number) => I;
  /** Equality for inputs (default: JSON comparison). */
  equals?: (a: I, b: I) => boolean;
  /** Ticks of inputs kept behind the confirmed tick (default `4 × maxPrediction`); {@link RollbackSession.resync} can go back this far. */
  history?: number;
  /**
   * With `maxPrediction: 0` nothing is ever guessed, so nothing is rolled back: a snapshot only
   * every this many ticks (for desync checks; default 0: none), not every tick. A match with
   * thousands of units then costs only its steps.
   */
  snapshotEvery?: number;
}

/** Session counters, handy for debugging and on-screen stats. */
export interface RollbackStats {
  rollbacks: number;
  resimulatedTicks: number;
  stalls: number;
}

interface Frame<I> {
  inputs: Record<PlayerId, I>;
  /** Which players' inputs are still predictions. */
  predicted: Set<PlayerId>;
}

/**
 * Predict/rollback session (GGPO / Photon Quantum style).
 *
 * The local player sees their own actions INSTANTLY. Remote inputs are
 * predicted; when the real ones arrive and differ, the session restores the
 * last correct snapshot and re-simulates up to now, in a single frame.
 *
 * @example
 * ```ts
 * const session = new RollbackSession(sim, { players: ['a', 'b'], local: 'a', emptyInput: 0 });
 * // every tick:
 * const sent = session.addLocalInput(readButtons());
 * net.send({ t: 'input', ...sent });
 * session.advance();
 * // when a remote input arrives:
 * session.addRemoteInput('b', msg.tick, msg.input);
 * ```
 */
export class RollbackSession<S, I> {
  /** Next tick to simulate. */
  tick = 0;
  readonly stats: RollbackStats = { rollbacks: 0, resimulatedTicks: 0, stalls: 0 };

  private frames = new Map<number, Frame<I>>();
  private snapshots = new Map<number, S>(); // state BEFORE simulating tick t
  private rollbackFrom: number | null = null;
  private readonly o: Required<RollbackOptions<I>>;

  constructor(private readonly sim: RollbackSim<S, I>, opts: RollbackOptions<I>) {
    this.o = {
      inputDelay: 0,
      maxPrediction: 12,
      predict: (_p, last) => last,
      equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
      history: (opts.maxPrediction ?? 12) * 4,
      snapshotEvery: 0,
      ...opts,
    };
    if (!opts.players.includes(opts.local)) throw new Error('RollbackSession: local player must be in players');
    if (!Number.isSafeInteger(this.o.inputDelay) || this.o.inputDelay < 0) throw new RangeError('RollbackSession: inputDelay must be a whole number ≥ 0');
    // With an input delay, the first ticks happen before anyone can have pressed anything: they
    // are empty for everybody, by definition. Without this, those ticks were never confirmed and
    // the session froze after `maxPrediction` frames (Netplay seeded them itself; direct users
    // of RollbackSession hit the freeze).
    for (let t = 0; t < this.o.inputDelay; t++) for (const p of this.o.players) this.record(p, t, this.o.emptyInput);
  }

  /** Last tick up to which EVERY player's real inputs are known without gaps. */
  get confirmedTick(): number {
    let min = Infinity;
    for (const p of this.o.players) min = Math.min(min, this.contiguous.get(p) ?? -1);
    return min;
  }

  /** Per player: highest tick t such that every input ≤ t is real (not predicted). */
  private contiguous = new Map<PlayerId, number>();
  /** Players who left: from that tick on their input is `emptyInput` (or the one given), known for sure. */
  private retired = new Map<PlayerId, number>();
  private readonly retiredInput = new Map<PlayerId, I>();

  /** Highest tick up to which this player's real inputs are all known (-1 if none). */
  knownUntil(player: PlayerId): number {
    return this.contiguous.get(player) ?? -1;
  }

  /**
   * A player left: from `fromTick` on, its input is `input` (default `emptyInput`) for good (rolls
   * back if something was predicted differently, and its late inputs are ignored). Every peer must
   * use the same `fromTick` and `input` (Netplay agrees on them), and needs its real inputs up to
   * `fromTick - 1`. An input of its own lets the game tell a runner who left from one who stands
   * still (it can stop waiting for it).
   */
  retire(player: PlayerId, fromTick: number, input: I = this.o.emptyInput): void {
    if (!this.o.players.includes(player) || this.retired.has(player)) return;
    this.retired.set(player, fromTick);
    this.retiredInput.set(player, input);
    for (const [t, f] of this.frames) {
      if (t < fromTick) continue;
      const old = f.inputs[player];
      if (t < this.tick && (old === undefined || !this.o.equals(old, input))) this.rollbackFrom = Math.min(this.rollbackFrom ?? t, t);
      f.inputs[player] = input;
      f.predicted.delete(player);
    }
    this.advanceContiguous(player);
  }

  private advanceContiguous(player: PlayerId) {
    const gone = this.retired.get(player);
    if (gone !== undefined && (this.contiguous.get(player) ?? -1) >= gone - 1) {
      this.contiguous.set(player, Number.MAX_SAFE_INTEGER); // everything from now on is known: empty
      return;
    }
    let c = this.contiguous.get(player) ?? -1;
    for (;;) {
      const f = this.frames.get(c + 1);
      if (!f || f.inputs[player] === undefined || f.predicted.has(player)) break;
      c++;
    }
    this.contiguous.set(player, gone !== undefined && c >= gone - 1 ? Number.MAX_SAFE_INTEGER : c);
  }

  private frame(t: number): Frame<I> {
    let f = this.frames.get(t);
    if (!f) this.frames.set(t, (f = { inputs: Object.create(null) as Record<PlayerId, I>, predicted: new Set() })); // ids are plain keys
    return f;
  }

  private record(player: PlayerId, tick: number, input: I) {
    const f = this.frame(tick);
    const old = f.inputs[player];
    const wasPredicted = f.predicted.has(player);
    f.inputs[player] = input;
    f.predicted.delete(player);
    this.advanceContiguous(player);
    // Already simulated with a different (predicted) value → needs rollback.
    if (tick < this.tick && wasPredicted && old !== undefined && !this.o.equals(old, input)) {
      this.rollbackFrom = Math.min(this.rollbackFrom ?? tick, tick);
    }
  }

  /**
   * Registers the local input for the current tick (+ input delay). Called again while the
   * session stalls (same tick), it keeps and returns the input given the first time.
   * @returns what you must send to the other peers / relay.
   */
  addLocalInput(input: I): { tick: number; input: I } {
    const tick = this.tick + this.o.inputDelay;
    // While the session stalls, `tick` does not move, and this is called again for the same tick:
    // the input sent the first time stands. Overwriting it here (and sending the new one) made
    // this screen simulate the tick with the new input while a peer that had already confirmed
    // the first one kept it: the screens drifted apart under jitter.
    const f = this.frames.get(tick);
    const sent = f && !f.predicted.has(this.o.local) ? f.inputs[this.o.local] : undefined;
    if (sent !== undefined) return { tick, input: sent };
    this.record(this.o.local, tick, input);
    return { tick, input };
  }

  /**
   * Registers a remote (or relay-confirmed) input. Old duplicates are ignored.
   * @returns `false` when ignored: unknown player, already confirmed, or a
   *          tick outside the window a real peer can be in (it would only
   *          fill memory: see {@link RollbackSession.acceptsTick}).
   */
  addRemoteInput(player: PlayerId, tick: number, input: I): boolean {
    if (!this.o.players.includes(player) || !this.acceptsTick(tick)) return false;
    if (tick >= (this.retired.get(player) ?? Infinity)) return false; // it left: too late
    const f = this.frames.get(tick);
    if (f && !f.predicted.has(player) && f.inputs[player] !== undefined && tick < this.tick) return false; // already confirmed
    this.record(player, tick, input);
    return true;
  }

  /**
   * Whether a tick from the network can be stored: an integer no older than
   * the history still kept (`history`) and at most `4 × (inputDelay + maxPrediction)`
   * ticks ahead. A peer this far ahead would already have stalled.
   */
  acceptsTick(tick: number): boolean {
    const ahead = 4 * (this.o.inputDelay + this.o.maxPrediction);
    // The same window as `prune` keeps (it used `4 × maxPrediction` even with a longer `history`).
    const oldest = Math.min(this.confirmedTick, this.tick - 1) - 1 - this.o.history;
    return Number.isSafeInteger(tick) && tick >= Math.max(0, oldest) && tick <= this.tick + ahead;
  }

  /**
   * Applies a frame confirmed by an authority (e.g. {@link InputRelay}). It
   * overrides EVERY player's input for that tick, including the local one
   * (the relay may have replaced a late local input), and rolls back if needed.
   */
  addConfirmedFrame(tick: number, inputs: Readonly<Record<PlayerId, I>>): boolean {
    if (!this.acceptsTick(tick)) return false;
    const f = this.frame(tick);
    for (const p of this.o.players) {
      const input = inputs[p];
      if (input === undefined) continue;
      const old = f.inputs[p];
      f.inputs[p] = input;
      f.predicted.delete(p);
      if (tick < this.tick && old !== undefined && !this.o.equals(old, input)) {
        this.rollbackFrom = Math.min(this.rollbackFrom ?? tick, tick);
      }
      this.advanceContiguous(p);
    }
    return true;
  }

  private inputsFor(t: number): Record<PlayerId, I> {
    const f = this.frame(t);
    for (const p of this.o.players) {
      if (f.inputs[p] !== undefined && !f.predicted.has(p)) continue;
      if (t >= (this.retired.get(p) ?? Infinity)) {
        f.inputs[p] = this.retiredInput.get(p) ?? this.o.emptyInput;
        f.predicted.delete(p);
        continue;
      }
      // Predict from the most recent real input before t.
      let last: I = this.o.emptyInput;
      let ahead = t + 1; // no real input kept: as far back as the match
      for (let k = t - 1; k >= Math.max(0, t - this.o.maxPrediction * 4); k--) {
        const g = this.frames.get(k);
        if (g && g.inputs[p] !== undefined && !g.predicted.has(p)) {
          last = g.inputs[p]!;
          ahead = t - k;
          break;
        }
      }
      f.inputs[p] = this.o.predict(p, last, ahead);
      f.predicted.add(p);
    }
    return { ...f.inputs };
  }

  private simulate(t: number) {
    if (this.o.maxPrediction > 0 || (this.o.snapshotEvery > 0 && t % this.o.snapshotEvery === 0)) this.snapshots.set(t, this.sim.snapshot());
    this.sim.step(this.inputsFor(t));
  }

  /**
   * Applies any pending rollback and simulates one new tick.
   * @returns `false` if it had to stall (too far ahead of confirmed inputs).
   */
  advance(): boolean {
    if (this.rollbackFrom !== null) {
      const from = this.rollbackFrom;
      this.rollbackFrom = null;
      const snap = this.snapshots.get(from);
      if (snap !== undefined) {
        this.sim.restore(snap);
        this.stats.rollbacks++;
        for (let t = from; t < this.tick; t++) {
          // Re-predict only the inputs that are still unknown.
          const f = this.frame(t);
          for (const p of [...f.predicted]) delete f.inputs[p];
          this.simulate(t);
          this.stats.resimulatedTicks++;
        }
      }
    }
    if (this.tick - this.confirmedTick > this.o.maxPrediction) {
      this.stats.stalls++;
      return false;
    }
    this.simulate(this.tick);
    this.tick++;
    this.prune();
    return true;
  }

  /**
   * The state before tick `t`, once every input before it is final: the same on every screen if
   * the simulation is deterministic (compare hashes to catch a desync). `undefined` if not known
   * yet, or no longer kept.
   */
  settledState(t: number): S | undefined {
    if (this.rollbackFrom !== null || t > this.confirmedTick + 1 || t >= this.tick) return undefined;
    return this.snapshots.get(t);
  }

  /**
   * Replaces the state before tick `t` with `state` (another screen's, after a desync) and rolls
   * forward from it with the inputs already known. Returns false if the inputs since `t` are no
   * longer kept (see `history`).
   */
  resync(t: number, state: S): boolean {
    if (!Number.isSafeInteger(t) || t < 0 || t >= this.tick) return false;
    for (let k = t; k < this.tick; k++) if (!this.frames.has(k)) return false;
    this.snapshots.set(t, state);
    this.rollbackFrom = Math.min(this.rollbackFrom ?? t, t);
    return true;
  }

  /** Drops history that can no longer be rolled back. */
  private prune() {
    const keepFrom = Math.min(this.confirmedTick, this.tick - 1) - 1;
    // A little further back than what is confirmed here: a player that left is taken out from the
    // last tick everybody has of it, which another screen may have got less of (`retire`).
    const oldest = keepFrom - this.o.inputDelay - this.o.maxPrediction;
    for (const t of this.snapshots.keys()) if (t < oldest) this.snapshots.delete(t);
    for (const t of this.frames.keys()) if (t < keepFrom - this.o.history) this.frames.delete(t);
  }
}
