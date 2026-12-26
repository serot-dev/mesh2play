// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * How a player reaches the others of its game. The default goes player to player (WebRTC), with
 * STUN from the hub; a player without a good direct link is reached through another player linked
 * to both, and through the hub as a last resort. It is opened once, when the player joins the game,
 * and serves every scene: a room, the open world, or neither. Any other way can be plugged in
 * (`JoinOptions.connect`).
 */
import { DEFAULT_ICE_SERVERS, pickEdge, type HubClient, type HubStatusView, type WitnessDraw } from '@mesh2play/hub';
import { AREA_TAG, GameMesh, HubSignaler, Netmap, PeerLinks, SignalRelay, SignalerSet, TOPIC_TAG, Weave, canCarry, describeConnections, estimate, greets, parseCoord, probeNat, type Coord, type NatInfo } from '@mesh2play/mesh';
import { BANS } from './bans';
import { PUBLISHED } from './passed';
import { WITNESS } from './witness';

export type { NatInfo };

/** How messages reach a player now. */
export type Route = 'connecting' | 'direct' | 'bridge' | 'hub' | 'none';

/**
 * Where a player plays: a room (everyone in it links with everyone; with `areas`, a big room where
 * each one links with the players near it, as its areas ask), the open world (by areas too), or neither.
 */
export type Scene = { readonly room: string; readonly areas?: boolean } | 'world' | null;

/** A player's links in its game: what `joinWorld` needs from any transport. */
export interface GameLinks {
  send(peer: string, msg: unknown, options?: { reliable?: boolean }): boolean;
  /** To every player of the room (in the open world, nobody: there the areas choose). */
  broadcast(msg: unknown, options?: { reliable?: boolean }): number;
  onMessage(fn: (from: string, msg: unknown) => void): () => void;
  /** `open` when a player becomes reachable, `closed` when it no longer is. */
  onStatus(fn: (peer: string, status: 'connecting' | 'open' | 'closed') => void): () => void;
  /** The players of the scene this one knows of: every player of the room, or those of the open world it links with. */
  readonly peers: readonly string[];
  route(peer: string): Route;
  /** Into a room, the open world, or neither. Resolves once the scene's players are known. */
  enter(scene: Scene): Promise<void>;
  /** Players of the open world (or of a big room) to ask for a way in, nearest on the Netmap first (empty elsewhere). */
  readonly contacts: readonly string[];
  /** Links with a player of the open world or of a big room (an area neighbour) and takes its messages. */
  connect(peer: string): void;
  /** That player is no longer needed: its link closes unless something else uses it. */
  release(peer: string): void;
  /**
   * Links with a player in any scene for a tree (`World.topic`): it gets none of the scene's
   * messages, only the trees'. Without it, trees work only with the players linked already.
   */
  hold?(peer: string): void;
  /** That tree no longer needs the player: its link closes unless something else uses it. */
  unhold?(peer: string): void;
  /** This player's network, if the transport found it out (`probeNat`). */
  readonly nat?: NatInfo | null;
  /** Its neighbours on the game's mesh, if the transport has one. */
  readonly neighbours?: readonly string[];
  /**
   * Where a player is on the Netmap (`me`: this one, once it has measured enough), if known: the
   * round trip between two players is about the distance between their places (`estimate`).
   */
  placeOf?(peer: string): Coord | undefined;
  /** The round trip last measured on the link to a player, in ms. */
  rttOf?(peer: string): number | undefined;
  /**
   * Whether a player linked with this one is on its network: linked through the local network, seen
   * at the same public address (behind one router), or 3 ms away at most. A committee's substitute is on another network than
   * its leader when it can be, so one outage does not take both.
   */
  sameNetwork?(peer: string): boolean;
  /** Witnesses for a shared thing, drawn by the hub the game's mesh room is on (`HubClient.drawWitnesses`; without it, the home hub). */
  draw?(thing: string): Promise<WitnessDraw>;
  /** The hub's status, when it is known and each time it changes. */
  onHub?(fn: (status: HubStatusView) => void): () => void;
  close(): void;
}

export interface ConnectOptions {
  hub: HubClient;
  /** This player's key. */
  me: string;
  /** The game's id: its players share one mesh (the hub's room `m:<game>`) and one open world (`w:<game>`). */
  game: string;
  /** Carry for other players and keep more neighbours on the game's mesh (default: on computers). */
  bridge?: boolean;
  /**
   * Signs with this player's device key (`me` is its public key). With it, a link to a player that
   * one of this player's links reaches is opened through that player, sealed, not through the hub.
   */
  sign?: (value: unknown) => string;
  /**
   * Edge hubs (optional): the game's signalling rooms (its mesh, its open world, each room's
   * presence) go to the edge chosen for each room (`pickEdge`), with long-poll on a Node edge; the
   * home hub keeps accounts, seats and saves. `live`: on Node edges, the emergency relay for live
   * play between players nobody else can carry. An edge that cannot be reached: the home hub.
   */
  edges?: { readonly urls: readonly string[]; readonly live?: boolean };
}

/** Opens a player's links in its game. */
export type Connect = (o: ConnectOptions) => Promise<GameLinks>;

const sceneKey = (s: Scene) => (s === null ? '' : s === 'world' ? 'w' : `r:${s.room}`);

/**
 * The default way: the hub introduces the players (signalling), they link directly over WebRTC
 * with the hub's STUN, and Weave reaches whoever has no good direct link through a player linked
 * to both. A link to a player that one of this player's links reaches is signalled through that
 * player (sealed, with `sign`), in a few round trips and without the hub. Every player of the game keeps a few neighbours on the game's mesh, the nearest on the
 * Netmap (`GameMesh`): the carriers and detours for any scene. A room's players are those present
 * in its signalling room (`r:<id>`) and all link with each other; the open world's (`w:<game>`) only
 * link with those their areas ask for. Each player tells the hub how it is connected (staff see all
 * of it, the other players its device, network and place), and leaves at once when the page closes.
 */
export const connectWeb: Connect = async ({ hub, me, game, bridge, sign, edges }) => {
  const iceServers = await hub.iceServers().then(
    (r) => r.iceServers,
    () => DEFAULT_ICE_SERVERS.map((s) => ({ urls: [...s.urls] })),
  );
  const carry = bridge ?? canCarry();
  // The hub for a signalling room: its edge (the same for everyone in it), else the home hub.
  const clients = new Map<string, Promise<HubClient>>();
  const hubFor = async (room: string): Promise<HubClient> => {
    if (!edges?.urls.length) return hub;
    const url = pickEdge(room, edges.urls);
    let c = clients.get(url);
    if (!c) clients.set(url, (c = hub.edge(url)));
    return c.catch(() => {
      clients.delete(url); // tried again next time
      return hub;
    });
  };
  const signallerFor = async (room: string, o: { greeter: boolean | ((size: number | undefined) => boolean); greeterPoll: number; onStatus?: (s: HubStatusView) => void }) => {
    const ss = new HubSignaler({ hub: await hubFor(room), room, peer: me, fastPoll: 300, ...o });
    return ss;
  };
  // In the game's mesh room, computers greet every 5 s (they get introduced as carriers); in a
  // scene's room everyone greets every 2 s, so a newcomer's offer is read within seconds. In a big
  // room, only about 16 of its computers do (`greets`): the others are reached through the mesh.
  const meshRoom = `m:${game}`.slice(0, 64);
  const hubFns = new Set<(s: HubStatusView) => void>();
  let status: HubStatusView | undefined;
  const meshSignals = await signallerFor(meshRoom, {
    greeter: (n) => carry && greets(me, meshRoom, n, carry), greeterPoll: 5000,
    onStatus: (s) => {
      status = s;
      for (const fn of [...hubFns]) fn(s);
    },
  });
  const signals = new SignalerSet({ fallback: 'mesh', prefer: 'scene' });
  signals.add('mesh', meshSignals);
  let scene: Scene = null;
  let sceneSignals: HubSignaler | null = null;
  let offScene = () => {};
  /** The scene's players: its presence, and whoever signalled in it since. */
  let present = new Set<string>();
  /** In the open world: the players the areas link with. */
  const asked = new Set<string>();
  const inRoom = () => scene !== null && scene !== 'world';
  /** The open world, or a big room: each player links with those its areas ask for. */
  const byAreas = () => scene === 'world' || (inRoom() && !!(scene as { areas?: boolean }).areas);
  // Only a room's players get its messages; in the open world, only the players the areas linked with.
  const member = (p: string) => (inRoom() ? present.has(p) || asked.has(p) : asked.has(p));
  // Room for a crowd in the open world (each player links with its nearest few dozen at most).
  // The links' signals go through the mesh when a link reaches the other player (Weave decides).
  const relay = new SignalRelay(signals);
  const links = new PeerLinks({ signaler: relay, me, rtc: { iceServers }, maxPeers: carry ? 64 : 40 });
  const netmap = new Netmap();
  // What kind of network this is (asked of the STUN servers once): the neighbours choose carriers by it.
  const nat = probeNat({ iceServers }).catch(() => null);
  const placeOf = (peer: string) => {
    const note = sceneSignals?.notes.get(peer) ?? meshSignals.notes.get(peer);
    return parseCoord(/(?:^|;)g=([^;]*)/.exec(note ?? '')?.[1]) ?? undefined;
  };
  const weave = new Weave({
    links, signaler: signals, me, nat, netmap, placeOf, bridge: carry, computer: carry, member,
    // On Node edges that take it, the emergency relay for live play too.
    ...(edges?.live && edges.urls.length ? { hubLane: { live: true } } : {}),
    ...(sign ? { sign, relay } : {}),
    // Phones pass other players' signals on too, unless the player said not to help.
    carrySignals: bridge !== false,
    // A newcomer to the open world (or a big room) asks for its place before anyone knows it; the
    // trees' messages come from players of any scene, and so do a witness's and its committee's, and what
    // the hub signs for everybody (who is banned, what the staff published).
    pass: (m) => {
      const t = (m as { t?: unknown } | null)?.t;
      return t === TOPIC_TAG || t === WITNESS || t === BANS || t === PUBLISHED || (t === AREA_TAG && byAreas());
    },
  });
  const mesh = new GameMesh({ lobby: meshSignals, links, weave, netmap, me, computer: carry, onPresence: (peers) => signals.saw('mesh', peers.filter((p) => !present.has(p))) });
  void mesh.start().catch(() => {}); // the game's mesh room full, or an old hub: the scenes go on
  /** Closes the links of players no longer needed (unless the mesh or a carried pair uses them). */
  const close = (peers: Iterable<string>) => {
    for (const p of peers) if (!mesh.neighbours.includes(p) && !weave.inUse(p)) links.drop(p);
  };
  const admit = (ss: HubSignaler, peers: string[]) => {
    if (ss !== sceneSignals) return; // left that scene meanwhile
    if (scene === 'world') present = new Set(peers);
    else {
      // Who left the room is no longer one of its players (unless still signalling in it).
      for (const p of [...present]) if (!peers.includes(p) && !weave.live.includes(p)) present.delete(p);
      for (const p of peers) present.add(p);
    }
    signals.saw('scene', peers);
    if (inRoom() && !byAreas()) weave.connectAll(peers);
  };
  // A link that opens with someone not known as a player of the room yet (met on the mesh first, or
  // a newcomer): the room's presence is asked again at once, so its messages are not held back.
  let asking = false;
  const offOpen = links.onStatus((peer, s) => {
    const ss = sceneSignals;
    if (s !== 'open' || !inRoom() || !ss || present.has(peer) || asking) return;
    asking = true;
    setTimeout(() => {
      void ss
        .start()
        .then((peers) => admit(ss, peers), () => {})
        .finally(() => (asking = false));
    }, 300);
  });
  let info = '';
  // Every 15 s: how this player is connected (for the staff view and, in part, the others), and the
  // scene's players asked again.
  const timer = setInterval(
    () =>
      void describeConnections({ weave, links, netmap, neighbours: mesh.neighbours.length })
        .then((text) => {
          info = text;
          meshSignals.setInfo(text);
          sceneSignals?.setInfo(text);
        }, () => {})
        .then(() => {
          // (Not in a big open world: the hub lists 50 players at most, and polls keep this one present.)
          const ss = sceneSignals;
          if (scene === 'world' && (ss?.size ?? 0) > 50) return;
          return ss?.start().then((peers) => admit(ss, peers));
        })
        .catch(() => {}),
    15_000,
  );
  const hide = () => {
    sceneSignals?.stop();
    meshSignals.stop();
  };
  const g = globalThis as { addEventListener?: (t: string, f: () => void) => void; removeEventListener?: (t: string, f: () => void) => void };
  g.addEventListener?.('pagehide', hide);
  return {
    send: (peer, msg, o) => weave.send(peer, msg, o),
    broadcast: (msg, o) => (inRoom() ? weave.broadcast(msg, o) : 0),
    onMessage: (fn) => weave.onMessage(fn),
    onStatus: (fn) => weave.onStatus(fn),
    get peers() {
      return weave.peers;
    },
    route: (peer) => weave.route(peer),
    async enter(next) {
      if (sceneKey(next) === sceneKey(scene)) return;
      if (sceneSignals) {
        offScene();
        signals.remove('scene');
        sceneSignals.stop();
        sceneSignals = null;
      }
      present = new Set();
      asked.clear();
      scene = next;
      close(weave.tidy());
      if (next === null) return;
      const room = (next === 'world' ? `w:${game}` : `r:${next.room}`).slice(0, 64);
      const greeter = (n: number | undefined) => greets(me, room, n, carry);
      let ss = await signallerFor(room, { greeter, greeterPoll: 2000 });
      if (scene !== next) return; // another scene was entered meanwhile
      sceneSignals = ss;
      signals.add('scene', ss);
      offScene = ss.onMessage((m) => {
        const from = (m as { from?: unknown } | null)?.from;
        if (typeof from === 'string' && ss === sceneSignals) present.add(from);
      });
      if (info) ss.setInfo(info);
      try {
        const peers = await ss.start().catch(async (e: unknown) => {
          // The edge cannot be reached: the home hub instead.
          if (!edges?.urls.length || ss !== sceneSignals || (e as { code?: string })?.code === 'room_full') throw e;
          offScene();
          signals.remove('scene');
          ss.stop();
          ss = new HubSignaler({ hub, room, peer: me, fastPoll: 300, greeter, greeterPoll: 2000 });
          sceneSignals = ss;
          signals.add('scene', ss);
          offScene = ss.onMessage((m) => {
            const from = (m as { from?: unknown } | null)?.from;
            if (typeof from === 'string' && ss === sceneSignals) present.add(from);
          });
          return ss.start();
        });
        admit(ss, peers);
        // The scene's room polled in the mesh room's polls (when both are on one hub): one request, not two.
        if (ss === sceneSignals) meshSignals.carry(ss);
      } catch (e) {
        // The open world's room full (more players than the hub's limit): no contacts, the areas
        // still find their way through the players met later. A room's: it cannot be played
        // (unless another scene was entered meanwhile).
        if (next !== 'world' && ss === sceneSignals) throw e;
      }
    },
    get contacts() {
      if (!byAreas()) return [];
      const mine = netmap.coord;
      const far = (p: string) => {
        const at = placeOf(p);
        return at ? estimate(mine, at) : Infinity;
      };
      return [...present].filter((p) => p !== me).sort((a, b) => far(a) - far(b) || (a < b ? -1 : 1)).slice(0, 16);
    },
    connect(peer) {
      if (!byAreas() || peer === me) return;
      asked.add(peer);
      weave.connect(peer);
    },
    release(peer) {
      if (!asked.delete(peer)) return;
      weave.release(peer);
      close([peer]);
    },
    hold(peer) {
      if (peer !== me) weave.hold(peer);
    },
    unhold(peer) {
      weave.unhold(peer);
      if (!asked.has(peer)) close([peer]);
    },
    get nat() {
      return weave.nat;
    },
    get neighbours() {
      return mesh.neighbours;
    },
    placeOf: (peer) => (peer === me ? (netmap.error < 1 ? netmap.coord : undefined) : weave.placeOf(peer)),
    rttOf: (peer) => weave.rttOf(peer),
    sameNetwork: (peer) => weave.pathOf(peer) === 'local' || links.sameNetwork(peer) || (weave.rttOf(peer) ?? Infinity) <= 3,
    onHub: (fn) => {
      hubFns.add(fn);
      if (status) fn(status);
      return () => void hubFns.delete(fn);
    },
    draw: async (thing) => (await hubFor(meshRoom)).drawWitnesses(meshRoom, thing),
    close: () => {
      clearInterval(timer);
      g.removeEventListener?.('pagehide', hide);
      mesh.close();
      offOpen();
      offScene();
      weave.close();
      relay.close();
      signals.close();
      sceneSignals?.stop();
      meshSignals.stop();
    },
  };
};
