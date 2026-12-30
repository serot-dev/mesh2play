// Mesh2Play — developed by Serot.Dev — MIT License
import { checkpointId, verifyCheckpoint, type SignedCheckpoint } from './checkpoint';
import { vrfProve, vrfVerify } from './vrf';

/** What is being drawn: the judges of one match in one epoch, from the beacon's value for it. */
export interface Draw {
  beacon: string;
  /** The match's number. */
  match: number;
  epoch: number;
}

/** A node's private lottery ticket for a {@link Draw}. */
export interface SortitionTicket {
  node: string;
  match: number;
  epoch: number;
  weight: number;
  /** VRF proof (hex). */
  proof: string;
  /** Score: lower wins. A whole number as text (it does not fit in a `number`). */
  score: string;
}

const sortitionInput = (d: Draw) => `mesh2play/sortition/${d.beacon}/${d.match}/${d.epoch}`;

function scoreOf(output: string, weight: number): bigint {
  // First 8 bytes of the VRF output as an unsigned integer, divided by weight:
  // more weight → lower (better) score on average.
  return (BigInt(`0x${output.slice(0, 16)}`) << 16n) / BigInt(Math.max(1, Math.floor(weight)));
}

/**
 * PRIVATE sortition (VRF, Algorand-style). Each node computes its ticket
 * locally; nobody knows who will judge until the tickets are
 * revealed, so the judges cannot be bribed or attacked in advance.
 * The `size` tickets with the lowest score win.
 *
 * @example
 * ```ts
 * const draw = { beacon: beaconValue, match: matchNumber, epoch };
 * broadcast(sortitionTicket(mySecretKey, myPublicKey, draw, myWeight));
 * const judges = resolveSortition(receivedTickets, draw, 3, weightOf);
 * ```
 */
export function sortitionTicket(secretKey: string, node: string, draw: Draw, weight: number): SortitionTicket {
  const { output, proof } = vrfProve(secretKey, sortitionInput(draw));
  return { node, match: draw.match, epoch: draw.epoch, weight, proof, score: scoreOf(output, weight).toString() };
}

/** Verifies a ticket for this draw (proof and score). `weightOf` must return the weight the hub knows for that node. */
export function verifyTicket(t: SortitionTicket, draw: Draw, weightOf: (node: string) => number): boolean {
  // (A valid ticket of another match or epoch does not count here: a node could try many and show its best.)
  if (t.match !== draw.match || t.epoch !== draw.epoch) return false;
  const w = weightOf(t.node);
  if (!(w > 0) || w !== t.weight) return false;
  const out = vrfVerify(t.node, sortitionInput(draw), t.proof);
  return out !== null && scoreOf(out, w).toString() === t.score;
}

/** Picks the winners among received tickets: valid ones with the lowest scores (ties by node id). */
export function resolveSortition(
  tickets: readonly SortitionTicket[],
  draw: Draw,
  size: number,
  weightOf: (node: string) => number,
): SortitionTicket[] {
  // One per node, the first that is valid: a false one sent in its name does not take its place.
  const valid = new Map<string, SortitionTicket>();
  for (const t of tickets) if (!valid.has(t.node) && verifyTicket(t, draw, weightOf)) valid.set(t.node, t);
  return [...valid.values()]
    .sort((a, b) => {
      const d = BigInt(a.score) - BigInt(b.score);
      return d < 0n ? -1 : d > 0n ? 1 : a.node < b.node ? -1 : 1;
    })
    .slice(0, size);
}

/**
 * Latency-aware weight: keeps the base weight for nodes at or under
 * `targetMs` and reduces it smoothly above (never below 1).
 *
 * Feed it {@link measuredRtt}, never an RTT a node reports about itself:
 * a node that lies about being close would win far more seats.
 */
export function latencyWeight(baseWeight: number, rttMs: number, targetMs = 60): number {
  if (rttMs <= targetMs) return baseWeight;
  return Math.max(1, Math.floor((baseWeight * targetMs) / rttMs));
}

/**
 * RTT of a candidate as measured by OTHERS (e.g. the players of the match,
 * each timing their own ping). Returns the median, so a few colluding
 * measurers cannot pull it down; with fewer than `minSamples` it returns
 * `Infinity` (lowest weight) instead of trusting too little evidence.
 */
export function measuredRtt(samples: readonly number[], minSamples = 3): number {
  const ok = samples.filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  if (ok.length < minSamples) return Infinity;
  const m = ok.length >> 1;
  return ok.length % 2 ? ok[m]! : Math.round((ok[m - 1]! + ok[m]!) / 2);
}

/**
 * Candidates, the nearest to everyone first: by the median RTT the OTHER players
 * measured to each one ({@link measuredRtt}), then by id. Whoever leads a shared
 * thing sets everyone's latency to it (press → seen = RTT to its leader + one tick):
 * give a `Committee` this order as each candidate's `rank`.
 *
 * @example
 * ```ts
 * rankByRtt({ ana: [30, 42, 28], bob: [90, 110, 95], cai: [45, 50, 39] }); // ['ana', 'cai', 'bob']
 * ```
 */
export function rankByRtt(samples: Readonly<Record<string, readonly number[]>>, minSamples = 3): string[] {
  const rtt = new Map(Object.entries(samples).map(([id, s]) => [id, measuredRtt(s, minSamples)]));
  return [...rtt.keys()].sort((a, b) => rtt.get(a)! - rtt.get(b)! || (a < b ? -1 : a > b ? 1 : 0));
}

/** Result of a tribunal vote. */
export interface Verdict {
  /** `true` if a strict majority agrees on the same checkpoint. */
  agreed: boolean;
  /** Winning checkpoint id. */
  winner?: string;
  /** Nodes that voted with the majority. */
  majority: string[];
  /** Nodes that voted otherwise (suspects). */
  dissenters: string[];
  /** Invalid votes (bad signature, non-members, duplicates). */
  invalid: string[];
}

/**
 * Counts the votes (signed checkpoints) of a tribunal for one tick.
 * Honest nodes compute exactly the same thing, so comparing hashes is enough.
 */
export function tallyVotes(members: readonly string[], votes: readonly SignedCheckpoint[]): Verdict {
  const allowed = new Set(members);
  const seen = new Set<string>();
  const byId = new Map<string, string[]>();
  const invalid: string[] = [];
  for (const v of votes) {
    if (!allowed.has(v.node) || seen.has(v.node) || !verifyCheckpoint(v)) {
      invalid.push(v.node);
      continue;
    }
    seen.add(v.node);
    const id = checkpointId(v.checkpoint);
    byId.set(id, [...(byId.get(id) ?? []), v.node]);
  }
  let winner: string | undefined, majority: string[] = [];
  for (const [id, nodes] of byId) if (nodes.length > majority.length) [winner, majority] = [id, nodes];
  const agreed = majority.length * 2 > allowed.size; // a member listed twice is one member
  const dissenters = [...seen].filter((n) => !majority.includes(n));
  return {
    agreed,
    winner: agreed ? winner : undefined,
    majority: agreed ? majority : [],
    dissenters: agreed ? dissenters : [],
    invalid,
  };
}
