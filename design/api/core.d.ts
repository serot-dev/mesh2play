// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Design contract for 0.5: what `@mesh2play/core` adds. Everything it has today stays
 * (hashing, `Rng`, deterministic math, `FixedLoop`, `EventBus`, `VERSION`).
 */

/** A deterministic random source, as `Rng` today. */
export interface Random {
  /** A number in [0, 1). */
  next(): number;
  /** A whole number in [min, max]. */
  int(min: number, max: number): number;
}

/**
 * Rendezvous (highest random weight) hashing: the `k` candidates with the highest score for
 * `key`, weighted by capacity. Every device gets the same answer without asking anyone, and
 * removing a candidate only moves what it had, spread over the rest.
 */
export declare function rendezvous<T>(
  key: string,
  candidates: readonly T[],
  k: number,
  id: (c: T) => string,
  weight?: (c: T) => number,
): T[];

/** Power of two choices: two candidates drawn at random, the less loaded of the two. */
export declare function twoChoices<T>(candidates: readonly T[], load: (c: T) => number, random: Random): T | undefined;

/** A hybrid logical clock reading: orders events by when they happened, compact and monotonic. */
export interface Hlc {
  readonly wall: number;
  readonly count: number;
  readonly node: string;
}

/** Hybrid logical clock of one device. */
export declare class HybridClock {
  constructor(node: string, now?: () => number);
  /** A reading for a local event. */
  now(): Hlc;
  /** Merges a remote reading; returns the reading for its receipt. */
  receive(remote: Hlc): Hlc;
  /** Negative, zero or positive, as `a` happened before, with or after `b`. */
  static compare(a: Hlc, b: Hlc): number;
}

/** Distinct count in fixed size (about 1 % error); two of them merge into one. */
export declare class HyperLogLog {
  constructor(precision?: number);
  add(item: string): void;
  merge(other: HyperLogLog): void;
  count(): number;
  bytes(): Uint8Array;
  static from(bytes: Uint8Array): HyperLogLog;
}

/** Frequency estimates in fixed size (never under the true count); two of them merge into one. */
export declare class CountMin {
  constructor(width?: number, depth?: number);
  add(item: string, n?: number): void;
  merge(other: CountMin): void;
  estimate(item: string): number;
  bytes(): Uint8Array;
  static from(bytes: Uint8Array): CountMin;
}

/** Fixed-bucket histogram for percentiles (latency); two of them merge into one. */
export declare class Histogram {
  constructor(bounds: readonly number[]);
  add(value: number): void;
  merge(other: Histogram): void;
  quantile(q: number): number;
  bytes(): Uint8Array;
}

/** Bloom filter: the signed list of banned keys travels through the mesh in this form. */
export declare class Bloom {
  static of(items: readonly string[], falsePositive: number): Bloom;
  /** False means certainly not in the list; true is confirmed with the hub. */
  has(item: string): boolean;
  bytes(): Uint8Array;
  static from(bytes: Uint8Array): Bloom;
}
