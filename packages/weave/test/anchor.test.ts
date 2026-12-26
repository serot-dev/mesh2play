// Mesh2Play — developed by Serot.Dev — MIT License
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket as Ws, WebSocketServer } from 'ws';
import { generateKeyPair, signValue, type KeyPair } from '@mesh2play/proof';
import { AnchorDoor, AnchorLink, Netmap, PeerLinks, SignalRelay, Weave, type AnchorDoorOptions, type ClientChannel, type RtcSignal } from '../src';

const Impl = Ws as unknown as typeof WebSocket;
const until = async (ok: () => boolean, ms = 5000): Promise<void> => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('it did not happen');
    await new Promise((r) => setTimeout(r, 5));
  }
};
const closing: (() => void)[] = [];
afterEach(() => closing.splice(0).forEach((fn) => fn()));

/** An anchor's door on a real server. */
async function door(o: Partial<AnchorDoorOptions> = {}) {
  const keys = generateKeyPair();
  const http: Server = createServer((_q, r) => r.end());
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', r));
  const wss = new WebSocketServer({ server: http, path: '/link', maxPayload: 1 << 20 });
  const d = new AnchorDoor(wss, { me: keys.publicKey, sign: (v) => signValue(keys.secretKey, v), ...o });
  const url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  closing.push(() => (d.close(), http.close(), http.closeAllConnections()));
  const link = (k: KeyPair, x: Partial<ConstructorParameters<typeof AnchorLink>[0]> = {}) => {
    const l = new AnchorLink({ url, anchor: keys.publicKey, me: k.publicKey, sign: (v) => signValue(k.secretKey, v), WebSocketImpl: Impl, ...x });
    const why: (string | undefined)[] = [];
    l.onStatus((s, reason) => s === 'closed' && why.push(reason));
    closing.push(() => l.close());
    return Object.assign(l, { why });
  };
  return { d, keys, url, wss, link };
}

describe('AnchorDoor and AnchorLink', () => {
  it('each side proves its key, and what is sent as the link opens arrives, both ways', async () => {
    const { d, link } = await door();
    const ana = generateKeyPair(), got: unknown[] = [], heard: unknown[] = [];
    let theirs: ClientChannel | undefined;
    d.onLink((player, ch) => {
      expect(player).toBe(ana.publicKey);
      theirs = ch;
      ch.onMessage((m) => got.push(m));
      ch.onStatus((s) => s === 'open' && ch.send({ welcome: 1 }));
    });
    const l = link(ana);
    l.onMessage((m) => heard.push(m));
    l.onStatus((s) => s === 'open' && l.send({ hello: 1 }));
    await until(() => got.length === 1 && heard.length === 1);
    expect([got, heard]).toEqual([[{ hello: 1 }], [{ welcome: 1 }]]);
    expect(l.stats()).toEqual({ path: 'anchor' });
    await until(() => l.stats()?.rtt !== undefined);
    l.close();
    await until(() => theirs!.status === 'closed' && d.size === 0);
  });

  it('nobody comes in as another player, nor passes for the anchor', async () => {
    const { d, link } = await door();
    const [ana, eve] = [generateKeyPair(), generateKeyPair()], came: string[] = [];
    d.onLink((p) => came.push(p));
    const asAna = link(ana, { sign: (v) => signValue(eve.secretKey, v) });
    await until(() => asAna.status === 'closed');
    expect(asAna.why).toEqual(['bad_signature']);
    // The player expects another anchor at this address: it does not take this one.
    const other = link(ana, { anchor: eve.publicKey });
    await until(() => other.status === 'closed');
    expect(other.why[0]).toBe('bad_signature'); // (the anchor's name is part of what is signed)
    expect(came).toEqual([]);
    // One that lets anybody in, but cannot sign as the anchor.
    const fake = new WebSocketServer({ port: 0 });
    closing.push(() => fake.close());
    fake.on('connection', (s) => {
      s.send(JSON.stringify({ t: 'm2p.door', n: 'a'.repeat(32) }));
      s.on('message', () => s.send(JSON.stringify({ t: 'm2p.door', s: 'f'.repeat(128) })));
    });
    const fooled = link(ana, { url: `ws://127.0.0.1:${(fake.address() as AddressInfo).port}` });
    await until(() => fooled.status === 'closed');
    expect(fooled.why).toEqual(['wrong_anchor']);
  });

  it('refuses the banned, those past its limits, and who says nothing', async () => {
    const banned = generateKeyPair();
    const { link, url } = await door({ refuse: (p) => p === banned.publicKey, maxPerAddress: 2, helloMs: 100 });
    const b = link(banned);
    await until(() => b.status === 'closed');
    expect(b.why).toEqual(['refused']);
    const quiet = new Ws(`${url.replace('http', 'ws')}/link`), codes: number[] = [];
    quiet.on('close', (c) => codes.push(c));
    await until(() => codes.length === 1); // it had 100 ms to say who it is
    const in1 = link(generateKeyPair()), in2 = link(generateKeyPair());
    await until(() => in1.status === 'open' && in2.status === 'open');
    const third = link(generateKeyPair());
    await until(() => third.status === 'closed');
    expect(third.why).toEqual(['full']);
  });

  it('a player that floods it is held to its share, then let go; the others do not notice', async () => {
    const { d, link } = await door({ messagesPerSecond: 20 });
    const [calm, eve] = [generateKeyPair(), generateKeyPair()], got = new Map<string, number>();
    d.onLink((p, ch) => void ch.onMessage(() => got.set(p, (got.get(p) ?? 0) + 1)));
    const [a, e] = [link(calm), link(eve)];
    await until(() => a.status === 'open' && e.status === 'open');
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      for (let s = 0; s < 12 && e.status === 'open'; s++) {
        for (let i = 0; i < 100; i++) e.send({ i });
        a.send({ s });
        await new Promise((r) => setTimeout(r, 20));
        vi.setSystemTime(Date.now() + 1000);
      }
    } finally {
      vi.useRealTimers();
    }
    await until(() => e.status === 'closed');
    expect(e.why).toEqual(['too_much']);
    expect(got.get(eve.publicKey)!).toBeLessThan(400); // of 1,200
    expect(a.status).toBe('open');
    expect(got.get(calm.publicKey)!).toBeGreaterThanOrEqual(10);
  });
});

/** Players that cannot link with each other, only with the anchors (each starts linked with its own). */
async function mesh(names: string[], o: { bytesPerPair?: number; anchors?: number } = {}) {
  const lobby = { send: () => {}, onMessage: () => () => {} };
  const anchors = await Promise.all([...Array(o.anchors ?? 1)].map(async () => {
    const { d, keys, link } = await door();
    const at = new PeerLinks({ signaler: lobby, me: keys.publicKey, maxPeers: Infinity, reserveOutbound: 0, accept: () => false });
    d.onLink((p, ch) => at.adopt(p, ch));
    const weave = new Weave({ links: at, signaler: lobby, me: keys.publicKey, member: () => false, hubLane: false, probe: false, anchor: {}, netmap: new Netmap(), ...(o.bytesPerPair ? { bridgeBytesPerSecond: o.bytesPerPair } : {}) });
    closing.push(() => weave.close());
    return { key: keys.publicKey, at, weave, link };
  }));
  const isAnchor = (p: string) => anchors.some((x) => x.key === p);
  const hub = new Map<string, Set<(m: unknown) => void>>(), throughHub: RtcSignal[] = [];
  const players = names.map((name, i) => {
    const k = generateKeyPair(), me = k.publicKey;
    const signaler = {
      send: (m: RtcSignal) => {
        throughHub.push(m);
        setTimeout(() => hub.get(m.to!)?.forEach((fn) => fn({ ...structuredClone(m), from: me })), 5);
      },
      onMessage: (fn: (m: unknown) => void) => {
        const set = hub.get(me) ?? new Set();
        hub.set(me, set.add(fn));
        return () => set.delete(fn);
      },
    };
    const relay = new SignalRelay(signaler);
    const links = new PeerLinks({
      signaler: relay, me,
      direct: (p) => anchors.find((x) => x.key === p)?.link(k),
      create: () => ({ kind: 'webrtc', status: 'connecting', send: () => {}, onMessage: () => () => {}, onStatus: () => () => {}, close: () => {} }),
    });
    const weave = new Weave({ links, signaler, relay, me, sign: (v) => signValue(k.secretKey, v), isAnchor, member: (p) => !isAnchor(p), computer: true, netmap: new Netmap() });
    const got: [string, unknown][] = [];
    weave.onMessage((from, m) => got.push([from, m]));
    const own = anchors[i % anchors.length]!;
    links.connect(own.key);
    closing.push(() => weave.close());
    return { name, me, links, weave, got, own };
  });
  await until(() => players.every((p) => p.own.at.isOpen(p.me)));
  return { players, anchor: anchors[0]!.weave, at: anchors[0]!.at, throughHub };
}

describe('Weave with an anchor', () => {
  it('two players that cannot link play through it at once: sealed, in order, and it says who is there and who goes', async () => {
    const { players: [a, b, c], anchor, at, throughHub } = await mesh(['a', 'b', 'c']);
    const seen: string[] = [];
    at.onMessage((_p, m) => seen.push(JSON.stringify(m)));
    const t = Date.now();
    a!.weave.connectAll([b!.me]);
    b!.weave.connectAll([a!.me]);
    await until(() => a!.weave.route(b!.me) === 'bridge' && b!.weave.route(a!.me) === 'bridge');
    for (let i = 0; i < 20; i++) a!.weave.send(b!.me, { secret: `left-${i}` });
    a!.weave.send(b!.me, { fast: 1 }, { reliable: false });
    await until(() => b!.got.length === 21);
    expect(Date.now() - t).toBeLessThan(1500);
    expect(b!.got.slice(0, 20)).toEqual([...Array(20).keys()].map((i) => [a!.me, { secret: `left-${i}` }]));
    expect(seen.some((m) => m.includes('left-'))).toBe(false); // it carried them, and could not read them
    expect(throughHub).toEqual([]); // keys and all through the anchor
    expect(anchor.carrying).toBe(1);
    // A player that is not there: by the hub at once, not after waiting for an answer that never comes.
    const absent = generateKeyPair().publicKey;
    a!.weave.connectAll([b!.me, absent]);
    await until(() => throughHub.some((m) => m.to === absent), 1000);
    // One that goes: known in a moment, though nobody else was linked with it.
    c!.weave.connectAll([b!.me]);
    b!.weave.connectAll([a!.me, c!.me]);
    await until(() => c!.weave.route(b!.me) === 'bridge');
    b!.weave.close();
    await until(() => a!.weave.route(b!.me) !== 'bridge' && c!.weave.route(b!.me) !== 'bridge', 1000);
  });

  it('two players linked with different anchors meet on one of them', async () => {
    const { players: [a, b] } = await mesh(['a', 'b'], { anchors: 2 });
    const t = Date.now();
    a!.weave.connectAll([b!.me]);
    b!.weave.connectAll([a!.me]);
    await until(() => a!.weave.route(b!.me) === 'bridge' && b!.weave.route(a!.me) === 'bridge');
    expect(Date.now() - t).toBeLessThan(4500);
    a!.weave.send(b!.me, { hi: 1 });
    await until(() => b!.got.length === 1);
  });

  it('it carries no more for a pair than its share', async () => {
    const { players: [a, b] } = await mesh(['a', 'b'], { bytesPerPair: 4000 });
    a!.weave.connectAll([b!.me]);
    b!.weave.connectAll([a!.me]);
    await until(() => a!.weave.route(b!.me) === 'bridge');
    await new Promise((r) => setTimeout(r, 1100));
    for (let i = 0; i < 100; i++) a!.weave.send(b!.me, { i, pad: 'x'.repeat(200) }, { reliable: false });
    await new Promise((r) => setTimeout(r, 300));
    expect(b!.got.length).toBeGreaterThan(3);
    expect(b!.got.length).toBeLessThan(30);
  });

  it('a page loaded again takes the place of the one before', async () => {
    const { players: [a, b], at } = await mesh(['a', 'b']);
    a!.weave.connectAll([b!.me]);
    b!.weave.connectAll([a!.me]);
    await until(() => a!.weave.route(b!.me) === 'bridge');
    const statuses: string[] = [];
    at.onStatus((p, s) => p === a!.me && statuses.push(s));
    a!.links.drop([...a!.links.open][0]!);
    a!.links.connect([...b!.links.open][0]!);
    await until(() => a!.links.open.length === 1 && a!.weave.route(b!.me) === 'bridge');
    expect(at.open).toHaveLength(2);
    a!.weave.send(b!.me, { back: 1 });
    await until(() => b!.got.some(([, m]) => (m as { back?: number }).back === 1));
  });
});
