// Mesh2Play — developed by Serot.Dev — MIT License
import { ED25519_TORSION_SUBGROUP, ed25519 } from '@noble/curves/ed25519.js';
import { bytesToNumberLE, equalBytes } from '@noble/curves/utils.js';
import { sha256 as nobleSha256, sha512 } from '@noble/hashes/sha2.js';
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { canonicalJson } from '@mesh2play/core';

/** Ed25519 key pair in hex. The secret key must never leave the device. */
export interface KeyPair {
  publicKey: string;
  secretKey: string;
}

/** SHA-256 of a string or bytes, in hex. */
export function sha256(data: string | Uint8Array): string {
  return bytesToHex(nobleSha256(typeof data === 'string' ? utf8ToBytes(data) : data));
}

/** SHA-256 of the canonical JSON of a value (same fingerprint on every machine). */
export function hashValue(value: unknown): string {
  return sha256(canonicalJson(value));
}

/** Generates a new key pair (OS cryptographic randomness). */
export function generateKeyPair(): KeyPair {
  const sk = ed25519.utils.randomSecretKey();
  return { secretKey: bytesToHex(sk), publicKey: bytesToHex(ed25519.getPublicKey(sk)) };
}

/** Public key derived from a secret key. */
export function publicKeyOf(secretKey: string): string {
  return bytesToHex(ed25519.getPublicKey(hexToBytes(secretKey)));
}

/** Signs a value (its canonical JSON). Returns the signature in hex. */
export function signValue(secretKey: string, value: unknown): string {
  return bytesToHex(ed25519.sign(utf8ToBytes(canonicalJson(value)), hexToBytes(secretKey)));
}

/** Minimal shape of `node:crypto` used for the native fast path. */
interface NodeCrypto {
  createPublicKey(o: { key: Uint8Array; format: 'der'; type: 'spki' }): unknown;
  verify(alg: null, data: Uint8Array, key: unknown, sig: Uint8Array): boolean;
}
// Native Ed25519 (OpenSSL) when running on Node ≥ 22.3 — ~10× faster than pure
// JS, which matters for hubs verifying many receipts. Browsers use @noble.
const nodeCrypto = (globalThis as { process?: { getBuiltinModule?: (m: string) => unknown } }).process?.getBuiltinModule?.('node:crypto') as
  | NodeCrypto
  | undefined;
const SPKI_PREFIX = /* @__PURE__ */ hexToBytes('302a300506032b6570032100');

/** At most this many public keys are kept ready to check with. */
const MAX_KEYS = 10_000;
type Point = InstanceType<typeof ed25519.Point>;
interface PublicKey {
  readonly point: Point;
  /** For Node's own cryptography, and for the browser's (null: it has no Ed25519). */
  native?: unknown;
  subtle?: Promise<CryptoKey | null>;
}
const keys = new Map<string, PublicKey>();

/** Throws for what is no sound key: badly written, or of small order (its "signatures" fit any message). */
function publicKeyFrom(hex: string): PublicKey {
  let key = keys.get(hex);
  if (!key) {
    const point = ed25519.Point.fromBytes(hexToBytes(hex));
    if (point.isSmallOrder()) throw new Error('not a sound public key');
    if (keys.size >= MAX_KEYS) keys.clear();
    keys.set(hex, (key = { point }));
  }
  return key;
}

/** The 64 bytes of a signature. Its first half is a point, and one of small order says nothing of who signed. */
function signatureFrom(hex: string): Uint8Array<ArrayBuffer> {
  const sig = hexToBytes(hex) as Uint8Array<ArrayBuffer>;
  if (sig.length !== 64 || ED25519_TORSION_SUBGROUP.includes(bytesToHex(sig.subarray(0, 32)))) throw new Error('not a sound signature');
  return sig;
}

/** RFC 8032, as OpenSSL and libsodium check it: `S·B − k·A` has to be `R`, byte by byte. */
function verifyHere(sig: Uint8Array, msg: Uint8Array, pk: Uint8Array, key: Point): boolean {
  const { Point } = ed25519, { n } = Point.CURVE();
  const R = sig.subarray(0, 32), S = bytesToNumberLE(sig.subarray(32));
  if (S >= n) return false;
  const k = bytesToNumberLE(sha512(concatBytes(R, pk, msg))) % n;
  return equalBytes(Point.BASE.multiplyUnsafe(S).subtract(key.multiplyUnsafe(k)).toBytes(), R);
}

/**
 * As `verifyValue`, away from the page's thread where the browser can (its own cryptography: a
 * tenth of the time, and no frame waits for it). For whatever can wait a moment for the answer.
 */
export async function verifyValueLater(publicKey: string, value: unknown, signature: string): Promise<boolean> {
  const subtle = globalThis.crypto?.subtle;
  if (!nodeCrypto && subtle) {
    try {
      const sig = signatureFrom(signature), msg = utf8ToBytes(canonicalJson(value)) as Uint8Array<ArrayBuffer>, key = publicKeyFrom(publicKey);
      const own = await (key.subtle ??= subtle.importKey('raw', hexToBytes(publicKey) as Uint8Array<ArrayBuffer>, 'Ed25519', false, ['verify']).catch(() => null));
      if (own && (await subtle.verify('Ed25519', own, sig, msg))) return true;
    } catch {
      // (Not a key, a signature or JSON: `verifyValue` says so.)
    }
  }
  // (Not there, or it says no: `verifyValue` has the last word, the same on every machine.)
  return verifyValue(publicKey, value, signature);
}

/**
 * Checks a signature. Never throws: corrupt data → `false`. Browsers, Node and the PHP hub give the
 * same answer, also for the odd signatures that only a cheat would make: two machines that disagreed
 * on one would hold two different states.
 */
export function verifyValue(publicKey: string, value: unknown, signature: string): boolean {
  try {
    const sig = signatureFrom(signature), msg = utf8ToBytes(canonicalJson(value)), pk = hexToBytes(publicKey), key = publicKeyFrom(publicKey);
    if (!nodeCrypto) return verifyHere(sig, msg, pk, key.point);
    key.native ??= nodeCrypto.createPublicKey({ key: concatBytes(SPKI_PREFIX, pk), format: 'der', type: 'spki' });
    return nodeCrypto.verify(null, msg, key.native, sig);
  } catch {
    return false;
  }
}
