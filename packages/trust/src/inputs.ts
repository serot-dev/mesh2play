// Mesh2Play — developed by Serot.Dev — MIT License
import { signValue, verifyValue } from './crypto';

/**
 * A player action signed with THEIR key.
 * No host can invent that you did something (drop an item, attack…) or replay
 * an old action: each one carries a sequence number.
 */
export interface SignedInput<I = unknown> {
  /** Player public key. */
  player: string;
  /** Strictly increasing sequence number per player. */
  seq: number;
  /** Tick at which the client wants it applied. */
  tick: number;
  /** The action (free game data). */
  input: I;
  /** Signature of `{player, seq, tick, input}`. */
  sig: string;
}

/** Signs an action on the client. */
export function signInput<I>(secretKey: string, player: string, seq: number, tick: number, input: I): SignedInput<I> {
  const body = { player, seq, tick, input };
  return { ...body, sig: signValue(secretKey, body) };
}

/** Checks the signature of an action. */
export function verifyInput(env: SignedInput): boolean {
  const { sig, ...body } = env;
  return verifyValue(env.player, body, sig);
}

/** Why an action was rejected. */
export type InputRejection = 'malformed' | 'bad_signature' | 'replayed' | 'too_old' | 'too_far_ahead';

/**
 * Ledger of accepted actions: checks signature, blocks replays and bounds the tick.
 *
 * @example
 * ```ts
 * const ledger = new InputLedger({ maxPastTicks: 10, maxFutureTicks: 5 });
 * const err = ledger.accept(env, currentTick);
 * if (!err) sim.apply(env.input);
 * ```
 */
export class InputLedger {
  private lastSeq = new Map<string, number>();

  constructor(private o: { maxPastTicks?: number; maxFutureTicks?: number } = {}) {}

  /** @returns `null` if accepted, or the reason. */
  accept(env: SignedInput, currentTick: number): InputRejection | null {
    // From the network: a sequence that is not a whole number (a string, NaN) passed every check
    // once signed, and was kept as the player's last one, so later comparisons went wrong.
    if (!env || typeof env.player !== 'string' || !Number.isSafeInteger(env.seq) || env.seq < 0 || !Number.isSafeInteger(env.tick)) return 'malformed';
    if (env.tick < currentTick - (this.o.maxPastTicks ?? 20)) return 'too_old';
    if (env.tick > currentTick + (this.o.maxFutureTicks ?? 10)) return 'too_far_ahead';
    if (env.seq <= (this.lastSeq.get(env.player) ?? -1)) return 'replayed';
    if (!verifyInput(env)) return 'bad_signature';
    this.lastSeq.set(env.player, env.seq);
    return null;
  }

  /** Last accepted sequence of a player (−1 if none). */
  last(player: string): number {
    return this.lastSeq.get(player) ?? -1;
  }
}
