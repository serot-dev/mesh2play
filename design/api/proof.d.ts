// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Design contract for 0.5: `@mesh2play/proof`, Proof-of-Play. Nobody loses anything without a
 * reproducible proof. What is seen is instant; what counts is confirmed before it is kept.
 */
import type { PlayerId } from '@mesh2play/weave';

/** Hash of an action and what caused it. */
export type ActionId = string;

/** Where an action with consequences stands. `undone` only after a proven cheat. */
export type ActionState = 'provisional' | 'confirmed' | 'conflict' | 'undone';

/**
 * What a check finds. `conflict` (lag, a tie, missing data, a determinism bug) never punishes
 * anybody; `cheat` needs a proof of something impossible.
 */
export type Outcome = 'valid' | 'conflict' | 'cheat';

/** The impossible things a proof can show. */
export type CheatKind = 'forged-signature' | 'input-mismatch' | 'beyond-rules' | 'no-input' | 'contradiction';

/** One signed entry of a player's log, chained to the previous one by hash. */
export interface LogEntry {
  readonly seq: number;
  readonly prev: string;
  readonly hash: string;
  readonly tick: number;
  readonly payload: Uint8Array;
  readonly sig: string;
}

/** A piece of a log with its Merkle proof against a signed root. */
export interface Segment {
  readonly entries: readonly LogEntry[];
  readonly root: string;
  readonly proof: readonly string[];
}

/** Anyone can replay it and must get the same mismatch. */
export interface Proof {
  readonly action: ActionId;
  /** Rules version: code and pinned configuration. */
  readonly rules: string;
  readonly segment: Segment;
  readonly tick: number;
  readonly kind: CheatKind;
  readonly expected: string;
  readonly got: string;
}

export interface Verdict {
  readonly action: ActionId;
  readonly outcome: Outcome;
  readonly proof?: Proof;
  /** A quorum of independent checkers, drawn with the beacon. */
  readonly signers: readonly PlayerId[];
  readonly at: number;
}

/** A player's tamper-evident log. */
export declare class ActionLog {
  constructor(options: { me: PlayerId; sign: (bytes: Uint8Array) => Promise<string> });
  append(tick: number, payload: Uint8Array): Promise<LogEntry>;
  /** Merkle root of the log so far, signed now and then. */
  root(): string;
  segment(from: number, to: number): Segment;
  static verify(segment: Segment, publicKey: string): Promise<boolean>;
}

/** Replays a segment with the rules. */
export interface Replayer {
  replay(segment: Segment, rules: string): Promise<{ outcome: Outcome; proof?: Proof }>;
}

/** Chance that sampling `checks` actions catches someone cheating in a `share` of them: 1 − (1 − share)^checks. */
export declare function detection(share: number, checks: number): number;

/** Checks needed to catch a `share` with probability `target`. */
export declare function checksFor(share: number, target: number): number;

/** An action and everything that depended on it, in the order to undo them. */
export declare function descendants(action: ActionId, causes: ReadonlyMap<ActionId, readonly ActionId[]>): ActionId[];

/** Kept by the hub per account; new accounts weigh little when witnesses are drawn. */
export interface Reputation {
  readonly confirmed: number;
  readonly refuted: number;
  /** 0 to 1. */
  readonly score: number;
}
