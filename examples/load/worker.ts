// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * One load-test process: P simulated players with real HTTP to the hub and
 * real WebRTC data channels (node-datachannel) to the players of their room,
 * which may live in other processes. Driven by run.ts over IPC.
 */
import { RTCPeerConnection } from 'node-datachannel/polyfill';
import { HubClient } from '@mesh2play/hub';
import { HubSignaler, PeerLinks } from '@mesh2play/weave';
import { msgpackCodec } from '@mesh2play/weave/msgpack';
import { DeltaCodec } from '@mesh2play/verified';
import { generateKeyPair, signBatch, type Receipt } from '@mesh2play/proof';

const [hubUrl, first, count, roomSize, admin] = [process.argv[2]!, Number(process.argv[3]), Number(process.argv[4]), Number(process.argv[5]), process.argv[6]!];
type Player = { i: number; c: HubClient; id: string; k: { secretKey: string; publicKey: string }; links?: PeerLinks; sig?: HubSignaler };
const players: Player[] = [];
const lat: Record<string, number[]> = {};
let errors = 0;
const timed = async <T>(name: string, fn: () => Promise<T>): Promise<T | undefined> => {
  const t = performance.now();
  try {
    return await fn();
  } catch {
    errors++;
    return undefined;
  } finally {
    (lat[name] ??= []).push(performance.now() - t);
  }
};
const send = (m: unknown) => process.send!(m);
const codec = new DeltaCodec({ x: { step: 0.25 }, y: { step: 0.25 }, hp: 'int' });
const wire = msgpackCodec();
const run = `${process.pid.toString(36)}${Date.now().toString(36)}`;

async function register() {
  await Promise.all(Array.from({ length: count }, async (_, n) => {
    const i = first + n;
    const c = new HubClient({ url: hubUrl });
    const r = await timed('register', () => c.register(`load-${run}-${i}@test.dev`, 'a-good-password-123'));
    if (!r) return;
    const k = generateKeyPair();
    await timed('registerKey', () => c.registerKey(k.secretKey, k.publicKey));
    players.push({ i, c, id: r.account.id, k });
  }));
  players.sort((a, b) => a.i - b.i);
}

async function connect(runId: string) {
  const want = roomSize - 1;
  const opened: number[] = [];
  await Promise.all(players.map(async (p) => {
    const room = `load-${runId}-${Math.floor(p.i / roomSize)}`;
    p.sig = new HubSignaler({ hub: p.c, room, peer: p.k.publicKey, longPoll: 20 });
    p.links = new PeerLinks({ signaler: p.sig, me: p.k.publicKey, maxPeers: 16, rtc: { RTCPeerConnectionImpl: RTCPeerConnection as never, iceServers: [], codec: wire } });
    const t0 = performance.now();
    const peers = (await timed('announce', () => p.sig!.start())) ?? [];
    p.links.connectAll(peers);
    for (let w = 0; w < 300 && p.links.open.length < want; w++) {
      await new Promise((r) => setTimeout(r, 100));
      if (w % 20 === 19) p.links.connectAll((await p.sig!.start().catch(() => [])) as string[]); // late joiners
    }
    if (p.links.open.length >= want) opened.push(performance.now() - t0);
  }));
  return { connected: opened.length, connectMs: opened };
}

async function play(seconds: number) {
  let sent = 0, got = 0;
  const rtts: number[] = [];
  for (const p of players) {
    p.links!.onMessage((from, m) => {
      const msg = m as { t: string; seq: number; at: number; b?: Uint8Array };
      if (msg.t === 'p') {
        got++;
        codec.decode(msg.b!); // real decode cost
        if (msg.seq % 4 === 0) p.links!.send(from, { t: 'e', seq: msg.seq, at: msg.at }, { reliable: false });
      } else if (msg.t === 'e') rtts.push(performance.now() - msg.at);
    });
  }
  const end = performance.now() + seconds * 1000;
  let seq = 0;
  while (performance.now() < end) {
    seq++;
    for (const p of players) {
      const b = codec.encode({ tick: seq, update: [[p.i, { x: (seq % 400) * 0.25, y: p.i * 0.25, hp: 100 - (seq % 100) }]] });
      sent += p.links!.broadcast({ t: 'p', seq, at: performance.now(), b }, { reliable: false });
    }
    await new Promise((r) => setTimeout(r, 50)); // 20 Hz
  }
  await new Promise((r) => setTimeout(r, 500));
  return { sent, got, rtts };
}

async function economy(seconds: number) {
  // The first 3 players of the process act as operator-trusted judges.
  const judges = players.slice(0, 3);
  for (const j of judges) await timed('adminTrust', () => j.c.call('POST', '/admin/trust', { key: j.k.publicKey, trusted: true }, { 'x-admin-token': admin }));
  const end = performance.now() + seconds * 1000;
  let tick = 0, receipts = 0;
  while (performance.now() < end) {
    tick++;
    const r: Receipt[] = players.slice(3).map((p) => ({ kind: 'grant', player: p.id, data: { add: { gold: 1 } }, sector: first, tick, checkpoint: `c${tick}`, value: 1 }));
    const res = await timed('submitBatch', () => judges[0]!.c.submitBatch({ receipts: r, members: judges.map((j) => j.k.publicKey), signatures: judges.map((j) => signBatch(j.k.secretKey, j.k.publicKey, r)) }));
    receipts += res?.results.filter((x) => x.status === 'final').length ?? 0;
    await Promise.all(players.slice(3, 13).map((p) => timed('assets', () => p.c.assets())));
    await new Promise((r) => setTimeout(r, 250));
  }
  return { receipts };
}

process.on('message', async (m: { cmd: string; arg?: number; run?: string }) => {
  if (m.cmd === 'register') {
    await register();
    send({ cmd: 'register', players: players.length, errors });
  } else if (m.cmd === 'connect') send({ cmd: 'connect', ...(await connect(m.run!)), errors });
  else if (m.cmd === 'play') send({ cmd: 'play', ...(await play(m.arg!)), errors });
  else if (m.cmd === 'economy') send({ cmd: 'economy', ...(await economy(m.arg!)), lat, errors });
  else if (m.cmd === 'stop') {
    for (const p of players) {
      p.links?.close();
      p.sig?.stop();
    }
    setTimeout(() => process.exit(0), 200);
  }
});
send({ cmd: 'ready' });
