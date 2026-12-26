// Mesh2Play — developed by Serot.Dev — MIT License
import { ed25519 } from '@noble/curves/ed25519.js';
import { sha256 as nobleSha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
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
const keyCache = new Map<string, unknown>();

/** Keys as the browser's own cryptography takes them; null: it has no Ed25519, or this is no sound key. */
const subtleKeys = new Map<string, Promise<CryptoKey | null>>();

function subtleKey(publicKey: string): Promise<CryptoKey | null> {
  let key = subtleKeys.get(publicKey);
  if (!key) {
    if (subtleKeys.size > 10_000) subtleKeys.clear();
    key = (async () => {
      const raw = hexToBytes(publicKey);
      // (A key of small order would sign anything: `verifyValue` refuses it.)
      if (ed25519.Point.fromBytes(raw).isSmallOrder()) return null;
      return globalThis.crypto.subtle.importKey('raw', raw as Uint8Array<ArrayBuffer>, 'Ed25519', false, ['verify']);
    })().catch(() => null);
    subtleKeys.set(publicKey, key);
  }
  return key;
}

/**
 * As `verifyValue`, away from the page's thread where the browser can (its own cryptography: a
 * tenth of the time, and no frame waits for it). For whatever can wait a moment for the answer.
 */
export async function verifyValueLater(publicKey: string, value: unknown, signature: string): Promise<boolean> {
  if (!nodeCrypto && globalThis.crypto?.subtle) {
    try {
      const key = await subtleKey(publicKey);
      if (key && (await globalThis.crypto.subtle.verify('Ed25519', key, hexToBytes(signature) as Uint8Array<ArrayBuffer>, utf8ToBytes(canonicalJson(value)) as Uint8Array<ArrayBuffer>))) return true;
    } catch {
      // (Not a signature, or not JSON: `verifyValue` says so.)
    }
  }
  // (Not there, or it says no: `verifyValue` has the last word, the same on every machine.)
  return verifyValue(publicKey, value, signature);
}

/** Checks a signature. Never throws: corrupt data → `false`. */
export function verifyValue(publicKey: string, value: unknown, signature: string): boolean {
  try {
    const sig = hexToBytes(signature), msg = utf8ToBytes(canonicalJson(value)), pk = hexToBytes(publicKey);
    if (nodeCrypto && pk.length === 32 && sig.length === 64) {
      let key = keyCache.get(publicKey);
      if (!key) {
        const der = new Uint8Array(44);
        der.set(SPKI_PREFIX);
        der.set(pk, 12);
        key = nodeCrypto.createPublicKey({ key: der, format: 'der', type: 'spki' });
        if (keyCache.size > 10_000) keyCache.clear();
        keyCache.set(publicKey, key);
      }
      return nodeCrypto.verify(null, msg, key, sig);
    }
    // Strict RFC 8032 rules (zip215: false) so browsers, Node/OpenSSL and PHP/libsodium agree.
    return ed25519.verify(sig, msg, pk, { zip215: false });
  } catch {
    return false;
  }
}
