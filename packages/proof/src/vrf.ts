// Mesh2Play — developed by Serot.Dev — MIT License
import { ed25519 } from '@noble/curves/ed25519.js';
import { sha512 } from '@noble/hashes/sha2.js';
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';

/**
 * Verifiable Random Function: ECVRF-EDWARDS25519-SHA512-TAI (RFC 9381).
 *
 * With a secret key, `vrfProve` turns any input into an unpredictable output
 * plus a proof. Anyone with the public key can check that the output is the
 * ONLY valid one for that input. Nobody (not even the key owner) can choose it.
 *
 * Mesh2Play uses it for private sortition: every node learns on its own whether it
 * was drawn as a judge, and nobody else knows until the node reveals it.
 * Keys are regular Ed25519 keys (same as {@link generateKeyPair}).
 */

const Point = /* @__PURE__ */ (() => ed25519.Point)();
const N = /* @__PURE__ */ (() => Point.CURVE().n)();
const SUITE = 0x03;
const C_LEN = 16;

const le = (b: Uint8Array): bigint => {
  let v = 0n;
  for (let i = b.length - 1; i >= 0; i--) v = (v << 8n) | BigInt(b[i]!);
  return v;
};
const toLe = (v: bigint, len: number): Uint8Array => {
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
};
const mod = (a: bigint) => ((a % N) + N) % N;
const bytesOf = (v: string | Uint8Array) => (typeof v === 'string' ? utf8ToBytes(v) : v);

type EdPoint = InstanceType<typeof Point>;

/** RFC 9381 §5.4.1.1: try-and-increment encode-to-curve. */
function encodeToCurve(pk: Uint8Array, alpha: Uint8Array): EdPoint {
  for (let ctr = 0; ctr < 256; ctr++) {
    const h = sha512(concatBytes(Uint8Array.of(SUITE, 0x01), pk, alpha, Uint8Array.of(ctr, 0x00)));
    try {
      const p = Point.fromBytes(h.subarray(0, 32), false).clearCofactor();
      if (!p.is0()) return p;
    } catch {
      /* not a valid point: try the next counter */
    }
  }
  throw new Error('VRF: encode_to_curve failed');
}

/** RFC 9381 §5.4.3: challenge generation. */
function challenge(points: EdPoint[]): bigint {
  const h = sha512(concatBytes(Uint8Array.of(SUITE, 0x02), ...points.map((p) => p.toBytes()), Uint8Array.of(0x00)));
  return le(h.subarray(0, C_LEN));
}

/** RFC 9381 §5.2: proof → 64-byte output. */
function proofToHash(gamma: EdPoint): Uint8Array {
  return sha512(concatBytes(Uint8Array.of(SUITE, 0x03), gamma.clearCofactor().toBytes(), Uint8Array.of(0x00)));
}

/** VRF output and proof (hex). */
export interface VrfResult {
  /** 64-byte pseudo-random output (hex). */
  output: string;
  /** 80-byte proof (hex). */
  proof: string;
}

/**
 * Produces the VRF output and proof for `input` with an Ed25519 secret key (hex).
 *
 * @example
 * ```ts
 * const { output, proof } = vrfProve(secretKey, `judges:${epoch}:${match}`);
 * vrfVerify(publicKey, `judges:${epoch}:${match}`, proof); // → output
 * ```
 */
export function vrfProve(secretKey: string, input: string | Uint8Array): VrfResult {
  const { prefix, scalar: x, pointBytes: pk } = ed25519.utils.getExtendedPublicKey(hexToBytes(secretKey));
  const H = encodeToCurve(pk, bytesOf(input));
  const gamma = H.multiply(x);
  const k = mod(le(sha512(concatBytes(prefix, H.toBytes()))));
  const c = challenge([Point.fromBytes(pk), H, gamma, Point.BASE.multiply(k), H.multiply(k)]);
  const s = mod(k + c * x);
  const proof = concatBytes(gamma.toBytes(), toLe(c, C_LEN), toLe(s, 32));
  return { output: bytesToHex(proofToHash(gamma)), proof: bytesToHex(proof) };
}

/**
 * Verifies a VRF proof. Returns the output (hex) if valid, or `null`.
 * Never throws on malformed input.
 */
export function vrfVerify(publicKey: string, input: string | Uint8Array, proof: string): string | null {
  try {
    const pkBytes = hexToBytes(publicKey);
    const Y = Point.fromBytes(pkBytes, false);
    if (Y.isSmallOrder()) return null; // validate_key
    const pi = hexToBytes(proof);
    if (pi.length !== 32 + C_LEN + 32) return null;
    const gamma = Point.fromBytes(pi.subarray(0, 32), false);
    const c = le(pi.subarray(32, 32 + C_LEN));
    const s = le(pi.subarray(32 + C_LEN));
    if (s >= N) return null;
    const H = encodeToCurve(pkBytes, bytesOf(input));
    const U = Point.BASE.multiplyUnsafe(s).subtract(Y.multiplyUnsafe(c));
    const V = H.multiplyUnsafe(s).subtract(gamma.multiplyUnsafe(c));
    if (challenge([Y, H, gamma, U, V]) !== c) return null;
    return bytesToHex(proofToHash(gamma));
  } catch {
    return null;
  }
}
