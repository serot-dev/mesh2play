// Mesh2Play — developed by Serot.Dev — MIT License

/**
 * How this player's network lets others reach it, seen through the hub's STUN servers
 * (`probeNat`). It decides who can carry whom: two players with `hard` mappings can never link
 * directly, but either can link with a player whose network is lenient.
 */
export interface NatInfo {
  /**
   * `'easy'`: the same public port towards every destination (most home routers);
   * `'hard'`: a new public port towards each destination (a symmetric NAT, common on mobile
   * networks): only a player with a lenient network, the hub or TURN reaches it;
   * `'unknown'`: UDP is blocked, or fewer than two STUN servers to compare.
   */
  mapping: 'easy' | 'hard' | 'unknown';
  /** UDP reaches the internet (a STUN server answered). False: only the hub, or TURN over TCP or TLS. */
  udp: boolean;
  /** It has a public IPv6 address: no NAT there, so two players with IPv6 usually link directly. */
  ipv6: boolean;
}

/** One ICE candidate line, the parts that matter here. */
interface Cand {
  protocol: string;
  address: string;
  port: number;
  type: string;
  related: string;
}

function parseCandidate(line: string): Cand | null {
  const f = line.replace(/^a=/, '').replace(/^candidate:/, '').trim().split(/\s+/);
  // foundation component protocol priority address port typ type [raddr a rport p] …
  if (f.length < 8 || f[6] !== 'typ' || f[1] !== '1') return null;
  const port = Number(f[5]);
  if (!Number.isInteger(port)) return null;
  const ra = f.indexOf('raddr');
  const rp = f.indexOf('rport');
  const related = ra > 0 && rp > 0 ? `${f[ra + 1]}:${f[rp + 1]}` : '';
  return { protocol: f[2]!.toLowerCase(), address: f[4]!, port, type: f[7]!, related: related === '0.0.0.0:0' ? '' : related };
}

/**
 * Tells the kind of network from the candidates gathered with `servers` STUN servers: a mapping is
 * `hard` when the same local socket shows up at one public address with two ports (one per STUN
 * server). Browsers drop a second identical candidate, so one public port for two servers means
 * `easy`. With the local address hidden (mDNS), two network interfaces behind one router could look
 * `hard`; rare, and the cost is only a less likely choice as a carrier.
 * @param candidates the ICE candidate lines (`candidate:…`).
 * @param servers how many different STUN servers were asked.
 */
export function classifyNat(candidates: readonly string[], servers: number): NatInfo {
  const srflx = candidates.map(parseCandidate).filter((c): c is Cand => !!c && c.type === 'srflx' && c.protocol === 'udp');
  const ipv6 = srflx.some((c) => c.address.includes(':'));
  if (!srflx.length) return { mapping: 'unknown', udp: false, ipv6: false };
  const ports = new Map<string, Set<number>>();
  for (const c of srflx) {
    const key = `${c.related}|${c.address}`;
    const set = ports.get(key) ?? new Set<number>();
    set.add(c.port);
    ports.set(key, set);
  }
  const hard = [...ports.values()].some((s) => s.size > 1);
  return { mapping: hard ? 'hard' : servers >= 2 ? 'easy' : 'unknown', udp: true, ipv6 };
}

/** Options for `probeNat`. */
export interface ProbeNatOptions {
  /** The hub's `iceServers`: only its STUN servers are used (TURN would hide the network). */
  iceServers: readonly { urls: string | readonly string[] }[];
  /** Longest wait for the answers (default 3,000 ms). */
  timeoutMs?: number;
  /** Another `RTCPeerConnection` (tests, Node polyfills). Default: the browser's. */
  RTCPeerConnectionImpl?: typeof RTCPeerConnection;
}

let cached: { key: string; at: number; result: Promise<NatInfo | null> } | null = null;
let watching = false;

/**
 * Finds out what kind of network this player is on (see `NatInfo`) by asking the STUN servers for
 * this player's public address: no data is sent to anyone else, and it takes a moment once per page.
 * The answer is kept for 10 minutes and asked again when the network changes (Wi-Fi to mobile data).
 * Null where there is no WebRTC (Node without a polyfill).
 *
 * @example
 * ```ts
 * const nat = await probeNat({ iceServers });
 * if (nat?.mapping === 'hard') console.log('others reach this player through a neighbour or the hub');
 * ```
 */
export function probeNat(o: ProbeNatOptions): Promise<NatInfo | null> {
  const stun = o.iceServers.flatMap((s) => (typeof s.urls === 'string' ? [s.urls] : [...s.urls])).filter((u) => /^stuns?:/i.test(u));
  const key = stun.join(' ');
  const g = globalThis as { addEventListener?: (t: string, fn: () => void) => void; navigator?: { connection?: { addEventListener?: (t: string, fn: () => void) => void } } };
  if (!watching) {
    watching = true;
    const forget = () => (cached = null);
    g.addEventListener?.('online', forget);
    g.navigator?.connection?.addEventListener?.('change', forget);
  }
  const now = Date.now();
  if (cached && cached.key === key && now - cached.at < 600_000) return cached.result;
  const result = gather(stun, o);
  cached = { key, at: now, result };
  return result;
}

async function gather(stun: string[], o: ProbeNatOptions): Promise<NatInfo | null> {
  const Impl = o.RTCPeerConnectionImpl ?? (globalThis as { RTCPeerConnection?: typeof RTCPeerConnection }).RTCPeerConnection;
  if (!Impl) return null;
  if (!stun.length) return { mapping: 'unknown', udp: false, ipv6: false };
  const lines: string[] = [];
  let pc: RTCPeerConnection;
  try {
    pc = new Impl({ iceServers: stun.map((urls) => ({ urls })) });
  } catch {
    return null;
  }
  try {
    pc.createDataChannel('nat');
    await new Promise<void>((done) => {
      const timer = setTimeout(done, o.timeoutMs ?? 3000);
      pc.onicecandidate = (e) => {
        if (e.candidate?.candidate) lines.push(e.candidate.candidate);
        else {
          clearTimeout(timer);
          done();
        }
      };
      void pc.createOffer().then((offer) => pc.setLocalDescription(offer)).catch(() => {
        clearTimeout(timer);
        done();
      });
    });
  } finally {
    pc.close();
  }
  return classifyNat(lines, new Set(stun.map((u) => u.replace(/^stuns?:/i, '').split('?')[0])).size);
}
