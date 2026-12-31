// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `@mesh2play/edge`: an edge hub, optional: a server of yours that is always there on the players'
 * mesh. It introduces players to each other in a moment, asks the hub for all of them at once, carries for those that cannot link, and
 * watches what shared things give. It cannot read what it carries, and a game goes on without it.
 * @packageDocumentation
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { WebSocketServer } from 'ws';
import { EdgeDoor, HubSignaler, Netmap, PeerLinks, Weave, type ClientChannel } from '@mesh2play/weave';
import { publicKeyOf, sha256 } from '@mesh2play/proof';
import { Desk } from './desk';
import { Mesh2Play, joinWorld, type Connect, type JoinOptions, type World } from 'mesh2play';

/** Options for `createEdge`. */
export interface EdgeOptions {
  /** The hub's address; it lists this edge hub (`edges`: its address and its key). */
  hub: string;
  /** The app, as in `joinWorld`. Its version matters only with `things`. */
  app: { readonly id: string; readonly version?: string };
  /** One of the hub's worlds, if the app has them, as in `joinWorld`. */
  world?: string;
  /**
   * A text only this edge hub knows, 32 characters at least: its key comes from it (`edgeKey`), so the
   * same one gives the same key wherever it runs, with nothing to keep on disk.
   */
  secret: string;
  /** Where it listens (default 8788). Behind a proxy that brings HTTPS: a page on `https://` only links with `wss://`. */
  port?: number;
  /** An HTTP server of yours to take links on, in place of its own (`port`): its `/link`, `/ping` and `/health`. */
  server?: Server;
  /**
   * The game's shared things (`shared`, as in `joinWorld`): it watches those that give something of
   * value, and what it saw the hub takes with no limit. Without them it only links and carries.
   */
  things?: JoinOptions['things'];
  /** Things it watches at once, at most (default 200). */
  watch?: number;
  /** Most players linked at once (default 2,000), and from one address (default 64). */
  maxLinks?: number;
  maxPerAddress?: number;
  /** What it carries for others in a second: in all (default 12,000,000 bytes, about 100 Mbit/s) and for one pair (default 64,000). */
  bytesPerSecond?: number;
  bytesPerPair?: number;
  /** Behind a proxy or a cloud's load balancer: take the players' addresses from `X-Forwarded-For`. */
  trustProxy?: boolean;
  /** Where to say what happens (default: the console). */
  log?: (text: string) => void;
}

/** How an edge hub is doing (`Edge.stats`, and `GET /health`). */
export interface EdgeStats {
  /** Players linked now. */
  readonly links: number;
  /** Pairs of players it carried for in the last ten seconds. */
  readonly carrying: number;
  /** Things it watches now. */
  readonly watching: number;
  /** Whether it is in the hub: without it, it takes no new players. */
  readonly hub: boolean;
}

/** An edge hub that is running. */
export interface Edge {
  /** Its public key: what the hub lists it by. */
  readonly key: string;
  /** Where it listens. */
  readonly port: number;
  stats(): EdgeStats;
  /** Lets the players go, who link with another edge hub or go on without, and stops. */
  close(): Promise<void>;
}

const secretKeyOf = (secret: string): string => {
  if (secret.length < 32) throw new Error('edge hub: its secret needs 32 characters at least');
  return sha256(`m2p.edge|${secret}`);
};

/** The public key of the edge hub with this secret: what the hub's `edges` lists. */
export const edgeKey = (secret: string): string => publicKeyOf(secretKeyOf(secret));

/** A channel that never opens: an edge hub links with nobody, players link with it. */
const nobody = (): ClientChannel => ({ kind: 'websocket', status: 'closed', send: () => {}, onMessage: () => () => {}, onStatus: () => () => {}, close: () => {} });

/**
 * Starts an edge hub: it listens, comes into the hub by its key (again and again until it can), and
 * takes the players' links.
 *
 * @example
 * ```ts
 * const edge = await createEdge({ hub: 'https://hub.example.com', app: { id: 'race' }, secret: process.env.EDGE_SECRET! });
 * process.on('SIGTERM', () => void edge.close().then(() => process.exit(0)));
 * ```
 */
export async function createEdge(o: EdgeOptions): Promise<Edge> {
  const secretKey = secretKeyOf(o.secret), key = publicKeyOf(secretKey);
  const log = o.log ?? ((text: string) => console.log(`mesh2play edge hub: ${text}`));
  let session: Mesh2Play | undefined;
  let weave: Weave | undefined, links: PeerLinks | undefined, world: World | undefined, watching = () => 0, closed = false;
  const stats = (): EdgeStats => ({ links: links?.open.length ?? 0, carrying: weave?.carrying ?? 0, watching: watching(), hub: world !== undefined });

  const answer = (req: IncomingMessage, res: ServerResponse): boolean => {
    const path = (req.url ?? '').split('?')[0];
    if (path !== '/ping' && path !== '/health') return false;
    // (Neither, until it is in the hub: the players measure how near it is by `/ping`, and try another.)
    const health = path === '/health';
    res.writeHead(!world ? 503 : health ? 200 : 204, { 'access-control-allow-origin': '*', 'cache-control': 'no-store', ...(health ? { 'content-type': 'application/json' } : {}) });
    res.end(health ? JSON.stringify(stats()) : undefined);
    return true;
  };
  const server = o.server ?? createServer((req, res) => void (answer(req, res) || res.writeHead(404).end()));
  if (o.server) o.server.prependListener('request', (req, res) => void answer(req, res));
  // (Until it is in the hub it knows neither who is banned nor what is published: the players try another.)
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1 << 20, perMessageDeflate: false });
  server.on('upgrade', (req, socket, head) => {
    if ((req.url ?? '').split('?')[0] !== '/link') return void (o.server || socket.destroy());
    if (!world) return void socket.end('HTTP/1.1 503 Service Unavailable\r\n\r\n');
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  const connect: Connect = async ({ hub, me, app, sign }) => {
    let banned = (_: string) => false;
    const desk = new Desk({ relay: (ask) => hub.edgeRelay(ask), status: () => hub.status(), signIn: () => session!.signInAsEdge(secretKey) });
    const door = new EdgeDoor(wss, {
      me, sign: sign!, refuse: (p) => banned(p), answer: (p, what) => desk.answer(p, what),
      ...(o.maxLinks !== undefined ? { maxLinks: o.maxLinks } : {}), ...(o.maxPerAddress !== undefined ? { maxPerAddress: o.maxPerAddress } : {}), ...(o.trustProxy ? { trustProxy: true } : {}),
    });
    const room = `m:${app}`.slice(0, 64), hubFns = new Set<Parameters<NonNullable<Awaited<ReturnType<Connect>>['onHub']>>[0]>();
    // It is in the game's mesh room as any player: the hub draws it from there to watch things.
    const lobby = new HubSignaler({ hub, room, peer: me, onStatus: (s) => hubFns.forEach((fn) => fn(s)) });
    lobby.setInfo('d=p;v=1');
    const mine = (links = new PeerLinks({ signaler: lobby, me, maxPeers: Infinity, reserveOutbound: 0, accept: () => false, create: nobody }));
    const now = new Map<string, ClientChannel>();
    door.onLink((player, channel) => {
      now.set(player, channel);
      desk.came(player);
      channel.onStatus((s) => s === 'closed' && now.get(player) === channel && (now.delete(player), desk.gone(player)));
      mine.adopt(player, channel);
    });
    const w = (weave = new Weave({
      links: mine, signaler: lobby, me, netmap: new Netmap(), computer: true, member: () => false, pass: () => true, hubLane: false, probe: false,
      edge: o.bytesPerSecond === undefined ? {} : { bytesPerSecond: o.bytesPerSecond },
      ...(o.bytesPerPair !== undefined ? { bridgeBytesPerSecond: o.bytesPerPair } : {}),
    }));
    // Whoever is banned while linked goes; and its presence in the hub is kept (again, if it was not reached).
    const sweep = setInterval(() => mine.open.forEach((p) => banned(p) && mine.drop(p)), 5000);
    const there = setInterval(() => void lobby.start().catch(() => {}), 60_000);
    void lobby.start().catch(() => {});
    return {
      send: (p, m, x) => mine.isOpen(p) && w.send(p, m, x),
      broadcast: () => 0,
      onMessage: (fn) => w.onMessage(fn),
      onStatus: (fn) => mine.onStatus(fn),
      peers: [],
      route: (p) => (mine.isOpen(p) ? 'direct' : 'none'),
      enter: () => Promise.resolve(),
      contacts: [],
      connect: () => {},
      release: () => {},
      get neighbours() {
        return mine.open;
      },
      rttOf: (p) => w.rttOf(p),
      lawful: (fn) => void (banned = fn),
      onHub: (fn) => (hubFns.add(fn), () => void hubFns.delete(fn)),
      close: () => {
        clearInterval(sweep);
        clearInterval(there);
        desk.close();
        door.close();
        w.close();
        lobby.stop();
      },
    };
  };

  /** Into the hub, and the game's mesh: again, a little later each time, until it can. */
  const enter = async (): Promise<void> => {
    for (let n = 0; !closed; n++) {
      try {
        session = await Mesh2Play.create({ hubUrl: o.hub });
        await session.signInAsEdge(secretKey);
        const w = await joinWorld({ hub: session, app: { id: o.app.id, version: o.app.version ?? '0' }, ...(o.world !== undefined ? { world: o.world } : {}), things: o.things ?? {}, witness: o.things ? (o.watch ?? 200) : false, spawn: false, hz: 20, connect });
        if (closed) return void (await w.leave());
        watching = () => w.net().watching;
        world = w;
        return log(`in the hub, taking links as ${key}`);
      } catch (e) {
        const code = (e as { code?: string }).code;
        if (n % 10 === 0) log(code === 'unauthorized' ? `the hub does not list the key ${key} (its option "edges"), or its clock is off; trying again` : `the hub did not take it in (${code ?? (e as Error).message}); trying again`);
        await new Promise((r) => setTimeout(r, Math.min(60_000, 1000 * 2 ** n)));
      }
    }
  };

  if (!o.server) await new Promise<void>((done, failed) => server.once('error', failed).listen(o.port ?? 8788, () => done()));
  const at = server.address();
  void enter();
  return {
    key,
    port: at && typeof at === 'object' ? at.port : (o.port ?? 0),
    stats,
    async close() {
      closed = true;
      const w = world;
      world = undefined;
      await w?.leave().catch(() => {});
      for (const c of wss.clients) c.close(4000, 'closing');
      wss.close();
      if (!o.server) await new Promise<void>((done) => (server.close(() => done()), server.closeAllConnections?.()));
    },
  };
}
