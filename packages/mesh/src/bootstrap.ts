// Mesh2Play — developed by Serot.Dev — MIT License
import { Rng, seedFrom } from '@mesh2play/core';
import { MeshNode } from './overlay';
import { SimNetwork, type SimNetworkOptions } from './simnet';

/** Options for `buildSimMesh`. */
export interface SimMeshOptions extends SimNetworkOptions {
  /** Number of nodes. */
  nodes: number;
  /** Number of regions (latency grows with region distance). Default 4. */
  regions?: number;
  /** Target neighbours per node (default 8). */
  degree?: number;
  /** Size of the peer sample the hub returns on announce (default 50). */
  hubSample?: number;
  pingEvery?: number;
}

/** A simulated mesh: the network and its nodes, ready for tests and benchmarks. */
export interface SimMesh {
  net: SimNetwork;
  nodes: MeshNode[];
  byId: Map<string, MeshNode>;
  /** Connects two nodes both ways (what a WebRTC handshake achieves). */
  link(a: string, b: string): boolean;
  /**
   * Self-healing: nodes below half their degree connect to 2-hop peers
   * introduced through the mesh (no hub involved). Returns links made.
   */
  heal(): number;
  /** Advances virtual time, ticking every node every `step` ms. */
  run(ms: number, step?: number): void;
}

/**
 * Builds a simulated mesh the way real players join: each newcomer
 * announces to the hub, gets a random sample of recent peers and connects to
 * a few of them, preferring its own region. Used by tests and the scale bench.
 */
export function buildSimMesh(o: SimMeshOptions): SimMesh {
  const net = new SimNetwork(o);
  const rng = new Rng(seedFrom('sim-mesh', o.seed ?? 'default'));
  const regions = o.regions ?? 4;
  const degree = o.degree ?? 8;
  const sample = o.hubSample ?? 50;
  const nodes: MeshNode[] = [];
  const byId = new Map<string, MeshNode>();
  const regionOf = new Map<string, number>();

  const link = (a: string, b: string): boolean => {
    const na = byId.get(a), nb = byId.get(b);
    if (!na || !nb || a === b || net.isDown(a) || net.isDown(b) || !na.wantsPeers || !nb.wantsPeers) return false;
    if (na.neighbours().includes(b)) return false;
    na.addPeer(b);
    nb.addPeer(a);
    return true;
  };

  for (let i = 0; i < o.nodes; i++) {
    const id = `n${i}`;
    const region = rng.int(0, regions - 1);
    regionOf.set(id, region);
    const node = new MeshNode({ id, transport: net.transport(id, region), now: () => net.now, maxPeers: degree + 4, pingEvery: o.pingEvery, seed: `${o.seed}:${id}` });
    // The hub's answer: a random sample of nodes already present.
    const candidates = nodes.length <= sample ? nodes.slice() : Array.from({ length: sample }, () => nodes[rng.int(0, nodes.length - 1)]!);
    candidates.sort((a, b) => Math.abs(regionOf.get(a.id)! - region) - Math.abs(regionOf.get(b.id)! - region) || (a.id < b.id ? -1 : 1));
    nodes.push(node);
    byId.set(id, node);
    let made = 0;
    for (const c of candidates) {
      if (made >= Math.ceil(degree / 2)) break;
      if (link(id, c.id)) made++;
    }
  }

  const heal = (): number => {
    let made = 0;
    for (const n of nodes) {
      if (net.isDown(n.id) || n.neighbours().length >= Math.ceil(degree / 2)) continue;
      for (const c of n.twoHop()) {
        if (n.neighbours().length >= degree) break;
        if (link(n.id, c)) made++;
      }
    }
    return made;
  };

  const run = (ms: number, step = 100) => {
    const end = net.now + ms;
    while (net.now < end) {
      for (const n of nodes) if (!net.isDown(n.id)) n.tick();
      net.runUntil(Math.min(end, net.now + step));
    }
  };

  return { net, nodes, byId, link, heal, run };
}
