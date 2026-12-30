// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * End-to-end sealing for messages that travel through someone else (a bridge, the hub): ECDH on
 * P-256 agrees a key per pair of players, AES-GCM encrypts and authenticates every message, and the
 * sender and receiver are bound into each message so it cannot be passed off as coming from anyone
 * else, or sent back to its author. Web Crypto only (browsers, Node 20+, workers).
 *
 * The public keys travel through the hub, which already introduces the players and vouches for who
 * sent each signal; a bridge only ever sees ciphertext.
 */
import { toBase64, fromBase64 } from '@mesh2play/core';
const subtle = (): SubtleCrypto => globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();
/** Players whose keys are kept. */
const MAX_KEYS = 4096;

/** A sealed message: a random nonce and the ciphertext, both base64. */
export interface Sealed {
  n: string;
  c: string;
}

/** This player's sealing keys, and the key shared with each other player once its public key is known. */
export class SealKeys {
  private readonly pair = subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey']) as Promise<CryptoKeyPair>;
  /** This player's public key (base64), to send to the others. */
  readonly publicKey: Promise<string> = this.pair.then(async (p) => toBase64(new Uint8Array(await subtle().exportKey('raw', p.publicKey))));
  private readonly shared = new Map<string, { pub: string; key: Promise<CryptoKey | null> }>();
  /** Nonces already opened, per sender: a replayed message is dropped. */
  private readonly seen = new Map<string, Set<string>>();

  constructor(private readonly me: string) {}

  /** Whether a key with `peer` is set (it may still be being derived). */
  has(peer: string): boolean {
    return this.shared.has(peer);
  }

  /** The public key recorded for `peer`, if any. */
  keyOf(peer: string): string | undefined {
    return this.shared.get(peer)?.pub;
  }

  /** Records `peer`'s public key (from a message the hub vouches for). A new key replaces the old one. */
  setPeerKey(peer: string, pub: string): void {
    if (this.shared.get(peer)?.pub === pub) return;
    const key = this.pair.then(async (p) => {
      try {
        const theirs = await subtle().importKey('raw', fromBase64(pub), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
        return await subtle().deriveKey({ name: 'ECDH', public: theirs }, p.privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      } catch {
        return null; // not a key: nothing can be sealed for or opened from this peer
      }
    });
    this.shared.set(peer, { pub, key });
    // Bounded: an open world meets players without end, and anyone can make up more.
    if (this.shared.size > MAX_KEYS) {
      const oldest = this.shared.keys().next().value!;
      this.shared.delete(oldest);
      this.seen.delete(oldest);
    }
    this.seen.delete(peer);
  }

  /** Seals `text` for `peer`, or null while its key is unknown. */
  async seal(peer: string, text: string): Promise<Sealed | null> {
    const key = await this.shared.get(peer)?.key;
    if (!key) return null;
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const c = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(`${this.me}>${peer}`) }, key, enc.encode(text));
    return { n: toBase64(iv), c: toBase64(new Uint8Array(c)) };
  }

  /** Opens a message sealed by `peer` for this player, or null if it is not genuine or was already opened. */
  async open(peer: string, m: Sealed): Promise<string | null> {
    const key = await this.shared.get(peer)?.key;
    if (!key || typeof m?.n !== 'string' || typeof m.c !== 'string') return null;
    const seen = this.seen.get(peer) ?? new Set<string>();
    if (seen.has(m.n)) return null;
    try {
      const plain = await subtle().decrypt({ name: 'AES-GCM', iv: fromBase64(m.n), additionalData: enc.encode(`${peer}>${this.me}`) }, key, fromBase64(m.c));
      if (this.seen.get(peer)?.has(m.n)) return null; // another copy, opened while this one was being opened
      seen.add(m.n);
      if (seen.size > 4096) seen.delete(seen.values().next().value!); // the oldest goes: bounded memory
      this.seen.set(peer, seen);
      return dec.decode(plain);
    } catch {
      return null; // forged, altered, or sealed for someone else
    }
  }
}
