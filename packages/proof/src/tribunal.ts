// Mesh2Play — developed by Serot.Dev — MIT License
import { BP, Rng, seedFrom } from '@mesh2play/core';
import { checkpointId, verifyCheckpoint, type SignedCheckpoint } from './checkpoint';
import { vrfProve, vrfVerify } from './vrf';

/** Candidate node for a tribunal. */
export interface NodeCandidate {
  /** Node public key. */
  id: string;
  /** Lottery weight (reputation, connection quality…). Integer > 0. */
  weight: number;
  /** Region / virtual server of the node. */
  region?: string;
  /** Owner account (a node never judges sectors where its account plays). */
  account?: string;
}

/** Options for choosing a tribunal. */
export interface SelectOptions {
  /** Tribunal size (default 3). */
  size?: number;
  /** Only nodes from this region (keeps ping low). */
  region?: string;
  /** Excluded accounts (those that play in it, their guild…). */
  excludeAccounts?: Iterable<string>;
}

/**
 * PUBLIC sortition: picks the judges of a match (`sector`: its number) with a weighted, verifiable
 * draw from the beacon value. Anyone can repeat it.
 * Prefer {@link sortitionTicket} (private) when nodes could be targeted in advance.
 */
export function selectTribunal(
  beaconValue: string,
  sector: number,
  candidates: readonly NodeCandidate[],
  o: SelectOptions = {},
): NodeCandidate[] {
  const excluded = new Set(o.excludeAccounts ?? []);
  // Canonical order by id so the draw does not depend on arrival order.
  let pool = candidates
    .filter((c) => c.weight > 0 && (!o.region || c.region === o.region) && !(c.account && excluded.has(c.account)))
    .slice()
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const rng = new Rng(seedFrom(beaconValue, sector));
  const out: NodeCandidate[] = [];
  const size = o.size ?? 3;
  // Whole weights (a fractional reputation counts down to the unit below); a pool whose total is
  // past 2^32 draws with a fraction of the total instead of `int` (which allows 2^32 values).
  pool = pool.map((c) => ({ ...c, weight: Math.floor(c.weight) })).filter((c) => c.weight >= 1);
  while (out.length < size && pool.length) {
    const total = pool.reduce((n, c) => n + c.weight, 0);
    let roll = total <= 4294967296 ? rng.int(1, total) : Math.floor(rng.float() * total) + 1;
    const idx = pool.findIndex((c) => (roll -= c.weight) <= 0);
    const won = pool[idx]!;
    out.push(won);
    // One seat per node and per account: a node listed twice, or a second key of the same account,
    // took another seat, and the hub refuses such a tribunal (one account per seat): it never reached quorum.
    pool = pool.filter((c) => c.id !== won.id && !(won.account && c.account === won.account));
  }
  return out;
}

/** A node's private lottery ticket for a sector and epoch. */
export interface SortitionTicket {
  node: string;
  sector: number;
  epoch: number;
  weight: number;
  /** VRF proof (hex). */
  proof: string;
  /** Score: lower wins. Decimal string of an integer (BigInt-safe, JSON-safe). */
  score: string;
}

const sortitionInput = (beaconValue: string, sector: number, epoch: number) => `mesh2play/sortition/${beaconValue}/${sector}/${epoch}`;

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
 * const t = sortitionTicket(mySecretKey, myPublicKey, beaconValue, matchNumber, epoch, myWeight);
 * if (t.score < announceThreshold) broadcast(t);         // optional pre-filter
 * const judges = resolveSortition(receivedTickets, beaconValue, 3, weightOf);
 * ```
 */
export function sortitionTicket(
  secretKey: string,
  node: string,
  beaconValue: string,
  sector: number,
  epoch: number,
  weight: number,
): SortitionTicket {
  const { output, proof } = vrfProve(secretKey, sortitionInput(beaconValue, sector, epoch));
  return { node, sector, epoch, weight, proof, score: scoreOf(output, weight).toString() };
}

/** Verifies a ticket (proof and score). `weightOf` must return the weight the hub knows for that node. */
export function verifyTicket(t: SortitionTicket, beaconValue: string, weightOf: (node: string) => number): boolean {
  const w = weightOf(t.node);
  if (w <= 0 || w !== t.weight) return false;
  const out = vrfVerify(t.node, sortitionInput(beaconValue, t.sector, t.epoch), t.proof);
  return out !== null && scoreOf(out, w).toString() === t.score;
}

/** Picks the winners among received tickets: valid ones with the lowest scores (ties by node id). */
export function resolveSortition(
  tickets: readonly SortitionTicket[],
  beaconValue: string,
  size: number,
  weightOf: (node: string) => number,
): SortitionTicket[] {
  const seen = new Set<string>();
  return tickets
    .filter((t) => !seen.has(t.node) && seen.add(t.node) && verifyTicket(t, beaconValue, weightOf))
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

/**
 * "Shadow member": should a judge of yours secretly join these as an extra,
 * invisible replica? Verifiable afterwards from the beacon, unpredictable before.
 */
export function shadowMembership(beaconValue: string, sector: number, rateBp: number): boolean {
  return new Rng(seedFrom('shadow', beaconValue, sector)).chance(Math.min(BP, rateBp));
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
