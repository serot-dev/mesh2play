// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * The quick start, for real: a hub over HTTP and two players in a room, linked over WebRTC. Each
 * moves its own character, both see the other move, and they go for the same chest: one gets it.
 * In a browser the code is the same; in Node, node-datachannel gives WebRTC.
 *
 * Run: npx tsx examples/quick-start/run.ts
 */
import { createServer } from 'node:http';
import { createHub, toNodeHandler } from '@mesh2play/hub/server';
import { MemoryStore, joinWorld, own, shared, type RoomChoice } from 'mesh2play';

// ---------- 1. The hub (for a real game: upload hub-php/ to your hosting, or run it on a server) ----------
const hub = createHub({
  secret: process.env.HUB_SECRET ?? 'dev-only-secret-change-me-0123456789abcdef',
  guests: { ttlDays: 1 }, // plays with no account
  roomTypes: { party: { max: 4, visibility: ['private', 'public'] } },
});
const server = createServer(toNodeHandler(hub.fetch)).listen(0);
await new Promise((r) => server.once('listening', r));
const hubUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

// WebRTC: browsers have it built in.
const { RTCPeerConnection } = await import('node-datachannel/polyfill');
Object.assign(globalThis, { RTCPeerConnection });

// ---------- 2. The game: what each thing is, and its rules ----------
type Hero = { x: number; y: number };
type Move = { dx: number; dy: number };
type Chest = { owner: string | null };

const hero = own<Hero, Move>({
  idle: { dx: 0, dy: 0 },
  spawn: () => ({ x: 0, y: 0 }),
  step: (h, m) => ({ x: h.x + m.dx, y: h.y + m.dy }),
});
const chest = shared<Chest, null>({
  spawn: () => ({ owner: null }),
  step: (c, actions, _near, ctx) => {
    for (const a of actions) {
      if (c.owner) ctx.refuse(a); // somebody got there first
      else c = { owner: a.by };
    }
    return c;
  },
});

// ---------- 3. A player: this is what your page does ----------
const join = (room: RoomChoice) =>
  joinWorld({ hub: hubUrl, game: { id: 'quick-start', version: '1' }, things: { hero, chest }, room, store: new MemoryStore() }); // (no `store` in a browser: it uses localStorage)

const ana = await join({ create: { type: 'party', visibility: 'private' } });
console.log('ana opened a room; its code to share:', ana.room!.code);
const ben = await join({ join: ana.room!.code });

const until = async (what: string, ok: () => boolean) => {
  for (const end = Date.now() + 20_000; !ok(); await new Promise((r) => setTimeout(r, 20))) if (Date.now() > end) throw new Error(`waited for: ${what}`);
};
await until('ana and ben see each other', () => ana.players.includes(ben.me) && ben.players.includes(ana.me));

// ---------- 4. Your own thing: at once ----------
ana.move({ dx: 1, dy: 0 });
await until('ben sees ana move', () => (ben.view<Hero>('hero').get(ana.me)?.state.x ?? 0) > 5);
ana.move({ dx: 0, dy: 0 });
console.log('ben sees ana move; waits:', ben.net().waits, '· way:', ben.net().links[0]!.route);

// ---------- 5. A thing of both: one gets it ----------
const [a, b] = [ana, ben].map((w) => w.shared<Chest, null>('chest'));
await until('somebody keeps the chest', () => !!a!.leader && a!.leader === b!.leader);
const tries = await Promise.all([a!.attempt('open', null).outcome, b!.attempt('open', null).outcome]);
await until('both see whose it is', () => !!a!.state.owner && a!.state.owner === b!.state.owner);
console.log('both went for the chest:', [...tries].sort().join(' and '));

await Promise.all([ana.leave(), ben.leave()]);
server.close();
console.log('done');
process.exit(0);
