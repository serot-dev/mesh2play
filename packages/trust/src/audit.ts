// Mesh2Play — developed by Serot.Dev — MIT License
import { BP, Rng, seedFrom } from '@mesh2play/core';
import { hashValue, signValue, verifyValue } from './crypto';

/**
 * What an auditor needs to replay a chunk of game.
 * Your game implements it once (usually wrapping an `@mesh2play/ecs` `World`).
 */
export interface ReplayableSim<Snapshot, Input> {
  restore(snapshot: Snapshot): void;
  /** Applies one tick's (already validated) actions. */
  applyInputs(inputs: readonly Input[]): void;
  /** Advances one tick. */
  step(): void;
  /** Current state, to compare. */
  snapshot(): Snapshot;
}

/**
 * Audit task: initial state + actions + claimed result.
 * It carries no sector or player identity: the auditor does not know who it checks.
 * Give auditors the {@link blindAuditTask} version: without `claimed`, the
 * only way to answer correctly is to replay.
 */
export interface AuditTask<Snapshot = unknown, Input = unknown> {
  /** Opaque id (reveals neither sector nor players). */
  id: string;
  start: Snapshot;
  /** Actions per tick, in order. */
  inputs: Input[][];
  /** SHA-256 of the final state claimed by the tribunal (kept by whoever judges, never sent to auditors). */
  claimed?: string;
}

/**
 * What an auditor receives: the task WITHOUT the claimed result. An auditor
 * that echoes or guesses instead of replaying gives a wrong hash, disagrees
 * with the honest majority and is caught (and canaries catch it even alone).
 */
export function blindAuditTask<S, I>(task: AuditTask<S, I>): AuditTask<S, I> {
  return { id: task.id, start: task.start, inputs: task.inputs };
}

/** Auditor answer: the hash IT computed (not a bare "OK"). */
export interface AuditAnswer {
  task: string;
  computed: string;
  auditor: string;
  sig: string;
}

/**
 * Replays the task and returns the hash of the final state.
 * Can run inside a browser Web Worker on the auditor's device.
 */
export function runAudit<S, I>(sim: ReplayableSim<S, I>, task: AuditTask<S, I>): string {
  sim.restore(task.start);
  for (const tickInputs of task.inputs) {
    sim.applyInputs(tickInputs);
    sim.step();
  }
  return hashValue(sim.snapshot());
}

/** Signs an auditor's answer. */
export function answerAudit(secretKey: string, auditor: string, task: string, computed: string): AuditAnswer {
  return { task, computed, auditor, sig: signValue(secretKey, { task, computed }) };
}

/** Checks the signature of an audit answer. */
export const verifyAnswer = (a: AuditAnswer): boolean =>
  verifyValue(a.auditor, { task: a.task, computed: a.computed }, a.sig);

/**
 * Commit-reveal for audits coordinated over the mesh (where answers travel
 * in public gossip): each auditor first publishes `commit`, and only after
 * the deadline its `reveal`. Nobody can copy an answer they have not seen yet.
 */
export function commitAudit(secretKey: string, auditor: string, task: string, computed: string, salt: string): { commit: string; reveal: AuditAnswer & { salt: string } } {
  if (!/^[0-9a-f]{32,128}$/.test(salt)) throw new Error('commitAudit: salt must be 16+ random bytes in hex');
  return { commit: hashValue({ task, computed, auditor, salt }), reveal: { ...answerAudit(secretKey, auditor, task, computed), salt } };
}

/** Checks a reveal against the commitment published before the deadline. */
export const verifyReveal = (commit: string, r: AuditAnswer & { salt: string }): boolean =>
  verifyAnswer(r) && hashValue({ task: r.task, computed: r.computed, auditor: r.auditor, salt: r.salt }) === commit;

/** Outcome of judging an audit. */
export type AuditOutcome =
  /** The tribunal told the truth. */
  | 'confirmed'
  /** The auditor disagrees: escalate (bisection dispute) before punishing anyone. */
  | 'disputed'
  /** It was a canary task and the auditor failed it: lazy or lying auditor. */
  | 'auditor_failed_canary'
  | 'invalid_signature';

/**
 * Judges an answer.
 * @param expected only for canary tasks: the known correct answer.
 */
export function judgeAudit(task: AuditTask, answer: AuditAnswer, expected?: string): AuditOutcome {
  if (!verifyAnswer(answer) || answer.task !== task.id) return 'invalid_signature';
  if (expected === undefined && task.claimed === undefined) throw new Error('judgeAudit: needs the claimed result (judge with the full task, not the blind one)');
  if (expected !== undefined) return answer.computed === expected ? 'confirmed' : 'auditor_failed_canary';
  return answer.computed === task.claimed ? 'confirmed' : 'disputed';
}

/**
 * Should this chunk be audited? Verifiable from the beacon: nobody knows in
 * advance what will be checked, anyone can confirm it afterwards.
 * Probability grows with value: base `rateBp`, always if `value >= alwaysAbove`.
 */
export function shouldAudit(beaconValue: string, chunkId: string, rateBp: number, value = 0, alwaysAbove = Infinity): boolean {
  if (value >= alwaysAbove) return true;
  return new Rng(seedFrom(beaconValue, chunkId)).chance(Math.min(BP, rateBp));
}

/**
 * Probability (0..1) that a cheater trying `attempts` times is never caught
 * with an audit rate of `rateBp`.
 */
export function evasionProbability(attempts: number, rateBp: number): number {
  return Math.pow(1 - rateBp / BP, attempts);
}

// ---------------------------------------------------------------------------
// Bisection disputes (Arbitrum-style interactive fraud proofs)
// ---------------------------------------------------------------------------

/** A party in a dispute: answers "what was your state hash at tick t?". */
export interface DisputeParty {
  hashAt(tick: number): string | Promise<string>;
}

/**
 * Finds the FIRST tick where two parties disagree, asking only O(log n) questions.
 * Precondition: they agree at `agreedTick` and disagree at `disputedTick`.
 *
 * @returns the first divergent tick (in `(agreedTick, disputedTick]`) and the
 *          number of rounds used.
 */
export async function findDivergence(
  agreedTick: number,
  disputedTick: number,
  a: DisputeParty,
  b: DisputeParty,
): Promise<{ tick: number; rounds: number }> {
  let lo = agreedTick, hi = disputedTick, rounds = 0;
  while (hi - lo > 1) {
    const mid = lo + Math.floor((hi - lo) / 2);
    const [ha, hb] = await Promise.all([a.hashAt(mid), b.hashAt(mid)]);
    rounds++;
    if (ha === hb) lo = mid;
    else hi = mid;
  }
  return { tick: hi, rounds };
}

/** Result of an arbitration. */
export type ArbitrationResult = 'a' | 'b' | 'neither' | 'bad_snapshot';

/**
 * Arbitrates a single tick: the hub replays ONLY the divergent tick and sees
 * who told the truth. Cheap enough to run centrally for every dispute.
 *
 * @param before snapshot at tick `t-1`, provided by either party.
 * @param agreedHash hash both parties agreed on at `t-1` (protects against a fake snapshot).
 * @param inputs actions of tick `t` (from signed inputs).
 * @param claims what each party claimed at tick `t`.
 */
export function arbitrateStep<S, I>(
  sim: ReplayableSim<S, I>,
  before: S,
  agreedHash: string,
  inputs: readonly I[],
  claims: { a: string; b: string },
): ArbitrationResult {
  if (hashValue(before) !== agreedHash) return 'bad_snapshot';
  sim.restore(before);
  sim.applyInputs(inputs);
  sim.step();
  const truth = hashValue(sim.snapshot());
  return truth === claims.a ? 'a' : truth === claims.b ? 'b' : 'neither';
}
