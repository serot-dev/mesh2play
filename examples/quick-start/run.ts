// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Quick start, end to end and for real: a hub over HTTP, two players that log
 * in, pick a world, find each other and open a direct WebRTC channel.
 * The browser code is the same; in Node we use node-datachannel for WebRTC.
 *
 * Run: npx tsx examples/quick-start/run.ts
 */
import { createServer } from 'node:http';
import { createHub, toNodeHandler } from '@mesh2play/hub/server';
import { HubSignaler, PeerLinks } from '@mesh2play/mesh';
import { MemoryStore, Mesh2Play } from '@mesh2play/sdk';

// ---------- 1. The hub (in production: upload hub-php/ to your hosting instead) ----------
const hub = createHub({
  secret: process.env.HUB_SECRET ?? 'dev-only-secret-change-me-0123456789abcdef',
  worlds: [{ id: 'eu1', name: 'Europe 1', region: 'eu' }, { id: 'global', name: 'Global' }],
  bcryptCost: 4, // dev only: keep the default (12) in production
});
const server = createServer(toNodeHandler(hub.fetch)).listen(0);
await new Promise((r) => server.once('listening', r));
const hubUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
console.log('hub on', hubUrl);

// WebRTC: browsers have RTCPeerConnection built in; Node needs a polyfill.
const { RTCPeerConnection } = await import('node-datachannel/polyfill');

// ---------- 2. A player: what your game client does ----------
async function player(name: string) {
  const game = await Mesh2Play.create({ hubUrl, store: new MemoryStore() }); // browser: store = localStorage
  await game.register(`${name}@example.com`, 'a-good-password');             // or game.login / loginWithGoogle
  const me = (await game.deviceKey()).publicKey;

  const worlds = await game.worlds();                                         // server picker
  const world = worlds.find((w) => w.id === 'eu1')!;
  const room = `${world.id}:town`;

  const signaler = new HubSignaler({ hub: game.hub!, room, peer: me, fastPoll: 200 });
  const peers = await signaler.start();                                       // who is already here
  return { name, game, me, room, signaler, peers };
}

// ---------- 3. Direct connections ----------
const rtc = {
  RTCPeerConnectionImpl: RTCPeerConnection as unknown as typeof globalThis.RTCPeerConnection,
  // browsers: iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] (+ a TURN server for strict NATs)
};

const ana = await player('ana');
const anaLinks = new PeerLinks({ signaler: ana.signaler, me: ana.me, rtc });
anaLinks.connectAll(ana.peers);                  // nobody yet; newcomers are accepted automatically

const ben = await player('ben');
console.log(`ben joined ${ben.room} and sees ${ben.peers.length} player(s)`);
const benLinks = new PeerLinks({ signaler: ben.signaler, me: ben.me, rtc });
benLinks.connectAll(ben.peers);                  // ana

const got = new Promise<unknown>((resolve) => anaLinks.onMessage((_from, msg) => resolve(msg)));
await new Promise<void>((resolve) => benLinks.onStatus((_p, s) => s === 'open' && resolve()));
benLinks.broadcast({ t: 'hello', from: 'ben' });                  // reliable lane
benLinks.broadcast({ t: 'pos', x: 10, y: 4 }, { reliable: false }); // fast lane (UDP-like)
console.log('ana received over WebRTC:', await got);

// ---------- 4. Fair randomness ----------
const rng = await ana.game.loot('chest:town:1');
console.log('ana opens a chest (same result on every retry):', rng.int(1, 100));

// ---------- 5. Clean up ----------
anaLinks.close();
benLinks.close();
for (const p of [ana, ben]) p.signaler.stop();
server.close();
console.log('done');
