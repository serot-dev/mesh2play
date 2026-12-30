// Mesh2Play — developed by Serot.Dev — MIT License
import { toBase64, toHex } from '@mesh2play/core';
import { sha256 } from '@noble/hashes/sha2.js';

/** One file of an asset manifest. */
export interface AssetEntry {
  /** Content-addressed URL path, e.g. `sprites/hero.3f9a1c2b.webp`. */
  url: string;
  size: number;
  /** Subresource Integrity string (`sha256-<base64>`). */
  integrity: string;
}

/** List of game assets with their versions and hashes. */
export interface AssetManifest {
  version: string;
  /** Logical name → entry. */
  files: Record<string, AssetEntry>;
}


/**
 * Builds a manifest from files (run at build time). File names get a content
 * hash, so a CDN can cache them forever ("immutable") and thousands of
 * players downloading at once hit the CDN, never the hub.
 */
export function buildManifest(version: string, files: Record<string, Uint8Array>): AssetManifest {
  const out: AssetManifest = { version, files: {} };
  for (const name of Object.keys(files).sort()) {
    const data = files[name]!;
    const digest = sha256(data);
    const dot = name.lastIndexOf('.');
    const url = dot > name.lastIndexOf('/') ? `${name.slice(0, dot)}.${toHex(digest).slice(0, 8)}${name.slice(dot)}` : `${name}.${toHex(digest).slice(0, 8)}`;
    out.files[name] = { url, size: data.length, integrity: `sha256-${toBase64(digest)}` };
  }
  return out;
}

/** Checks downloaded bytes against their manifest entry. */
export function verifyAsset(entry: AssetEntry, data: Uint8Array): boolean {
  return data.length === entry.size && `sha256-${toBase64(sha256(data))}` === entry.integrity;
}

/** A mirror that has not begun to answer in this long is left for the next one. */
const ANSWER_MS = 15_000;

/** Options for `AssetLoader`. */
export interface AssetLoaderOptions {
  manifest: AssetManifest;
  /** CDN base URL (or several, tried in order — e.g. CDN, then the game's own host). */
  bases: string[];
  fetch?: typeof fetch;
  /** Optional cache (e.g. Cache API / IndexedDB wrapper). */
  cache?: { get(key: string): Promise<Uint8Array | undefined>; set(key: string, v: Uint8Array): Promise<void> };
}

/**
 * Loads assets with integrity checks and mirror fallback: a tampered or
 * corrupted file (bad CDN, hostile proxy, modified local cache) is rejected
 * and fetched from the next mirror. Concurrent requests for the same file
 * are de-duplicated.
 */
export class AssetLoader {
  private readonly inflight = new Map<string, Promise<Uint8Array>>();
  private readonly f: typeof fetch;

  constructor(private readonly o: AssetLoaderOptions) {
    this.f = o.fetch ?? ((...a) => fetch(...a));
  }

  load(name: string): Promise<Uint8Array> {
    const entry = this.o.manifest.files[name];
    if (!entry) return Promise.reject(new Error(`AssetLoader: unknown asset ${name}`));
    let p = this.inflight.get(entry.url);
    if (!p) {
      p = this.fetchVerified(entry).finally(() => this.inflight.delete(entry.url));
      this.inflight.set(entry.url, p);
    }
    return p;
  }

  private async fetchVerified(entry: AssetEntry): Promise<Uint8Array> {
    // A cache that throws (full, or blocked in a private window) is skipped, never a failure.
    const cached = await Promise.resolve(this.o.cache?.get(entry.url)).catch(() => undefined);
    if (cached && verifyAsset(entry, cached)) return cached;
    let last: unknown = null;
    for (const base of this.o.bases) {
      try {
        const late = new AbortController(), timer = setTimeout(() => late.abort(), ANSWER_MS);
        const res = await this.f(`${base.replace(/\/$/, '')}/${entry.url}`, { signal: late.signal }).finally(() => clearTimeout(timer));
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = new Uint8Array(await res.arrayBuffer());
        if (!verifyAsset(entry, data)) throw new Error('integrity mismatch');
        // Saving it is a bonus: a full cache used to count as a failed download and try every other mirror.
        await Promise.resolve(this.o.cache?.set(entry.url, data)).catch(() => {});
        return data;
      } catch (e) {
        last = e;
      }
    }
    throw new Error(`AssetLoader: ${entry.url} failed on every mirror (${String(last)})`);
  }
}
