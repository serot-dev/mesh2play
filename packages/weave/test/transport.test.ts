// Mesh2Play — developed by Serot.Dev — MIT License
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { IncomingMessage } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import { WebSocket as WsWebSocket, WebSocketServer } from 'ws';
/** Node 22 has a global WebSocket; Node 20 needs the one from `ws` (both are tested in CI). */
const WebSocketImpl = (globalThis.WebSocket ?? WsWebSocket) as unknown as typeof WebSocket;
import { z } from 'zod';
import { ManualSignaler, MemoryTransport, MessageRouter, RtcPeer, SignalingRelay, TicketIssuer, WebSocketClient, WebTransportClient, WebTransportServerTransport, WsServerTransport, connectBest, type WsServerLike, type WsSocketLike, jsonCodec, type Connection, type RtcSignal, type WebTransportCtor, type WtSessionLike } from '@mesh2play/weave';
import { FrameReader, frame } from '../src/transport/framing';
import { TokenBucket } from '../src/transport/ratelimit';
import { msgpackCodec } from '@mesh2play/weave/msgpack';

const tick = () => new Promise((r) => setTimeout(r, 5));
const until = async (fn: () => boolean, ms = 4000) => {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error('timeout');
    await tick();
  }
};

describe('codecs and framing', () => {
  it('round-trips', () => {
    const msg = { t: 'tick', list: [1, 2, { a: 'ñ' }] };
    for (const c of [jsonCodec, msgpackCodec()]) expect(c.decode(c.encode(msg) as never)).toEqual(msg);
  });
  it('re-assembles frames split across arbitrary chunks and rejects huge ones', () => {
    const a = frame(new Uint8Array([1, 2, 3])), b = frame(new Uint8Array([9]));
    const all = new Uint8Array([...a, ...b]);
    const r = new FrameReader();
    const out = [...r.push(all.slice(0, 2)), ...r.push(all.slice(2, 6)), ...r.push(all.slice(6))];
    expect(out.map((x) => [...x])).toEqual([[1, 2, 3], [9]]);
    expect(() => new FrameReader(10).push(frame(new Uint8Array(50)))).toThrow(/too large/);
    const hostile = new FrameReader(10);
    expect(() => hostile.push(frame(new Uint8Array(50)))).toThrow(/too large/);
    expect(() => hostile.push(new Uint8Array(1000))).toThrow(/refused/); // stays refused, buffers nothing more
  });
  it('a 64 KiB frame sent one byte at a time costs linear time', () => {
    const big = frame(new Uint8Array(64 * 1024 - 4).map((_, i) => i & 255));
    const r = new FrameReader();
    const t = performance.now();
    const got: Uint8Array[] = [];
    for (let i = 0; i < big.length; i++) got.push(...r.push(big.subarray(i, i + 1)));
    expect(got).toHaveLength(1);
    expect(got[0]![300]).toBe(300 & 255);
    expect(performance.now() - t).toBeLessThan(1000); // was ~340 ms of copying, quadratic in the frame size
  });
});

describe('TokenBucket', () => {
  it('caps bursts and refills over time', () => {
    let now = 0;
    const b = new TokenBucket(3, 1, () => now);
    expect([b.take(), b.take(), b.take(), b.take()]).toEqual([true, true, true, false]);
    now = 1000;
    expect(b.take()).toBe(true);
  });
});

describe('TicketIssuer', () => {
  it('issues single-use, expiring, tamper-proof tickets', async () => {
    let now = 1000;
    const t = new TicketIssuer('s'.repeat(32), 30_000, () => now);
    const ticket = await t.issue('acc-1');
    expect(await t.redeem(ticket.replace('acc-1', 'acc-2'))).toBeNull();
    expect(await t.redeem(ticket)).toBe('acc-1');
    expect(await t.redeem(ticket)).toBeNull(); // single use
    const late = await t.issue('acc-1');
    now += 31_000;
    expect(await t.redeem(late)).toBeNull(); // expired
    expect(await t.redeem(42)).toBeNull();
  });

  it('a subject may have dots (an email)', async () => {
    const t = new TicketIssuer('s'.repeat(32));
    expect(await t.redeem(await t.issue('ana.b@example.com'))).toBe('ana.b@example.com');
  });
});

describe('MemoryTransport + MessageRouter', () => {
  it('validates messages and kicks persistent offenders', async () => {
    const server = new MemoryTransport<{ name: string }>();
    const rejects: string[] = [];
    const router = new MessageRouter<{ name: string }>({ maxStrikes: 3, onReject: (_c, r) => rejects.push(r) });
    const got: number[] = [];
    router.on('move', z.object({ t: z.literal('move'), dir: z.number().int().min(-1).max(7) }), (c, m) => {
      got.push(m.dir);
      c.send({ t: 'ok', who: c.meta.name });
    });
    server.onConnection((c) => router.attach(c));

    const client = server.connect({ name: 'bot' });
    const replies: unknown[] = [];
    let closed = '';
    client.onMessage((m) => replies.push(m));
    client.onClose((r) => (closed = r));

    client.send({ t: 'move', dir: 3 });
    await until(() => replies.length === 1);
    expect(got).toEqual([3]);
    expect(replies[0]).toEqual({ t: 'ok', who: 'bot' });

    client.send({ t: 'move', dir: 99 });
    client.send({ t: 'hack' });
    client.send('garbage');
    await until(() => closed !== '');
    expect(rejects).toEqual(['invalid', 'unknown_type', 'malformed']);
    expect(closed).toBe('too_many_violations');
  });

  it('simulates packet loss only on the unreliable lane', async () => {
    let i = 0;
    const server = new MemoryTransport({ unreliableLoss: 0.5, random: () => (i++ % 2 ? 0.9 : 0.1) });
    const got: unknown[] = [];
    server.onConnection((c) => c.onMessage((m) => got.push(m)));
    const c = server.connect({});
    for (let k = 0; k < 10; k++) c.send({ k }, { reliable: false });
    for (let k = 0; k < 10; k++) c.send({ r: k });
    await until(() => got.length >= 15);
    await tick();
    expect(got.length).toBe(15); // 5 of 10 unreliable lost, all reliable delivered
  });
});

describe('WebSocket', () => {
  async function setup(auth: (req: http.IncomingMessage) => { user: string } | null) {
    const server = http.createServer();
    const wss = new WebSocketServer({ server, maxPayload: 4096 });
    const transport = new WsServerTransport(wss, { codec: msgpackCodec(), authenticate: auth });
    transport.onConnection((c) => c.onMessage((m) => c.send({ echo: m, user: c.meta.user })));
    await new Promise<void>((r) => server.listen(0, r));
    const port = (server.address() as { port: number }).port;
    return {
      url: `ws://127.0.0.1:${port}`,
      stop: async () => {
        await transport.close();
        server.close();
      },
    };
  }

  it('authenticates and exchanges binary messages', async () => {
    const s = await setup((req) => (req.url?.includes('ok') ? { user: 'ana' } : null));
    const c = new WebSocketClient(`${s.url}/?ok`, { codec: msgpackCodec(), reconnect: false, WebSocketImpl });
    const got: unknown[] = [];
    c.onMessage((m) => got.push(m));
    c.send({ t: 'hi' });
    await until(() => got.length > 0);
    expect(got[0]).toEqual({ echo: { t: 'hi' }, user: 'ana' });
    c.close();
    await s.stop();
  });

  it('rejects unauthenticated clients and does not retry', async () => {
    const s = await setup(() => null);
    const c = new WebSocketClient(s.url, { codec: msgpackCodec(), WebSocketImpl });
    let reason = '';
    c.onStatus((st, r) => {
      if (st === 'closed') reason = r ?? '';
    });
    await until(() => reason !== '');
    expect(reason).toBe('unauthorized');
    await s.stop();
  });
});

// --- Real HTTP/3 WebTransport (UDP) through @fails-components/webtransport ----------------------
// Minimal typing of the optional native dev dependency.
interface H3Server { startServer(): void; stopServer(): void; ready: Promise<unknown>; sessionStream(path: string): unknown }
interface WtModule { Http3Server: new (o: Record<string, unknown>) => H3Server; WebTransport: unknown }
let wt: WtModule | null = null;
try {
  wt = (await import('@fails-components/webtransport' as string)) as WtModule;
  execSync('openssl version', { stdio: 'ignore' });
  // The HTTP/3 server is a native add-on that its install script downloads or builds. When that
  // did not happen (no install scripts, no prebuilt for this platform) the import above still
  // works, but the server never starts and the test would hang until it times out: skip instead.
  const entry = createRequire(import.meta.url).resolve('@fails-components/webtransport-transport-http3-quiche'); // lib/index.js
  if (!fs.existsSync(path.join(path.dirname(entry), '..', 'build', 'Release', 'webtransport.node'))) wt = null;
} catch {
  wt = null;
}

describe.skipIf(!wt)('WebTransport (HTTP/3 over UDP)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'm2p-wt-'));
  execSync(
    `openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -keyout ${dir}/key.pem -out ${dir}/cert.pem -days 10 -nodes -subj "/CN=localhost" -addext "subjectAltName=IP:127.0.0.1"`,
    { stdio: 'ignore' },
  );
  const cert = fs.readFileSync(`${dir}/cert.pem`, 'utf8'), privKey = fs.readFileSync(`${dir}/key.pem`, 'utf8');
  const hash = crypto.createHash('sha256').update(new crypto.X509Certificate(cert).raw).digest();

  it('authenticates with a ticket, sends reliable frames and unreliable datagrams, falls back when needed', async () => {
    const port = 44000 + Math.floor(Math.random() * 1000);
    const h3 = new wt!.Http3Server({ port, host: '127.0.0.1', secret: 'x'.repeat(32), cert, privKey });
    h3.startServer();
    await h3.ready;
    const tickets = new TicketIssuer('t'.repeat(32));
    const transport = new WebTransportServerTransport<{ id: string }>({
      sessions: h3.sessionStream('/game') as unknown as ReadableStream<WtSessionLike>,
      codec: msgpackCodec(),
      authenticate: async (t) => {
        const id = await tickets.redeem(t);
        return id ? { id } : null;
      },
    });
    const kinds: string[] = [];
    transport.onConnection((c) => {
      kinds.push(c.kind);
      c.onMessage((m) => {
        c.send({ echo: m, by: c.meta.id }, { reliable: false });
        c.send({ echo: m, by: c.meta.id, lane: 'reliable' });
      });
    });

    const Impl = wt!.WebTransport as unknown as WebTransportCtor;
    const opts = { serverCertificateHashes: [{ algorithm: 'sha-256' as const, value: hash }], WebTransportImpl: Impl };
    const client = new WebTransportClient(`https://127.0.0.1:${port}/game`, {
      ...opts,
      codec: msgpackCodec(),
      reconnect: false,
      ticket: () => tickets.issue('player-7'),
    });
    const got: { by: string; lane?: string }[] = [];
    client.onMessage((m) => got.push(m as never));
    await until(() => client.status === 'open', 8000);
    client.send({ t: 'pos', x: 1 }, { reliable: false });
    await until(() => got.some((g) => g.lane) && got.some((g) => !g.lane), 8000);
    expect(got.every((g) => g.by === 'player-7')).toBe(true);
    expect(kinds).toEqual(['webtransport']);

    // A forged ticket is refused.
    const bad = new WebTransportClient(`https://127.0.0.1:${port}/game`, { ...opts, reconnect: false, ticket: async () => 'forged' });
    await until(() => bad.status === 'closed', 8000);

    // connectBest: WebTransport to a dead port → falls back to WebSocket.
    const server = http.createServer();
    const ws = new WsServerTransport(new WebSocketServer({ server }), { authenticate: () => ({}) });
    await new Promise<void>((r) => server.listen(0, r));
    const ch = await connectBest({
      webTransport: { url: `https://127.0.0.1:${port + 1}/game`, ...opts, ticket: () => tickets.issue('x') },
      webSocket: { url: `ws://127.0.0.1:${(server.address() as { port: number }).port}`, WebSocketImpl },
      timeoutMs: 1500,
    });
    expect(ch.kind).toBe('websocket');
    ch.close();
    await ws.close();
    server.close();

    client.close();
    await transport.close();
    h3.stopServer();
  }, 30_000);
});

// --- Real WebRTC data channels through node-datachannel ----------------------------------------
let rtcImpl: typeof RTCPeerConnection | null = null;
try {
  rtcImpl = (await import('node-datachannel/polyfill')).RTCPeerConnection as unknown as typeof RTCPeerConnection;
} catch {
  rtcImpl = null;
}

describe.skipIf(!rtcImpl)('WebRTC (P2P over UDP)', () => {
  it('connects two peers through the signalling hub and uses both lanes', async () => {
    const server = new MemoryTransport<{ peer: string }>();
    const hub = new SignalingRelay((from, to) => from !== 'mallory' && to !== 'mallory');
    server.onConnection((c) => {
      hub.register(c.meta.peer, c as Connection<unknown>);
      c.onMessage((m) => hub.relay(c.meta.peer, m as RtcSignal));
    });
    const signaler = (peer: string) => {
      const c = server.connect({ peer });
      return { send: (m: RtcSignal) => c.send(m), onMessage: (fn: (m: unknown) => void) => (c.onMessage(fn), () => {}) };
    };
    const a = new RtcPeer({ signaler: signaler('a'), remote: 'b', initiator: true, codec: msgpackCodec(), RTCPeerConnectionImpl: rtcImpl! });
    const b = new RtcPeer({ signaler: signaler('b'), remote: 'a', initiator: false, codec: msgpackCodec(), RTCPeerConnectionImpl: rtcImpl! });
    const got: unknown[] = [];
    b.onMessage((m) => got.push(m));
    await until(() => a.status === 'open' && b.status === 'open', 10_000);
    a.send({ fast: 1 }, { reliable: false });
    a.send({ safe: 2 });
    await until(() => got.length === 2, 5000);
    expect(got).toEqual(expect.arrayContaining([{ fast: 1 }, { safe: 2 }]));
    expect(hub.relay('a', { t: 'rtc', to: 'mallory' })).toBe(false);
    a.close();
    b.close();
  }, 20_000);

  it('a message bigger than one WebRTC message (256 KiB) goes in pieces and arrives whole; send never throws', async () => {
    const server = new MemoryTransport<{ peer: string }>();
    const hub = new SignalingRelay();
    server.onConnection((c) => {
      hub.register(c.meta.peer, c as Connection<unknown>);
      c.onMessage((m) => hub.relay(c.meta.peer, m as RtcSignal));
    });
    const signaler = (peer: string) => {
      const c = server.connect({ peer });
      return { send: (m: RtcSignal) => c.send(m), onMessage: (fn: (m: unknown) => void) => (c.onMessage(fn), () => {}) };
    };
    for (const codec of [undefined, msgpackCodec()]) {
      const a = new RtcPeer({ signaler: signaler('big-a'), remote: 'big-b', initiator: true, RTCPeerConnectionImpl: rtcImpl!, ...(codec ? { codec } : {}) });
      const b = new RtcPeer({ signaler: signaler('big-b'), remote: 'big-a', initiator: false, RTCPeerConnectionImpl: rtcImpl!, ...(codec ? { codec } : {}) });
      const got: { n: number; big?: string }[] = [];
      b.onMessage((m) => got.push(m as { n: number; big?: string }));
      await until(() => a.status === 'open' && b.status === 'open', 10_000);
      a.send({ n: 1, big: 'x'.repeat(300_000) });
      a.send({ n: 2 }, { reliable: false });
      a.send({ n: 3, big: 'y'.repeat(2_000_000) }, { reliable: false });
      // Past 8 MiB: not sent (and no throw).
      expect(() => a.send({ n: 4, big: 'z'.repeat(9_000_000) })).not.toThrow();
      a.send({ n: 5 });
      await until(() => got.some((m) => m.n === 5) && got.some((m) => m.n === 3), 10_000);
      expect(got.find((m) => m.n === 1)?.big).toBe('x'.repeat(300_000));
      expect(got.find((m) => m.n === 3)?.big).toBe('y'.repeat(2_000_000));
      expect(got.some((m) => m.n === 4)).toBe(false);
      a.close();
      b.close();
      expect(() => a.send({ n: 6, big: 'x'.repeat(300_000) })).not.toThrow();
    }
  }, 30_000);

  it('an offer or an answer lost on the way: sent again a few seconds later, and the link opens', async () => {
    for (const lose of ['offer', 'answer'] as const) {
      const server = new MemoryTransport<{ peer: string }>();
      const hub = new SignalingRelay();
      server.onConnection((c) => {
        hub.register(c.meta.peer, c as Connection<unknown>);
        c.onMessage((m) => hub.relay(c.meta.peer, m as RtcSignal));
      });
      let lost = 0;
      const signaler = (peer: string) => {
        const c = server.connect({ peer });
        return {
          // The first offer (or answer) never arrives, as a hub signal lost on a busy machine.
          send: (m: RtcSignal) => (m.description?.type === lose && !lost ? void (lost = 1) : c.send(m)),
          onMessage: (fn: (m: unknown) => void) => (c.onMessage(fn), () => {}),
        };
      };
      const t0 = Date.now();
      const a = new RtcPeer({ signaler: signaler(`a-${lose}`), remote: `b-${lose}`, initiator: true, RTCPeerConnectionImpl: rtcImpl! });
      const b = new RtcPeer({ signaler: signaler(`b-${lose}`), remote: `a-${lose}`, initiator: false, RTCPeerConnectionImpl: rtcImpl! });
      await until(() => a.status === 'open' && b.status === 'open', 10_000);
      expect(lost, lose).toBe(1);
      expect([a.status, b.status], lose).toEqual(['open', 'open']);
      expect(Date.now() - t0, lose).toBeLessThan(6000);
      a.close();
      b.close();
    }
  }, 30_000);

  it('a message sent the moment a side turns open reaches the other side (both directions)', async () => {
    const server = new MemoryTransport<{ peer: string }>();
    const hub = new SignalingRelay();
    server.onConnection((c) => {
      hub.register(c.meta.peer, c as Connection<unknown>);
      c.onMessage((m) => hub.relay(c.meta.peer, m as RtcSignal));
    });
    const signaler = (peer: string) => {
      const c = server.connect({ peer });
      return { send: (m: RtcSignal) => c.send(m), onMessage: (fn: (m: unknown) => void) => (c.onMessage(fn), () => {}) };
    };
    for (let round = 0; round < 3; round++) {
      const a = new RtcPeer({ signaler: signaler(`a${round}`), remote: `b${round}`, initiator: true, RTCPeerConnectionImpl: rtcImpl! });
      const b = new RtcPeer({ signaler: signaler(`b${round}`), remote: `a${round}`, initiator: false, RTCPeerConnectionImpl: rtcImpl! });
      const atA: unknown[] = [], atB: unknown[] = [];
      a.onMessage((m) => atA.push(m));
      b.onMessage((m) => atB.push(m));
      a.onStatus((st) => st === 'open' && a.send({ hello: 'from a' })); // at once, nothing awaited
      b.onStatus((st) => st === 'open' && b.send({ hello: 'from b' }));
      await until(() => atA.length >= 1 && atB.length >= 1, 10_000);
      await new Promise((r) => setTimeout(r, 100));
      expect(atA).toEqual([{ hello: 'from b' }]); // and the internal "ready" never reaches the game
      expect(atB).toEqual([{ hello: 'from a' }]);
      a.close();
      b.close();
    }
  }, 40_000);

  it('a peer of an older version, which never says it is ready, still opens (after a short wait)', async () => {
    const sa = new ManualSignaler('new'), sb = new ManualSignaler('old');
    const a = new RtcPeer({ signaler: sa, remote: 'old', initiator: true, RTCPeerConnectionImpl: rtcImpl! });
    const b = new RtcPeer({ signaler: sb, remote: 'new', initiator: false, RTCPeerConnectionImpl: rtcImpl! });
    // Make b behave like 0.3.0: its channel never sends the "ready" line.
    b.pc.addEventListener('datachannel', (e) => {
      const ch = e.channel, send = ch.send.bind(ch);
      ch.send = ((d: string) => (d === '\u0000m2p.ready' ? undefined : send(d))) as typeof ch.send;
    });
    await sa.settled();
    sb.import(sa.export());
    await sb.settled();
    sa.import(sb.export());
    await until(() => a.status === 'open' && b.status === 'open', 10_000);
    const got: unknown[] = [];
    b.onMessage((m) => got.push(m));
    a.send({ still: 'talks' });
    await until(() => got.length === 1, 5000);
    expect(got[0]).toEqual({ still: 'talks' });
    a.close();
    b.close();
  }, 30_000);

  it('connects with copy/paste codes and no server (ManualSignaler)', async () => {
    const sa = new ManualSignaler('host'), sb = new ManualSignaler('guest');
    const a = new RtcPeer({ signaler: sa, remote: 'guest', initiator: true, RTCPeerConnectionImpl: rtcImpl! });
    const b = new RtcPeer({ signaler: sb, remote: 'host', initiator: false, RTCPeerConnectionImpl: rtcImpl! });
    await sa.settled();
    expect(sb.import(sa.export())).toBeGreaterThan(0);   // guest pastes the host's code
    await sb.settled();
    sa.import(sb.export());                              // host pastes the guest's answer
    await until(() => a.status === 'open' && b.status === 'open', 10_000);
    const got: unknown[] = [];
    b.onMessage((m) => got.push(m));
    a.send({ hello: 'no server' });
    await until(() => got.length === 1, 5000);
    expect(got[0]).toEqual({ hello: 'no server' });
    expect(() => sa.import('garbage')).toThrow();
    a.close();
    b.close();
  }, 30_000);
});

describe('WebTransport handshake that fails', () => {
  it('leaves no unhandled rejection behind (in Node one stops the process)', async () => {
    const unhandled: unknown[] = [];
    const on = (e: unknown) => unhandled.push(e);
    process.on('unhandledRejection', on);
    // A session whose handshake fails: both `ready` and `closed` reject, as the polyfill's do.
    class FailingWt {
      readonly ready: Promise<void>;
      readonly closed: Promise<never>;
      constructor() {
        const err = new Error('Opening handshake failed.');
        this.ready = Promise.reject(err);
        this.closed = Promise.reject(err);
      }
      close() {}
    }
    const client = new WebTransportClient('https://127.0.0.1:1/game', { ticket: async () => 't', reconnect: false, WebTransportImpl: FailingWt as never });
    await new Promise((r) => setTimeout(r, 50));
    process.off('unhandledRejection', on);
    client.close();
    expect(unhandled).toEqual([]);
  });
});

describe('WebTransport without a ticket', () => {
  it('closes the session it had opened', async () => {
    let closed = 0;
    class OpenWt {
      readonly ready = Promise.resolve();
      readonly closed = new Promise<never>(() => {});
      readonly datagrams = { readable: new ReadableStream(), writable: new WritableStream() };
      async createBidirectionalStream() {
        return { readable: new ReadableStream(), writable: new WritableStream() };
      }
      close() {
        closed++;
      }
    }
    const client = new WebTransportClient('https://127.0.0.1:1/game', { ticket: () => Promise.reject(new Error('signed out')), reconnect: false, WebTransportImpl: OpenWt as never });
    await new Promise((r) => setTimeout(r, 30));
    expect([client.status, closed]).toEqual(['closed', 1]);
  });
});

describe('WebRTC signals delivered twice', () => {
  it('an offer or an answer received again changes nothing', async () => {
    let remoteSets = 0;
    let answers = 0;
    class FakePc {
      onicecandidate = null;
      onconnectionstatechange = null;
      ondatachannel = null;
      connectionState = 'new';
      signalingState = 'stable';
      localDescription: { type: string; sdp: string } | null = null;
      remoteDescription: { type: string; sdp: string } | null = null;
      createDataChannel() {
        return { label: '', readyState: 'connecting' };
      }
      async createOffer() {
        return { type: 'offer', sdp: 'my-offer' };
      }
      async createAnswer() {
        answers++;
        return { type: 'answer', sdp: 'my-answer' };
      }
      async setLocalDescription(d: { type: string; sdp: string }) {
        this.localDescription = d;
        this.signalingState = d.type === 'offer' ? 'have-local-offer' : 'stable';
      }
      async setRemoteDescription(d: { type: string; sdp: string }) {
        remoteSets++;
        this.remoteDescription = d;
        this.signalingState = d.type === 'offer' ? 'have-remote-offer' : 'stable';
      }
      async addIceCandidate() {}
      close() {}
    }
    const signaler = () => {
      let on: (m: unknown) => void = () => {};
      return { s: { send: () => {}, onMessage: (fn: (m: unknown) => void) => ((on = fn), () => {}) }, deliver: (m: unknown) => on(m) };
    };
    const tick = () => new Promise((r) => setTimeout(r, 5));
    // The side that answers: the same offer twice is answered once.
    const b = signaler();
    const sentAnswers: unknown[] = [];
    b.s.send = ((m: { description?: { type: string } }) => m.description?.type === 'answer' && sentAnswers.push(m)) as never;
    const answerer = new RtcPeer({ signaler: b.s as never, remote: 'a', initiator: false, RTCPeerConnectionImpl: FakePc as never });
    const offer = { t: 'rtc', from: 'a', description: { type: 'offer', sdp: 'their-offer' } };
    b.deliver(offer);
    await tick();
    b.deliver(offer);
    await tick();
    expect(answers).toBe(1);
    expect(remoteSets).toBe(1);
    // The same answer goes again (the first may have been lost): made once, sent again once a second at most.
    expect(sentAnswers.length).toBe(1);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 1500 });
    try {
      for (let i = 0; i < 5; i++) b.deliver(offer);
    } finally {
      vi.useRealTimers();
    }
    await tick();
    expect(answers).toBe(1);
    expect(sentAnswers.length).toBe(2);
    answerer.close();
    // The side that offers: the answer twice is applied once.
    remoteSets = 0;
    const a = signaler();
    const offerer = new RtcPeer({ signaler: a.s as never, remote: 'b', initiator: true, RTCPeerConnectionImpl: FakePc as never });
    await tick();
    const answer = { t: 'rtc', from: 'b', description: { type: 'answer', sdp: 'their-answer' } };
    a.deliver(answer);
    await tick();
    a.deliver(answer);
    await tick();
    expect(remoteSets).toBe(1);
    offerer.close();
  });
});

describe('WebRTC privacy', () => {
  it("privacy: 'relay' never signals the player's own addresses", async () => {
    const sent: { candidate?: { candidate: string }; description?: { sdp: string } }[] = [];
    let config: RTCConfiguration | undefined;
    let added = 0;
    const lines = ['candidate:1 1 udp 2122260223 192.168.1.20 50000 typ host', 'candidate:2 1 udp 1686052607 81.40.12.7 50001 typ srflx raddr 192.168.1.20 rport 50000', 'candidate:3 1 udp 41885439 203.0.113.9 3478 typ relay raddr 81.40.12.7 rport 50001'];
    class FakePc {
      onicecandidate: ((e: { candidate: { candidate: string; sdpMid: string; sdpMLineIndex: number } | null }) => void) | null = null;
      onconnectionstatechange = null;
      ondatachannel = null;
      connectionState = 'new';
      localDescription: { type: string; sdp: string } | null = null;
      remoteDescription: unknown = null;
      constructor(c: RTCConfiguration) {
        config = c;
      }
      createDataChannel() {
        return { label: '', readyState: 'connecting' };
      }
      async createOffer() {
        return { type: 'offer', sdp: ['v=0', ...lines.map((l) => `a=${l}`), 'a=end'].join('\r\n') };
      }
      async setLocalDescription(d: { type: string; sdp: string }) {
        this.localDescription = d;
        for (const candidate of lines) this.onicecandidate?.({ candidate: { candidate, sdpMid: '0', sdpMLineIndex: 0 } });
      }
      async setRemoteDescription(d: unknown) {
        this.remoteDescription = d;
      }
      async addIceCandidate() {
        added++;
      }
      close() {}
    }
    let onSignal: (m: unknown) => void = () => {};
    const signaler = { send: (m: unknown) => sent.push(m as never), onMessage: (fn: (m: unknown) => void) => ((onSignal = fn), () => {}) };
    const peer = new RtcPeer({ signaler: signaler as never, remote: 'bob', initiator: true, privacy: 'relay', iceServers: [{ urls: 'turn:turn.example:3478' }], RTCPeerConnectionImpl: FakePc as never });
    await new Promise((r) => setTimeout(r, 10));
    expect(config).toMatchObject({ iceTransportPolicy: 'relay' });
    const text = JSON.stringify(sent);
    expect(text).not.toContain('192.168.1.20');
    expect(text).not.toContain('81.40.12.7'); // not even as the relay's "related address"
    expect(sent.filter((m) => m.candidate).map((m) => m.candidate!.candidate)).toEqual(['candidate:3 1 udp 41885439 203.0.113.9 3478 typ relay raddr 0.0.0.0 rport 0']);
    expect(sent.find((m) => m.description)!.description!.sdp).not.toContain('typ host');
    // The other side's own addresses are not used either.
    onSignal({ t: 'rtc', from: 'bob', description: { type: 'answer', sdp: 'v=0' } });
    await new Promise((r) => setTimeout(r, 5));
    for (const candidate of lines) onSignal({ t: 'rtc', from: 'bob', candidate: { candidate } });
    await new Promise((r) => setTimeout(r, 5));
    expect(added).toBe(1);
    peer.close();
  });
});

describe('WebRTC: the same network', () => {
  it('two sides seen at one public address are on one network (behind one router); another address, or relays only, are not', async () => {
    const mine = 'candidate:2 1 udp 1686052607 81.40.12.7 50001 typ srflx raddr 192.168.1.20 rport 50000';
    class FakePc {
      onicecandidate: ((e: { candidate: { candidate: string; sdpMid: string; sdpMLineIndex: number } | null }) => void) | null = null;
      onconnectionstatechange = null;
      ondatachannel = null;
      connectionState = 'new';
      signalingState = 'stable';
      localDescription: { type: string; sdp: string } | null = null;
      remoteDescription: unknown = null;
      createDataChannel() {
        return { label: '', readyState: 'connecting' };
      }
      async createOffer() {
        return { type: 'offer', sdp: 'v=0' };
      }
      async setLocalDescription(d: { type: string; sdp: string }) {
        this.localDescription = d;
        this.onicecandidate?.({ candidate: { candidate: mine, sdpMid: '0', sdpMLineIndex: 0 } });
      }
      async setRemoteDescription(d: unknown) {
        this.remoteDescription = d;
      }
      async addIceCandidate() {}
      close() {}
    }
    const peer = async (theirs: string, privacy?: 'relay') => {
      let onSignal: (m: unknown) => void = () => {};
      const signaler = { send: () => {}, onMessage: (fn: (m: unknown) => void) => ((onSignal = fn), () => {}) };
      const p = new RtcPeer({ signaler: signaler as never, remote: 'bob', initiator: true, ...(privacy ? { privacy } : {}), RTCPeerConnectionImpl: FakePc as never });
      await new Promise((r) => setTimeout(r, 5));
      onSignal({ t: 'rtc', from: 'bob', description: { type: 'answer', sdp: 'v=0' } });
      onSignal({ t: 'rtc', from: 'bob', candidate: { candidate: theirs } });
      await new Promise((r) => setTimeout(r, 5));
      const same = p.sameNetwork;
      p.close();
      return same;
    };
    expect(await peer('candidate:7 1 udp 1686052607 81.40.12.7 61000 typ srflx raddr 192.168.1.31 rport 61000')).toBe(true);
    expect(await peer('candidate:7 1 udp 1686052607 90.1.2.3 61000 typ srflx raddr 10.0.0.4 rport 61000')).toBe(false);
    expect(await peer('candidate:7 1 udp 2122260223 81.40.12.7 61000 typ host')).toBe(false);
    expect(await peer('candidate:7 1 udp 1686052607 81.40.12.7 61000 typ srflx raddr 192.168.1.31 rport 61000', 'relay')).toBe(false);
  });
});


describe('WebSocketClient close', () => {
  it('does not reconnect when closed while waiting to reconnect', async () => {
    let opened = 0;
    class FakeWs {
      binaryType = '';
      readyState = 0;
      onopen: (() => void) | null = null;
      onmessage: unknown = null;
      onclose: ((e: { code: number; reason: string }) => void) | null = null;
      constructor() {
        opened++;
        setTimeout(() => this.onclose?.({ code: 1006, reason: 'network' }), 1); // the server is down
      }
      send() {}
      close() {}
    }
    const c = new WebSocketClient('ws://x', { WebSocketImpl: FakeWs as never, maxBackoffMs: 20 });
    await new Promise((r) => setTimeout(r, 5)); // it failed once and is now waiting to retry
    c.close();
    await new Promise((r) => setTimeout(r, 80));
    expect(opened).toBe(1);
  });
});

describe('connectBest over WebTransport', () => {
  it('a WebTransport connection that drops comes back (it used to be made with no reconnect at all)', async () => {
    const { encodeBytes: enc, jsonCodec: json } = await import('../src/transport/codec');
    const { frame: fr } = await import('../src/transport/framing');
    let sessions = 0;
    const ends: (() => void)[] = [];
    class FakeWt {
      ready = Promise.resolve();
      closed: Promise<unknown>;
      datagrams = { readable: new ReadableStream<Uint8Array>(), writable: new WritableStream<Uint8Array>() };
      incomingBidirectionalStreams = new ReadableStream();
      constructor() {
        sessions++;
        this.closed = new Promise((r) => ends.push(() => r({ reason: 'network' })));
      }
      async createBidirectionalStream() {
        return {
          readable: new ReadableStream<Uint8Array>({ start: (c) => c.enqueue(fr(enc(json, { $: 'ready' }))) }),
          writable: new WritableStream<Uint8Array>(),
        };
      }
      close() {}
    }
    const ch = await connectBest({ webTransport: { url: 'https://x', ticket: async () => 't', WebTransportImpl: FakeWt as never, maxBackoffMs: 10 }, timeoutMs: 500 });
    expect(ch.kind).toBe('webtransport');
    expect(ch.status).toBe('open');
    ends[0]!(); // the network drops
    await new Promise((r) => setTimeout(r, 60));
    expect(sessions).toBe(2);
    expect(ch.status).toBe('open');
    ch.close();
  });
});

describe('WebSocketClient while not connected', () => {
  it('queues reliable messages, not unreliable ones (an old position after a reconnection is only wrong)', async () => {
    const sent: unknown[] = [];
    let ws!: { onopen: () => void; readyState: number };
    class FakeWs {
      binaryType = '';
      readyState = 0;
      onopen: (() => void) | null = null;
      onmessage: unknown = null;
      onclose: unknown = null;
      constructor() {
        ws = this as never;
      }
      send(m: unknown) {
        sent.push(m);
      }
      close() {}
    }
    const c = new WebSocketClient('ws://x', { WebSocketImpl: FakeWs as never });
    c.send({ t: 'buy' });
    c.send({ t: 'pos' }, { reliable: false });
    ws.readyState = 1;
    ws.onopen();
    expect(sent).toEqual([JSON.stringify({ t: 'buy' })]);
    c.close();
  });
});

describe('Connection listeners', () => {
  it('onMessage and onClose return a function that stops them, as on the client side', async () => {
    const server = new MemoryTransport();
    const got: unknown[] = [];
    server.onConnection((conn) => {
      const off = conn.onMessage((m) => got.push(m));
      conn.onMessage(() => off());
    });
    const client = server.connect({});
    client.send(1);
    client.send(2);
    await new Promise((r) => setTimeout(r, 5));
    expect(got).toEqual([1]);
  });
});

describe('Negotiator offers', () => {
  it('an offer on a connection that closed meanwhile does not reject (fire-and-forget callers)', async () => {
    const { Negotiator } = await import('../src/transport/webrtc');
    class ClosedPc {
      onicecandidate = null;
      async createOffer() { throw new Error('InvalidStateError: closed'); }
      async setLocalDescription() {}
      close() {}
    }
    const n = new Negotiator({ signaler: { send() {}, onMessage: () => () => {} } as never, remote: 'x', RTCPeerConnectionImpl: ClosedPc as never });
    await expect(n.offer()).resolves.toBeUndefined();
  });
});

describe('WsServerTransport and the ws library limit', () => {
  it('a server made without maxPayload no longer buffers 100 MiB messages: ws closes them at our limit', async () => {
    const server = http.createServer();
    const wss = new WebSocketServer({ server }); // no maxPayload: ws would accept up to 100 MiB
    const t = new WsServerTransport(wss, { authenticate: () => ({}), maxMessageBytes: 4096 });
    expect((wss as unknown as { options: { maxPayload: number } }).options.maxPayload).toBe(4096);
    await new Promise<void>((r) => server.listen(0, r));
    const { WebSocket: WsClient } = await import('ws');
    const c = new WsClient(`ws://127.0.0.1:${(server.address() as { port: number }).port}`);
    await new Promise((r) => c.on('open', r));
    const code = await new Promise<number>((r) => { c.on('close', (k) => r(k)); c.send('x'.repeat(1 << 20)); });
    expect(code).toBe(1009); // "message too big", before it was ever assembled
    await t.close();
    server.close();
  });
});

describe('RtcPeer answering', () => {
  it('a bad candidate sent before the offer does not stop the answer, and a flood of them is not kept', async () => {
    const sent: { description?: { type: string } }[] = [];
    let tried = 0;
    class FakePc {
      onicecandidate: ((e: unknown) => void) | null = null;
      ondatachannel: unknown = null;
      onconnectionstatechange: unknown = null;
      localDescription: { type: string; sdp: string } | null = null;
      remoteDescription: unknown = null;
      createDataChannel() { return { label: '', readyState: 'connecting' }; }
      async createAnswer() { return { type: 'answer', sdp: 'v=0' }; }
      async setLocalDescription(d: { type: string; sdp: string }) { this.localDescription = d; }
      async setRemoteDescription(d: unknown) { this.remoteDescription = d; }
      async addIceCandidate() { tried++; throw new Error('bad candidate'); }
      close() {}
    }
    let onSignal: (m: unknown) => void = () => {};
    const signaler = { send: (m: unknown) => sent.push(m as never), onMessage: (fn: (m: unknown) => void) => ((onSignal = fn), () => {}) };
    const peer = new RtcPeer({ signaler: signaler as never, remote: 'bob', initiator: false, RTCPeerConnectionImpl: FakePc as never });
    for (let i = 0; i < 500; i++) onSignal({ t: 'rtc', from: 'bob', candidate: { candidate: `junk ${i}` } });
    onSignal({ t: 'rtc', from: 'bob', description: { type: 'offer', sdp: 'v=0' } });
    await new Promise((r) => setTimeout(r, 10));
    expect(tried).toBe(64);
    expect(sent.some((m) => m.description?.type === 'answer')).toBe(true);
    peer.close();
  });
});

describe('RtcPeer giving up', () => {
  it('a link that turns closed (disconnected) closes its connection too, so the other side sees it go', () => {
    // Found on a phone that switched from mobile data to wifi in a room: it gave up its link, but
    // the connection stayed up underneath and the PC kept an "open" link to it that nobody read.
    let closed = 0;
    class FakePc {
      onicecandidate: unknown = null;
      ondatachannel: unknown = null;
      onconnectionstatechange: (() => void) | null = null;
      connectionState = 'connecting';
      createDataChannel(label: string) { return { label, readyState: 'connecting' }; }
      async createOffer() { return { type: 'offer', sdp: 'v=0' }; }
      async setLocalDescription() {}
      close() { closed++; }
    }
    const peer = new RtcPeer({ signaler: { send() {}, onMessage: () => () => {} } as never, remote: 'bob', initiator: true, RTCPeerConnectionImpl: FakePc as never });
    const pc = peer.pc as unknown as FakePc;
    pc.connectionState = 'disconnected';
    pc.onconnectionstatechange!();
    expect(peer.status).toBe('closed');
    expect(closed).toBe(1);
  });
});

describe('FloodWatch', () => {
  const peers = (lossy: number, total = 10) =>
    Array.from({ length: total }, (_, i) => ({ expected: 20, received: i < lossy ? 4 : 20 }));
  it('trips after two windows where most peers lose packets, not on one bad peer or one blip', async () => {
    const { FloodWatch } = await import('../src/transport/floodwatch');
    const w = new FloodWatch();
    expect(w.sample(peers(1))).toBe(false);
    expect(w.sample(peers(1))).toBe(false); // one peer on bad wifi
    expect(w.sample(peers(9))).toBe(false); // a blip
    expect(w.sample(peers(0))).toBe(false);
    expect(w.sample(peers(8))).toBe(false);
    expect(w.sample(peers(10))).toBe(true); // two windows in a row: step down
    expect(new FloodWatch().sample(peers(2, 2)) || new FloodWatch().sample(peers(2, 2))).toBe(false); // too few peers to tell
  });
});

describe('VoiceChat', () => {
  it('connects whoever joins first, hands each side the other\'s audio, mutes, and ignores calls nobody joined', async () => {
    const { VoiceChat, proximityVolume } = await import('../src/transport/voice');
    const handlers = new Map<string, Set<(m: unknown) => void>>();
    const signaler = (me: string) => ({
      send: (m: { to: string }) => queueMicrotask(() => handlers.get(m.to)?.forEach((fn) => fn({ ...m, from: me }))),
      onMessage: (fn: (m: unknown) => void) => {
        const set = handlers.get(me) ?? new Set();
        handlers.set(me, set.add(fn));
        return () => set.delete(fn);
      },
    });
    const track = (id: string) => ({ id, enabled: true });
    const stream = (id: string) => { const t = track(id); return { id, getTracks: () => [t], getAudioTracks: () => [t] }; };
    class FakePc {
      static all: FakePc[] = [];
      onicecandidate = null; onconnectionstatechange = null; ontrack: ((e: { streams: unknown[] }) => void) | null = null;
      connectionState = 'new'; localDescription: { type: string; sdp: string } | null = null; remoteDescription: { type: string; sdp: string } | null = null;
      tracks: { stream: { id: string } }[] = [];
      constructor() { FakePc.all.push(this); }
      addTrack(_t: unknown, s: { id: string }) { this.tracks.push({ stream: s }); }
      async createOffer() { return { type: 'offer', sdp: `offer:${this.tracks[0]?.stream.id}` }; }
      async createAnswer() { return { type: 'answer', sdp: `answer:${this.tracks[0]?.stream.id}` }; }
      async setLocalDescription(d: { type: string; sdp: string }) { this.localDescription = d; }
      async setRemoteDescription(d: { type: string; sdp: string }) { this.remoteDescription = d; this.ontrack?.({ streams: [{ id: d.sdp.split(':')[1] }] }); }
      async addIceCandidate() {}
      close() { this.connectionState = 'closed'; }
    }
    const heard: string[] = [];
    const mk = (me: string) => new VoiceChat({ signaler: signaler(me) as never, me, stream: stream(`mic-${me}`) as never, RTCPeerConnectionImpl: FakePc as never, onStream: (p, s) => heard.push(`${me} hears ${p} (${(s as unknown as { id: string }).id})`) });
    const ana = mk('ana'), ben = mk('ben'), eve = mk('eve');
    ben.join(['ana']);                        // ben (higher id) joins first: says hello, nobody listening yet
    await new Promise((r) => setTimeout(r, 5));
    ana.join(['ben']);                        // ana calls
    await new Promise((r) => setTimeout(r, 20));
    expect(heard.sort()).toEqual(['ana hears ben (mic-ben)', 'ben hears ana (mic-ana)']);
    eve.join(['ana']);                        // ana never joined eve: eve's hello gets no call
    await new Promise((r) => setTimeout(r, 20));
    expect(heard.some((h) => h.includes('eve'))).toBe(false);
    ana.mute(true);
    expect(ana.isMuted).toBe(true);
    ana.leave('ben');
    expect(ana.connected).toEqual([]);
    expect([proximityVolume(2, 5, 30, 'linear'), proximityVolume(17.5, 5, 30, 'linear'), proximityVolume(40, 5, 30, 'linear')]).toEqual([1, 0.5, 0]);
    // The default fades as sound does: quickly near, slowly far, silent from `far`.
    expect(proximityVolume(5)).toBe(1);
    expect(proximityVolume(30)).toBe(0);
    expect(proximityVolume(10)).toBeCloseTo(0.4, 5); // twice as far as `near`: far below half already
    expect(proximityVolume(10)).toBeLessThan(proximityVolume(10, 5, 30, 'linear'));
    let last = 1;
    for (let d = 5; d <= 30; d += 0.5) {
      const v = proximityVolume(d);
      expect(v).toBeLessThanOrEqual(last); // never louder further away
      expect(v).toBeGreaterThanOrEqual(0);
      last = v;
    }
  });
});

describe('review: TokenBucket', () => {
  it('a clock set back does not drain it, and NaN costs are refused', async () => {
    const { TokenBucket } = await import('../src/transport/ratelimit');
    let t = 10_000;
    const b = new TokenBucket(5, 1, () => t);
    expect(b.take(3)).toBe(true);
    t -= 60_000; // the clock jumps back a minute
    expect(b.take(2)).toBe(true);
    expect(b.take(Number.NaN)).toBe(false);
    expect(b.take(-5)).toBe(false);
    expect(b.take()).toBe(false); // still empty: NaN did not open it
  });
});

describe('review: router strikes', () => {
  it('forgets strikes after a minute, but still closes a flood', async () => {
    const { MessageRouter } = await import('../src/transport/router');
    let t = 0, closed = 0;
    const handlers: ((m: unknown) => void)[] = [];
    const conn = { id: 1, meta: {}, onMessage: (f: (m: unknown) => void) => handlers.push(f), close: () => closed++, send: () => {} } as never;
    new MessageRouter({ maxStrikes: 3, now: () => t }).attach(conn);
    for (let i = 0; i < 10; i++) { handlers[0]!({ t: 'nope' }); handlers[0]!({ t: 'nope' }); t += 61_000; }
    expect(closed).toBe(0);
    handlers[0]!({ t: 'nope' }); handlers[0]!({ t: 'nope' }); handlers[0]!({ t: 'nope' });
    expect(closed).toBe(1);
  });
  it('a WebSocket client gone while being authenticated never shows up as a connection', async () => {
    let onConn: ((s: WsSocketLike, r: IncomingMessage) => void) | undefined;
    const wss: WsServerLike = { on: (_e: string, fn: (s: WsSocketLike, r: IncomingMessage) => void) => void (onConn = fn), close: (cb?: () => void) => void cb?.() };
    const handlers: Record<string, () => void> = {};
    const socket = { send() {}, close() {}, on: (e: string, fn: () => void) => void (handlers[e] = fn) } as unknown as WsSocketLike;
    let release!: (v: object) => void;
    const t = new WsServerTransport(wss, { authenticate: () => new Promise<object>((r) => (release = r)) });
    const seen: unknown[] = [];
    t.onConnection((c) => seen.push(c));
    onConn!(socket, { headers: {} } as IncomingMessage);
    handlers.close!(); // leaves before the (slow) authentication answers
    release({ user: 'x' });
    await new Promise((r) => setTimeout(r, 0));
    expect(seen).toHaveLength(0);
    expect(t.size).toBe(0);
    await t.close();
  });
});
