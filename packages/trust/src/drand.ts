// Mesh2Play — developed by Serot.Dev — MIT License
import { bls12_381 as bls } from '@noble/curves/bls12-381.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';

/** Public parameters of a drand chain (from `GET /{chain}/info`). */
export interface DrandChain {
  /** BLS public key on G2 (hex, 96 bytes). */
  publicKey: string;
  /** Unix seconds of round 1. */
  genesisTime: number;
  /** Seconds between rounds. */
  period: number;
}

/** A drand beacon round (from `GET /{chain}/public/{round}`). */
export interface DrandRound {
  round: number;
  randomness: string;
  signature: string;
}

/**
 * The League of Entropy "quicknet" chain (scheme `bls-unchained-g1-rfc9380`,
 * one value every 3 s). Run by independent organisations: nobody — not even
 * the game's operator — can predict or bias its values.
 */
export const DRAND_QUICKNET: DrandChain & { hash: string } = {
  hash: '52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971',
  publicKey:
    '83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a',
  genesisTime: 1692803367,
  period: 3,
};

const DST = 'BLS_SIG_BLS12381G1_XMD:SHA-256_SSWU_RO_NUL_';

/**
 * Verifies drand beacons offline (scheme `bls-unchained-g1-rfc9380`):
 * signature = BLS over sha256(round as 8-byte big-endian), and
 * randomness = sha256(signature). A node that receives a beacon value from
 * a peer, the hub or a CDN can check it with the chain's public key alone —
 * so sortition seeds cannot be forged by whoever relays them.
 *
 * Cost: one pairing check (~2–5 ms); cache verified rounds.
 */
export class DrandVerifier {
  private readonly cache = new Map<number, string>();

  constructor(readonly chain: DrandChain = DRAND_QUICKNET) {}

  /** Round that is current at `timeMs` (Unix ms). */
  roundAt(timeMs: number): number {
    const t = Math.floor(timeMs / 1000) - this.chain.genesisTime;
    return t < 0 ? 0 : Math.floor(t / this.chain.period) + 1;
  }

  /** Unix ms at which `round` is published. */
  timeOf(round: number): number {
    return (this.chain.genesisTime + (round - 1) * this.chain.period) * 1000;
  }

  /** Returns the verified randomness, or null when the round is forged. */
  verify(r: DrandRound): string | null {
    const cached = this.cache.get(r.round);
    if (cached) return cached === r.randomness ? cached : null;
    try {
      if (!Number.isSafeInteger(r.round) || r.round < 1) return null;
      const sig = hexToBytes(r.signature);
      if (bytesToHex(sha256(sig)) !== r.randomness) return null;
      const round = new Uint8Array(8);
      new DataView(round.buffer).setBigUint64(0, BigInt(r.round));
      const ss = bls.shortSignatures;
      const ok = ss.verify(ss.Signature.fromHex(r.signature), ss.hash(sha256(round), DST), bls.G2.Point.fromHex(this.chain.publicKey));
      if (!ok) return null;
      if (this.cache.size > 1024) this.cache.clear();
      this.cache.set(r.round, r.randomness);
      return r.randomness;
    } catch {
      return null;
    }
  }
}
