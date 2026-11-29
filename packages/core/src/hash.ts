// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Canonical serialization and fast state hashing.
 *
 * Two machines holding the same state produce exactly the same bytes (sorted
 * keys), so they can compare 32-bit fingerprints every tick without sending
 * the whole state.
 */

/** Values allowed in a serializable state. */
export type Serializable =
  | null
  | boolean
  | number
  | string
  | Serializable[]
  | { [k: string]: Serializable | undefined };

/**
 * Canonical JSON: sorted keys, no `undefined`. Rejects `NaN`/`Infinity`
 * because they have no stable representation.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError(`canonicalJson: non-finite number (${value})`);
    return JSON.stringify(value);
  }
  // Holes and undefined in arrays become null, as JSON.stringify does (they used to give `[,1]` or throw).
  if (Array.isArray(value)) return `[${Array.from(value, (v) => (v === undefined ? 'null' : canonicalJson(v))).join(',')}]`;
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
  }
  throw new TypeError(`canonicalJson: unsupported type (${typeof value})`);
}

/** 32-bit FNV-1a hash of a string. Fast, NOT cryptographic. */
export function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Fast fingerprint of any serializable state.
 * For cryptographic proofs use `hashValue` from `@mesh2play/trust`.
 */
export function hashState(value: unknown): number {
  return fnv1a(canonicalJson(value));
}
