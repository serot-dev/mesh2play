// Mesh2Play — developed by Serot.Dev — MIT License
import { afterEach, describe, expect, it } from 'vitest';
import type { ClientStatus, RtcSignal, Signaler } from '@mesh2play/net';
import { generateKeyPair, signValue } from '@mesh2play/trust';
import { PeerLinks, SignalRelay, Weave } from '@mesh2play/mesh';

/** How long a signal takes through the hub (its polls), and a message over a link. */
const HUB_MS = 150;
const LINK_MS = 5;

/**
 * Links that open only once an offer and its answer went through the signaller, as WebRTC's do:
 * the offer and the answer carry each side's (secret) addresses.
 */
class Net {
  readonly chans = new Map<string, Chan>();
  /** Every signal handed to the hub: [from, to]. */
  readonly hub: [string, string][] = [];
  readonly hubFns = new Map<string, Set<(m: unknown) => void>>();
  /** What each player received over its links. */
  readonly seen = new Map<string, string[]>();
  /** A player that changes what it passes on (or nothing). */
  tamper: ((from: string, to: string, m: Record<string, unknown>) => void) | undefined;
  hubOf(me: string): Signaler {
    return {
      send: (m) => {
        this.hub.push([me, m.to]);
        const copy = { ...structuredClone(m), from: me }; // the hub vouches for the sender
        setTimeout(() => this.hubFns.get(m.to)?.forEach((fn) => fn(copy)), HUB_MS);
      },
      onMessage: (fn) => {
        const set = this.hubFns.get(me) ?? new Set();
        set.add(fn);
        this.hubFns.set(me, set);
        return () => set.delete(fn);
      },
    };
  }
}

class Chan {
  readonly kind = 'memory' as const;
  status: ClientStatus = 'connecting';
  private readonly msgFns = new Set<(m: unknown) => void>();
  private readonly statusFns = new Set<(s: ClientStatus, reason?: string) => void>();
  private readonly off: () => void;
  constructor(private readonly net: Net, private readonly me: string, private readonly remote: string, private readonly initiator: boolean, private readonly signaler: Signaler, first?: RtcSignal) {
    net.chans.set(`${me}>${remote}`, this);
    this.off = signaler.onMessage((m) => {
      const x = m as RtcSignal;
      if (x.t === 'rtc' && x.from === remote && x.ch === undefined && x.description) this.signal(x);
    });
    if (initiator) signaler.send({ t: 'rtc', to: remote, description: { type: 'offer', sdp: `secret-address-of-${me}` } });
    if (first) this.signal(first);
  }
  private signal(x: RtcSignal): void {
    if (x.description?.type === 'offer' && !this.initiator) this.signaler.send({ t: 'rtc', to: this.remote, description: { type: 'answer', sdp: `secret-address-of-${this.me}` } });
    // The answer in: both ends open together, as a WebRTC link does.
    if (x.description?.type === 'answer' && this.initiator) {
      this.up();
      this.net.chans.get(`${this.remote}>${this.me}`)?.up();
    }
  }
  up(): void {
    if (this.status === 'open') return;
    this.status = 'open';
    this.statusFns.forEach((fn) => fn('open'));
  }
  send(m: unknown): void {
    if (this.status !== 'open') return;
    const copy = structuredClone(m) as Record<string, unknown>;
    this.net.tamper?.(this.me, this.remote, copy);
    let tries = 0;
    const go = () => {
      const other = this.net.chans.get(`${this.remote}>${this.me}`);
      if (other?.status !== 'open') return void (tries++ < 100 && setTimeout(go, LINK_MS));
      this.net.seen.set(this.remote, [...(this.net.seen.get(this.remote) ?? []), JSON.stringify(copy)]);
      other.msgFns.forEach((fn) => fn(copy));
    };
    setTimeout(go, LINK_MS);
  }
  onMessage(fn: (m: unknown) => void) {
    this.msgFns.add(fn);
    return () => this.msgFns.delete(fn);
  }
  onStatus(fn: (s: ClientStatus, reason?: string) => void) {
    this.statusFns.add(fn);
    return () => this.statusFns.delete(fn);
  }
  close(reason = 'closed'): void {
    this.off();
    if (this.status === 'closed') return;
    this.status = 'closed';
    this.statusFns.forEach((fn) => fn('closed', reason));
  }
}

const made: Weave[] = [];
afterEach(() => made.splice(0).forEach((w) => w.close()));

/** Players with device keys (their ids), each with its links and its Weave; `sign: false` for one without; `member`, who is in the room (default: everyone). */
function players(net: Net, n: number, o: { sign?: boolean; member?: (peer: string) => boolean } = {}) {
  return [...Array(n)].map(() => {
    const k = generateKeyPair();
    const id = k.publicKey;
    const hub = net.hubOf(id);
    const relay = new SignalRelay(hub);
    const links = new PeerLinks({ signaler: relay, me: id, create: (remote, initiator, first) => new Chan(net, id, remote, initiator, relay, first) as never });
    const got: unknown[] = [];
    const weave = new Weave({
      links, signaler: hub, relay, me: id, member: o.member ?? (() => true),
      ...(o.sign === false ? {} : { sign: (v: unknown) => signValue(k.secretKey, v) }),
      setInterval: () => 0, clearInterval: () => {},
    });
    weave.onMessage((_f, m) => got.push(m));
    made.push(weave);
    return { id, secret: k.secretKey, links, weave, got };
  });
}

const until = async (ok: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 5));
  return ok();
};

describe('Signals through the mesh', () => {
  it('a link between two players linked to a third opens through it, sealed, in a few round trips: the hub is not asked', async () => {
    const net = new Net();
    const [a, b, c] = players(net, 3);
    // a and b are each linked to c (through the hub: nobody links them yet).
    a!.weave.connect(c!.id);
    b!.weave.connect(c!.id);
    expect(await until(() => c!.links.open.includes(a!.id) && c!.links.open.includes(b!.id))).toBe(true);
    await new Promise((r) => setTimeout(r, 50)); // c tells both whom it reaches
    net.hub.length = 0;
    const start = Date.now();
    a!.weave.connect(b!.id);
    expect(await until(() => a!.links.open.includes(b!.id) && b!.links.open.includes(a!.id))).toBe(true);
    expect(Date.now() - start).toBeLessThan(HUB_MS * 2); // through the hub: three signals, three polls
    expect(net.hub).toEqual([]);
    // c passed the keys and the signals on, and saw no address.
    expect((net.seen.get(c!.id) ?? []).join()).not.toContain(`secret-address-of-${a!.id}`);
    expect((net.seen.get(c!.id) ?? []).join()).not.toContain(`secret-address-of-${b!.id}`);
    a!.weave.send(b!.id, { hi: 1 });
    expect(await until(() => b!.got.length > 0)).toBe(true);
    expect(a!.weave.route(b!.id)).toBe('direct');
  });

  it('a link let go before it opened did not fail: the next one still goes through the mesh', async () => {
    const net = new Net();
    const ps = players(net, 3);
    const [a, b] = ps.slice(0, 2).sort((x, y) => (x.id < y.id ? -1 : 1)), c = ps[2];
    a!.weave.connect(c!.id);
    b!.weave.connect(c!.id);
    expect(await until(() => c!.links.open.length === 2)).toBe(true);
    await new Promise((r) => setTimeout(r, 50));
    net.hub.length = 0;
    a!.weave.connect(b!.id);
    a!.links.drop(b!.id);
    a!.weave.connect(b!.id);
    expect(await until(() => a!.links.open.includes(b!.id) && b!.links.open.includes(a!.id))).toBe(true);
    expect(net.hub).toEqual([]);
  });

  it('a link in use that is lost is opened again at once, through the mesh; one that keeps closing, not over and over; one of no use, never', async () => {
    const net = new Net();
    const outside = new Set<string>();
    const [a, b, c, d] = players(net, 4, { member: (p) => !outside.has(p) });
    a!.weave.connect(c!.id);
    b!.weave.connect(c!.id);
    expect(await until(() => c!.links.open.length === 2)).toBe(true);
    await new Promise((r) => setTimeout(r, 50));
    a!.weave.connect(b!.id);
    const linked = () => a!.links.open.includes(b!.id) && b!.links.open.includes(a!.id);
    const cut = () => [net.chans.get(`${a!.id}>${b!.id}`)!, net.chans.get(`${b!.id}>${a!.id}`)!].forEach((x) => x.close('disconnected'));
    expect(await until(linked)).toBe(true);
    await new Promise((r) => setTimeout(r, 50));
    net.hub.length = 0;
    cut();
    expect(linked()).toBe(false);
    expect(await until(linked, 500)).toBe(true); // nobody asked for it again
    expect(net.hub).toEqual([]);
    cut();
    expect(await until(linked, 300)).toBe(false);
    // Of no use to either, it stays closed; held for a tree, it comes back.
    const both = () => a!.links.open.includes(d!.id) && d!.links.open.includes(a!.id);
    const part = () => [net.chans.get(`${a!.id}>${d!.id}`)!, net.chans.get(`${d!.id}>${a!.id}`)!].forEach((x) => x.close('disconnected'));
    a!.weave.connect(d!.id);
    expect(await until(both)).toBe(true);
    a!.weave.release(d!.id);
    d!.weave.release(a!.id);
    part();
    expect(await until(both, 300)).toBe(false);
    outside.add(a!.id).add(d!.id);
    a!.weave.hold(d!.id);
    expect(await until(both)).toBe(true);
    part();
    expect(await until(both, 1000)).toBe(true);
  });

  it('a link the other side closed is not opened again by this one: it left, or does not need it', async () => {
    const net = new Net();
    const [a, b] = players(net, 2);
    a!.weave.connect(b!.id);
    expect(await until(() => a!.links.open.length === 1 && b!.links.open.length === 1)).toBe(true);
    net.hub.length = 0;
    b!.links.close();
    net.chans.get(`${a!.id}>${b!.id}`)!.close('channel_closed');
    expect(await until(() => net.hub.length > 0, 300)).toBe(false);
  });

  it('with nobody linked to both, or no device key, signals go through the hub as before', async () => {
    const net = new Net();
    const [a, b] = players(net, 2);
    a!.weave.connect(b!.id);
    expect(await until(() => a!.links.open.includes(b!.id) && b!.links.open.includes(a!.id))).toBe(true);
    expect(net.hub.filter(([f, t]) => (f === a!.id && t === b!.id) || (f === b!.id && t === a!.id)).length).toBeGreaterThan(0);
    const net2 = new Net();
    const [x, y, z] = players(net2, 3, { sign: false });
    x!.weave.connect(z!.id);
    y!.weave.connect(z!.id);
    expect(await until(() => z!.links.open.includes(x!.id) && z!.links.open.includes(y!.id))).toBe(true);
    await new Promise((r) => setTimeout(r, 50));
    net2.hub.length = 0;
    x!.weave.connect(y!.id);
    expect(await until(() => x!.links.open.includes(y!.id))).toBe(true);
    expect(net2.hub.length).toBeGreaterThan(0);
  });

  it('a key changed or made up on the way is refused: the pair waits 1.5 s, then links through the hub', async () => {
    const net = new Net();
    const [a, b, c] = players(net, 3);
    a!.weave.connect(c!.id);
    b!.weave.connect(c!.id);
    expect(await until(() => c!.links.open.includes(a!.id) && c!.links.open.includes(b!.id))).toBe(true);
    await new Promise((r) => setTimeout(r, 50));
    // c changes the sealing keys it passes on, keeping their signatures: with its own in their
    // place, it would read what a and b say.
    let changed = 0;
    net.tamper = (from, _to, m) => {
      if (from !== c!.id) return;
      for (const x of m.t === 'm2p.k' ? (m.m as Record<string, unknown>[]) : [m]) {
        if (x.t !== 'm2p.w.key') continue;
        x.pub = `${String(x.pub).slice(0, -4)}AAAA`;
        changed++;
      }
    };
    net.hub.length = 0;
    const start = Date.now();
    a!.weave.connect(b!.id);
    expect(await until(() => a!.links.open.includes(b!.id) && b!.links.open.includes(a!.id))).toBe(true);
    expect(changed).toBeGreaterThan(0);
    expect(Date.now() - start).toBeGreaterThanOrEqual(1500);
    expect(Date.now() - start).toBeLessThan(1500 + HUB_MS * 4); // the answer goes through the hub at once
    expect(net.hub.length).toBeGreaterThan(0);
    expect((net.seen.get(c!.id) ?? []).join()).not.toContain('secret-address-of');
    // A key signed by someone else is refused too: b answers nothing to it.
    net.tamper = undefined;
    const m = players(net, 1)[0]!;
    const forged = { t: 'm2p.w.key', from: a!.id, pub: 'x'.repeat(88), at: Date.now() + 10_000, s: signValue(m.secret, { k: 'm2p.w.key', pub: 'x'.repeat(88), at: Date.now() + 10_000 }) };
    const before = (net.seen.get(c!.id) ?? []).length;
    net.chans.get(`${c!.id}>${b!.id}`)!.send(forged);
    await new Promise((r) => setTimeout(r, 50));
    expect((net.seen.get(c!.id) ?? []).slice(before).filter((t) => t.includes('m2p.w.key'))).toEqual([]);
  });
});
