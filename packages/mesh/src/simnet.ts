// Mesh2Play — developed by Serot.Dev — MIT License
import { Rng, seedFrom } from '@mesh2play/core';
import type { MeshTransport, MeshWire } from './overlay';

/** Options for `SimNetwork`. */
export interface SimNetworkOptions {
  seed?: string;
  /** One-way latency between two nodes in ms (default: from their regions). */
  latency?: (a: string, b: string) => number;
  /** Packet loss in basis points (default 0). */
  lossBp?: number;
}

interface Delivery {
  at: number;
  seq: number;
  from: string;
  to: string;
  msg: MeshWire;
}

/**
 * Deterministic discrete-event network for testing and benchmarking meshes
 * of thousands of nodes on one machine: virtual clock, per-link latency,
 * packet loss, node crashes and network partitions.
 */
export class SimNetwork {
  /** Virtual time in ms. */
  now = 0;
  delivered = 0;
  dropped = 0;
  private readonly rng: Rng;
  private readonly handlers = new Map<string, (from: string, msg: MeshWire) => void>();
  private readonly region = new Map<string, number>();
  private readonly down = new Set<string>();
  private partition: ((a: string, b: string) => boolean) | null = null;
  private heap: Delivery[] = [];
  private seq = 0;

  constructor(private readonly o: SimNetworkOptions = {}) {
    this.rng = new Rng(seedFrom('simnet', o.seed ?? 'default'));
  }

  /** Creates the transport of a node. `region` (0..n) drives default latency. */
  transport(id: string, region = 0): MeshTransport {
    this.region.set(id, region);
    return {
      send: (to, msg) => {
        if (this.down.has(id) || this.down.has(to) || !this.handlers.has(to)) return false;
        if (this.partition?.(id, to)) return true; // silently lost, like a real partition
        if (this.o.lossBp && this.rng.chance(this.o.lossBp)) {
          this.dropped++;
          return true;
        }
        this.push({ at: this.now + this.latency(id, to), seq: this.seq++, from: id, to, msg });
        return true;
      },
      onMessage: (fn) => {
        this.handlers.set(id, fn);
        return () => this.handlers.delete(id);
      },
    };
  }

  /** One-way latency in ms. Default: 10 ms within a region, +25 ms per region apart, ±20% jitter. */
  latency(a: string, b: string): number {
    if (this.o.latency) return this.o.latency(a, b);
    const base = 10 + 25 * Math.abs((this.region.get(a) ?? 0) - (this.region.get(b) ?? 0));
    return base + this.rng.int(0, Math.floor(base / 5));
  }

  /** Crashes (or revives) a node: its messages are no longer delivered. */
  setDown(id: string, down = true): void {
    if (down) this.down.add(id);
    else this.down.delete(id);
  }

  isDown(id: string): boolean {
    return this.down.has(id);
  }

  /** Installs a partition predicate (`true` = link cut), or clears it with `null`. */
  setPartition(fn: ((a: string, b: string) => boolean) | null): void {
    this.partition = fn;
  }

  /** Delivers every message due up to `until` (virtual ms). */
  runUntil(until: number, onStep?: (now: number) => void): void {
    while (this.heap.length && this.heap[0]!.at <= until) {
      const d = this.pop();
      this.now = d.at;
      if (this.down.has(d.to)) continue;
      this.delivered++;
      this.handlers.get(d.to)?.(d.from, d.msg);
      onStep?.(this.now);
    }
    this.now = Math.max(this.now, until);
  }

  /** Messages in flight. */
  get pending(): number {
    return this.heap.length;
  }

  // Binary min-heap ordered by (at, seq) so equal times stay FIFO and deterministic.
  private less(a: Delivery, b: Delivery): boolean {
    return a.at < b.at || (a.at === b.at && a.seq < b.seq);
  }

  private push(d: Delivery): void {
    const h = this.heap;
    h.push(d);
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(h[i]!, h[p]!)) break;
      [h[i], h[p]] = [h[p]!, h[i]!];
      i = p;
    }
  }

  private pop(): Delivery {
    const h = this.heap;
    const top = h[0]!;
    const last = h.pop()!;
    if (h.length) {
      h[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < h.length && this.less(h[l]!, h[m]!)) m = l;
        if (r < h.length && this.less(h[r]!, h[m]!)) m = r;
        if (m === i) break;
        [h[i], h[m]] = [h[m]!, h[i]!];
        i = m;
      }
    }
    return top;
  }
}
