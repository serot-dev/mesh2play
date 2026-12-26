// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Reputation of nodes and auditors. Decides who may be drawn as a judge, and with what weight.
 * Integer values and simple, tunable rules. Only what was proven takes any: another answer than
 * most may come from a slow or badly connected node, not from a cheat.
 */
export interface ReputationRules {
  /** Points for agreeing with the majority / confirming an audit. */
  agree: number;
  /** Points for failing a canary or being proven to lie (an audit run again, a signed contradiction). */
  caught: number;
  /** Minimum to be drawn as a judge. */
  minToJudge: number;
  /** Cap (nobody becomes untouchable). */
  max: number;
}

/** Default reputation rules. */
export const DEFAULT_REPUTATION: ReputationRules = { agree: 1, caught: -1000, minToJudge: 100, max: 10_000 };

/** Things that change a node reputation. */
export type ReputationEvent = 'agree' | 'caught';

/** In-memory reputation book (persist it in your database). */
export class ReputationBook {
  private scores = new Map<string, number>();

  constructor(readonly rules: ReputationRules = DEFAULT_REPUTATION) {}

  get(node: string): number {
    return this.scores.get(node) ?? 0;
  }

  record(node: string, event: ReputationEvent): number {
    const v = Math.min(this.rules.max, this.get(node) + this.rules[event]);
    this.scores.set(node, v);
    return v;
  }

  /** May this node be drawn as a judge? */
  canJudge(node: string): boolean {
    return this.get(node) >= this.rules.minToJudge;
  }

  /** Its weight in the draw: 0 if it cannot judge. */
  weight(node: string): number {
    return this.canJudge(node) ? this.get(node) : 0;
  }
}
