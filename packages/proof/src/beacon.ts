// Mesh2Play — developed by Serot.Dev — MIT License
import { bytesToHex, hexToBytes, randomBytes } from '@noble/hashes/utils.js';
import { sha256 } from './crypto';

/**
 * Sealed randomness beacon (hash chain).
 *
 * The hub secretly builds `s0 ← H(s1) ← H(s2) ← … ← H(sN)` and only publishes
 * `s0` (the commitment). Every epoch reveals the next value.
 * - Nobody can predict the next epoch's value (it would require inverting SHA-256).
 * - Anyone can verify a revealed value: `H(new) === previous`.
 *
 * Those values seed drops, hits and sortitions, so nobody can choose or
 * foresee outcomes.
 *
 * @example
 * ```ts
 * const beacon = HashChainBeacon.create(10_000);           // hub (secret)
 * const verifier = new BeaconVerifier(beacon.commitment);  // any node
 * verifier.accept(1, beacon.reveal(1));                    // true
 * ```
 */
export class HashChainBeacon {
  private constructor(private readonly chain: string[]) {}

  /** Builds a chain of `epochs` epochs from a secret seed. */
  static create(epochs: number, secretSeed: string = bytesToHex(randomBytes(32))): HashChainBeacon {
    const chain = new Array<string>(epochs + 1);
    chain[epochs] = sha256(secretSeed);
    for (let i = epochs - 1; i >= 0; i--) chain[i] = sha256(hexToBytes(chain[i + 1]!));
    return new HashChainBeacon(chain);
  }

  /** Public initial value (epoch 0). Publish it in advance. */
  get commitment(): string {
    return this.chain[0]!;
  }

  /** Number of available epochs. */
  get epochs(): number {
    return this.chain.length - 1;
  }

  /** Reveals an epoch's value (only the hub can). */
  reveal(epoch: number): string {
    const v = this.chain[epoch];
    if (v === undefined) throw new RangeError(`Epoch out of range: ${epoch}`);
    return v;
  }
}

/** Verifies values revealed by a {@link HashChainBeacon} without knowing the secret. */
export class BeaconVerifier {
  private known = new Map<number, string>();
  private latest = 0;

  /**
   * @param maxGap most epochs one value may skip ahead (default 100,000): each skipped epoch is
   * one hash, and a value claimed for epoch 10^12 used to freeze the verifier for hours.
   */
  constructor(commitment: string, private readonly maxGap = 100_000) {
    this.known.set(0, commitment);
  }

  /**
   * Accepts an epoch's value if it links to the latest known one.
   * It comes in lowercase, the only way to write it: `AB` and `ab` are the same bytes but seed other
   * draws, so whoever passed it on could choose among them. Skipped epochs are fine (the hash is applied as many times as needed), up to `maxGap`.
   */
  accept(epoch: number, value: string): boolean {
    if (!Number.isSafeInteger(epoch) || epoch < 0 || typeof value !== 'string' || !/^[0-9a-f]{64}$/.test(value)) return false;
    if (epoch <= this.latest) return this.known.get(epoch) === value;
    if (epoch - this.latest > this.maxGap) return false;
    let h = value;
    try {
      for (let i = epoch; i > this.latest; i--) h = sha256(hexToBytes(h));
    } catch {
      return false;
    }
    if (h !== this.known.get(this.latest)) return false;
    this.known.set(epoch, value);
    this.latest = epoch;
    return true;
  }

  /** Value of an already verified epoch. */
  get(epoch: number): string | undefined {
    return this.known.get(epoch);
  }

  get latestEpoch(): number {
    return this.latest;
  }
}
