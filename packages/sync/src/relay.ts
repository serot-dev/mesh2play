// Mesh2Play — developed by Serot.Dev — MIT License
import type { PlayerId } from './rollback';

/** A confirmed tick: every player's input, decided by the relay. */
export interface ConfirmedFrame<I> {
  tick: number;
  inputs: Record<PlayerId, I>;
}

/** Options for `InputRelay`. */
export interface InputRelayOptions<I> {
  /** Input used for a player who sent nothing in time (default: repeat their last one). */
  fallback?: (player: PlayerId, last: I | undefined) => I;
  /** Input used before a player has sent anything. */
  emptyInput: I;
  /** Ticks the relay waits for late inputs before confirming a tick. Default 2. */
  lateTicks?: number;
  /** Inputs further in the future than this are rejected (anti-flood). Default 30. */
  maxAheadTicks?: number;
}

/**
 * Server-side input relay for predict/rollback or lockstep games
 * (the role Photon's server plays for Quantum).
 *
 * - It never runs game logic, so it is tiny and cheap.
 * - It confirms each tick at a fixed pace. A player with a bad connection
 *   cannot freeze the others: their missing input is replaced by a fallback.
 * - Confirmed frames are the single source of truth; clients (and auditors)
 *   replay them deterministically.
 *
 * @example
 * ```ts
 * const relay = new InputRelay({ emptyInput: 0 });
 * relay.join('a'); relay.join('b');
 * router.on('input', schema, (conn, m) => relay.submit(conn.meta.player, m.tick, m.input));
 * // every server tick:
 * for (const frame of relay.confirmDue()) broadcast({ t: 'frame', ...frame });
 * ```
 */
export class InputRelay<I> {
  /** Next tick to confirm. */
  nextTick = 0;
  private players = new Set<PlayerId>();
  private pending = new Map<number, Record<PlayerId, I>>();
  private last = new Map<PlayerId, I>();
  private readonly o: Required<InputRelayOptions<I>>;
  /** Server clock tick (advanced by {@link confirmDue} and {@link confirmNext}). */
  private clock = 0;

  constructor(opts: InputRelayOptions<I>) {
    this.o = { fallback: (_p, last) => last ?? opts.emptyInput, lateTicks: 2, maxAheadTicks: 30, ...opts };
  }

  join(player: PlayerId): void {
    this.players.add(player);
  }

  leave(player: PlayerId): void {
    this.players.delete(player);
    this.last.delete(player);
  }

  /**
   * Receives a player's input for a tick.
   * @returns `false` if rejected (unknown player, already confirmed tick, too far ahead).
   */
  submit(player: PlayerId, tick: number, input: I): boolean {
    if (!this.players.has(player) || !Number.isInteger(tick)) return false;
    if (tick < this.nextTick || tick > this.clock + this.o.maxAheadTicks) return false;
    let row = this.pending.get(tick);
    if (!row) this.pending.set(tick, (row = Object.create(null) as Record<PlayerId, I>)); // ids like "constructor" are plain keys
    if (row[player] !== undefined) return false; // first one wins: no rewriting history
    row[player] = input;
    return true;
  }

  /**
   * Call once per server tick: advances the clock and confirms, in order, every tick that is ready
   * (complete, or older than `lateTicks`). Usually one frame; several after a wait, so the relay
   * catches up. With {@link confirmNext}, one late tick kept every later confirmation `lateTicks`
   * behind for the rest of the match, and the players had to guess that much longer.
   */
  confirmDue(): ConfirmedFrame<I>[] {
    this.clock++;
    const out: ConfirmedFrame<I>[] = [];
    for (let f = this.confirmReady(); f; f = this.confirmReady()) out.push(f);
    return out;
  }

  /**
   * Advances the server clock one tick and confirms the oldest tick that is
   * either complete or older than `lateTicks`.
   * @returns the confirmed frame, or `null` if still waiting.
   * @deprecated Use {@link confirmDue}: this confirms at most one tick per call, so after a late
   * tick the relay stays behind for good.
   */
  confirmNext(): ConfirmedFrame<I> | null {
    this.clock++;
    return this.confirmReady();
  }

  /** Confirms the next tick if it is complete or late, without moving the clock. */
  private confirmReady(): ConfirmedFrame<I> | null {
    const row = this.pending.get(this.nextTick) ?? (Object.create(null) as Record<PlayerId, I>);
    const complete = [...this.players].every((p) => row[p] !== undefined);
    if (!complete && this.clock - this.nextTick <= this.o.lateTicks) return null;
    const inputs = Object.create(null) as Record<PlayerId, I>; // a player id "__proto__" is just a key
    for (const p of [...this.players].sort()) {
      inputs[p] = row[p] ?? this.o.fallback(p, this.last.get(p));
      this.last.set(p, inputs[p]!);
    }
    this.pending.delete(this.nextTick);
    return { tick: this.nextTick++, inputs };
  }
}
