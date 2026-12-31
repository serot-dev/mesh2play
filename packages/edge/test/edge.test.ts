// Mesh2Play — developed by Serot.Dev — MIT License
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket as Ws } from 'ws';
import { HubClient, type EdgeStatus } from '@mesh2play/hub';
import { createHub, toNodeHandler, type HubOptions } from '@mesh2play/hub/server';
import { Mesh2Play, MemoryStore, joinWorld, own, shared, type JoinOptions, type World } from 'mesh2play';
import { edgeKey, createEdge, type Edge, type EdgeOptions } from '../src';

const SECRET = 'an edge hub secret of 32 characters or more';
const g = globalThis as { WebSocket?: unknown; RTCPeerConnection?: unknown };
const before = { ws: g.WebSocket, rtc: g.RTCPeerConnection };
const closing: (() => unknown)[] = [];

/** A network that blocks UDP: WebRTC never gets through. */
class Blocked {
  connectionState = 'new';
  iceConnectionState = 'new';
  iceGatheringState = 'new';
  signalingState = 'stable';
  createDataChannel() {
    return { readyState: 'connecting', close() {}, send() {}, addEventListener() {}, removeEventListener() {} };
  }
  createOffer = async () => ({ type: 'offer', sdp: 'v=0' });
  createAnswer = async () => ({ type: 'answer', sdp: 'v=0' });
  setLocalDescription = async () => {};
  setRemoteDescription = async () => {};
  addIceCandidate = async () => {};
  addEventListener() {}
  removeEventListener() {}
  close() {}
}

beforeEach(() => {
  g.WebSocket ??= Ws; // (Node before 22)
  g.RTCPeerConnection = Blocked;
});
afterEach(async () => {
  for (const fn of closing.splice(0).reverse()) await fn();
  Object.assign(g, { WebSocket: before.ws, RTCPeerConnection: before.rtc });
});

const until = async (ok: () => boolean, what: string, ms = 15_000): Promise<void> => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`did not happen: ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
};
const listen = async (server: Server, port = 0) => {
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', r));
  closing.push(() => (server.close(), server.closeAllConnections()));
  return (server.address() as AddressInfo).port;
};
/** An address nobody else has, known before anything listens there. */
const freePort = async () => {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as AddressInfo;
  await new Promise((r) => s.close(r));
  return port;
};

async function app(o: { edges?: number; hub?: Partial<HubOptions>; edge?: Partial<EdgeOptions> } = {}) {
  const ports = await Promise.all([...Array(o.edges ?? 1)].map(freePort)), secrets = ports.map((_, i) => `${SECRET} ${i}`);
  const hub = createHub({
    secret: 'h'.repeat(40), adminToken: 'admin-token', bcryptCost: 4, ratePerMinute: 100_000, iceServers: [], committeeValuePerHour: 100,
    edges: ports.map((port, i) => ({ url: `http://127.0.0.1:${port}`, key: edgeKey(secrets[i]!), region: `r${i}` })), ...o.hub,
  });
  const url = `http://127.0.0.1:${await listen(createServer(toNodeHandler(hub.fetch)))}`;
  const start = async (i: number): Promise<Edge> => {
    const a = await createEdge({ hub: url, app: { id: 'arena', version: '1' }, secret: secrets[i]!, port: ports[i]!, log: () => {}, ...o.edge });
    closing.push(() => a.close());
    await until(() => a.stats().hub, 'the edge hub in the hub');
    return a;
  };
  const edges: Edge[] = [];
  for (let i = 0; i < ports.length; i++) edges.push(await start(i));
  let n = 0;
  const player = async (x: Partial<JoinOptions> = {}): Promise<World> => {
    const session = await Mesh2Play.create({ hubUrl: url, store: new MemoryStore() });
    await session.register(`p${++n}@example.com`, 'a-good-password-123');
    const w = await joinWorld({ hub: session, app: { id: 'arena', version: '1' }, things: { dot }, room: { quick: { type: 'default' } }, ...x });
    closing.push(() => w.leave());
    return w;
  };
  return { hub, url, edges, start, player, ports };
}

const dot = own<{ x: number }, number>({ idle: 0, spawn: () => ({ x: 0 }), step: (d, dx) => ({ x: d.x + dx }) });
type Chest = { open: string | null };
const chest = shared<Chest, null>({
  spawn: () => ({ open: null }),
  step: (c, acts) => ({ open: c.open ?? acts.find((a) => a.name === 'open')?.by ?? null }),
  gives: (was, is) => (is.open && !was.open ? [{ id: 'gold', player: is.open, add: { gold: 5000 } }] : []),
  fresh: (c) => !c.open,
  importance: 'normal',
});

describe('an edge hub', () => {
  it('two players whose networks let no UDP through play together in a moment, with nothing said in the game', async () => {
    const { url, player, edges } = await app(), staff = new HubClient({ url });
    const how = async () => (await staff.adminEdges('admin-token')).edges[0]!;
    /** (What it tells the hub takes a moment to get there.) */
    const soon = async (ok: (x: EdgeStatus) => boolean) => {
      for (let i = 0; i < 100 && !ok(await how()); i++) await new Promise((r) => setTimeout(r, 20));
      return how();
    };
    expect(await soon((x) => x.up)).toMatchObject({ up: true, since: null, players: 0, copies: 0 }); // nobody plays through it yet
    const a = await player();
    await until(() => a.net().edge !== null, 'linked with the edge hub');
    expect(a.net().edge).toMatchObject({ region: 'r0' });
    const t = Date.now(), b = await player();
    await until(() => a.net().links[0]?.route === 'bridge' && b.net().links[0]?.route === 'bridge', 'they reach each other');
    expect(Date.now() - t).toBeLessThan(5000);
    b.move(1);
    await until(() => (a.view<{ x: number }>('dot').get(b.me)?.state.x ?? 0) > 10, 'one sees the other move');
    expect(edges[0]!.stats()).toMatchObject({ links: 2, carrying: 1, watching: 0, hub: true });
    expect(await soon((x) => x.players === 2)).toMatchObject({ up: true, players: 2, copies: 1 });
    await edges[0]!.close();
    expect((await soon((x) => !x.up)).up).toBe(false);
  });

  it('its edge hub goes: they go on through the next one; with none left the game says who it does not reach, and one that comes back is found', async () => {
    const { player, edges, start } = await app({ edges: 2 });
    const [a, b] = [await player(), await player()];
    const bridged = () => [a, b].every((w) => w.net().links[0]?.route === 'bridge');
    await until(() => a.net().edge !== null && b.net().edge !== null && bridged(), 'reached');
    const first = a.net().edge!.region === 'r0' ? 0 : 1;
    await edges[first]!.close();
    await until(() => a.net().edge?.region === `r${1 - first}` && b.net().edge?.region === `r${1 - first}` && bridged(), 'through the other');
    await edges[1 - first]!.close();
    await until(() => a.net().edge === null && !bridged(), 'none left');
    await start(1 - first);
    // (They ask again later each time, every 30 s at most.)
    await until(() => a.net().edge !== null && b.net().edge !== null && bridged(), 'back', 45_000);
  }, 90_000);

  it('who the staff bans is let go, and not let in again', async () => {
    const { player, edges } = await app();
    const [a, b] = [await player(), await player()];
    await until(() => edges[0]!.stats().links === 2, 'both linked');
    await a.session.hub!.adminVerdict('admin-token', { account: b.account, kind: 'cheating', reason: 'a test', until: 0 });
    await until(() => edges[0]!.stats().links === 1, 'let go', 60_000);
    expect(a.net().edge).not.toBeNull();
  }, 70_000);

  it('it watches what a thing gives, and the hub takes it whole: past what a committee may give, and at once', async () => {
    const { player, edges } = await app({ edge: { things: { chest } } });
    const things = { dot, chest }, room = { create: { type: 'default' } } as const;
    const a = await player({ things, room }), join = { join: a.room!.code }, b = await player({ things, room: join }), c = await player({ things, room: join });
    await until(() => edges[0]!.stats().links === 3, 'linked');
    const chests = [a, b, c].map((w) => w.shared<Chest, null>('chest:hall'));
    await until(() => chests.every((x) => x.state?.open === null && x.members.length === 2), 'a chest');
    await until(() => edges[0]!.stats().watching === 1, 'watched by the edge hub');
    // …and its leader has the edge hub's word that its state is true (it saw it new).
    type Entry = { c: { isLeader: boolean }; watched?: { w: { on: Map<string, { sure: boolean }> } } };
    const sure = (w: World) => [...(w as unknown as { sharedThings: Map<string, Entry> }).sharedThings.values()].some((e) => e.c.isLeader && [...(e.watched?.w.on.values() ?? [])].some((x) => x.sure));
    await until(() => [a, b, c].some(sure), 'the leader knows');
    chests[1]!.act('open', null);
    let gold = 0;
    await until(() => (void b.session.hub!.assets().then((x) => (gold = x.balances.gold ?? 0), () => {}), gold > 0), 'given', 20_000);
    expect(gold).toBe(5000);
  }, 60_000);

  it('the hub does not list it, or cannot be reached: it says so, takes nobody, and goes in when it can', async () => {
    const said: string[] = [];
    const port = await freePort(), hubPort = await freePort();
    const a = await createEdge({ hub: `http://127.0.0.1:${hubPort}`, app: { id: 'arena' }, secret: SECRET, port, log: (t) => said.push(t) });
    closing.push(() => a.close());
    const get = async (path: string) => fetch(`http://127.0.0.1:${port}${path}`);
    expect([(await get('/ping')).status, (await get('/health')).status]).toEqual([503, 503]);
    const ws = new Ws(`ws://127.0.0.1:${port}/link`), out: string[] = [];
    ws.on('error', (e) => out.push(e.message));
    await until(() => out.length === 1, 'refused');
    expect(out[0]).toContain('503');
    await until(() => said.length === 1, 'said');
    expect(said[0]).toMatch(/did not take it in/);
    const hub = createHub({ secret: 'h'.repeat(40), bcryptCost: 4, edges: [{ url: 'wss://x.example', key: a.key }] });
    await listen(createServer(toNodeHandler(hub.fetch)), hubPort);
    await until(() => a.stats().hub, 'in, once there is a hub', 20_000);
    expect((await get('/ping')).status).toBe(204);
    expect(await (await get('/health')).json()).toEqual({ links: 0, carrying: 0, watching: 0, hub: true });
  }, 30_000);
});
