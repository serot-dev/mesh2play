// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * How the players of a room reach each other. The default goes player to player (WebRTC), with
 * STUN from the hub; a player without a good direct link is reached through another player linked
 * to both (of the room, or a neighbour on the game's mesh), and through the hub as a last resort.
 * Any other way can be plugged in (`JoinOptions.connect`).
 */
import { DEFAULT_ICE_SERVERS, type HubClient } from '@mesh2play/hub';
import { GameMesh, HubSignaler, Netmap, PeerLinks, SignalerSet, Weave, canCarry, describeConnections, parseCoord, probeNat, type NatInfo } from '@mesh2play/mesh';

export type { NatInfo };

/** How messages reach a player now. */
export type Route = 'connecting' | 'direct' | 'bridge' | 'hub' | 'none';

/** The links of one room: what `joinWorld` needs from any transport. */
export interface RoomLinks {
  send(peer: string, msg: unknown, options?: { reliable?: boolean }): boolean;
  broadcast(msg: unknown, options?: { reliable?: boolean }): number;
  onMessage(fn: (from: string, msg: unknown) => void): () => void;
  /** `open` when a player becomes reachable, `closed` when it no longer is. */
  onStatus(fn: (peer: string, status: 'connecting' | 'open' | 'closed') => void): () => void;
  /** Every other player known in the room, reachable or not. */
  readonly peers: readonly string[];
  route(peer: string): Route;
  /** This player's network, if the transport found it out (`probeNat`). */
  readonly nat?: NatInfo | null;
  /** Its neighbours on the game's mesh, if the transport has one. */
  readonly neighbours?: readonly string[];
  close(): void;
}

export interface ConnectOptions {
  hub: HubClient;
  /** The room's id (its signalling room is `r:<id>`). */
  room: string;
  /** This player's key. */
  me: string;
  /** The game's id: its players, whatever their room, share one mesh (the hub's room `m:<game>`). */
  game?: string;
  /** Carry for other players and keep more neighbours on the game's mesh (default: on computers). */
  bridge?: boolean;
}

/** Opens a room's links. */
export type Connect = (o: ConnectOptions) => Promise<RoomLinks>;

/**
 * The default way: the hub introduces the players (signalling), they link directly over WebRTC
 * with the hub's STUN, and Weave reaches whoever has no good direct link through a player linked
 * to both. Every player of the game also keeps a few neighbours on the game's mesh, the nearest on
 * the Netmap (`GameMesh`): the carriers and detours for any room. Each player tells the hub how it
 * is connected (staff see all of it, the other players its device, network and place), and the
 * room is left at once when the page closes.
 */
export const connectWeb: Connect = async ({ hub, room, me, game, bridge }) => {
  const iceServers = await hub.iceServers().then(
    (r) => r.iceServers,
    () => DEFAULT_ICE_SERVERS.map((s) => ({ urls: [...s.urls] })),
  );
  const rtc = { iceServers };
  const carry = bridge ?? canCarry();
  // Everyone greets in the room (a poll every 2 s while idle): a newcomer's offer is read within
  // seconds. In the game's mesh room, computers greet every 5 s (they get introduced as carriers).
  const roomSignals = new HubSignaler({ hub, room: `r:${room}`, peer: me, fastPoll: 300, greeter: true, greeterPoll: 2000 });
  const meshSignals = game ? new HubSignaler({ hub, room: `m:${game}`.slice(0, 64), peer: me, fastPoll: 300, greeter: carry, greeterPoll: 5000 }) : null;
  const signals = new SignalerSet({ fallback: meshSignals ? 'mesh' : 'room', prefer: 'room' });
  signals.add('room', roomSignals);
  if (meshSignals) signals.add('mesh', meshSignals);
  // The room's players: its presence, and whoever signalled in it since. Only they get the room's messages.
  const inRoom = new Set<string>();
  const offRoom = roomSignals.onMessage((m) => {
    const from = (m as { from?: unknown } | null)?.from;
    if (typeof from === 'string') inRoom.add(from);
  });
  const links = new PeerLinks({ signaler: signals, me, rtc });
  const netmap = new Netmap();
  // What kind of network this is (asked of the STUN servers once): the neighbours choose carriers by it.
  const nat = probeNat({ iceServers }).catch(() => null);
  const placeOf = (peer: string) => {
    const note = roomSignals.notes.get(peer) ?? meshSignals?.notes.get(peer);
    return parseCoord(/(?:^|;)g=([^;]*)/.exec(note ?? '')?.[1]) ?? undefined;
  };
  const weave = new Weave({ links, signaler: signals, me, nat, netmap, placeOf, bridge: carry, computer: carry, member: (p) => inRoom.has(p) });
  const enter = (peers: string[]) => {
    for (const p of peers) inRoom.add(p);
    signals.saw('room', peers);
    weave.connectAll(peers);
  };
  enter(await roomSignals.start());
  // A link that opens with someone not known as a player of the room yet (met on the mesh first, or
  // a newcomer): the room's presence is asked again at once, so its messages are not held back.
  let asking = false;
  const offOpen = links.onStatus((peer, s) => {
    if (s !== 'open' || inRoom.has(peer) || asking) return;
    asking = true;
    setTimeout(() => {
      void roomSignals
        .start()
        .then(enter, () => {})
        .finally(() => (asking = false));
    }, 300);
  });
  const mesh = meshSignals
    ? new GameMesh({ lobby: meshSignals, links, weave, netmap, me, computer: carry, onPresence: (peers) => signals.saw('mesh', peers.filter((p) => !inRoom.has(p))) })
    : null;
  void mesh?.start().catch(() => {}); // the game's mesh room full, or an old hub: the room goes on
  // Every 15 s: how this player is connected (for the staff view and, in part, the others), and
  // links that failed on both sides repaired.
  const timer = setInterval(
    () =>
      void describeConnections({ weave, links, netmap, neighbours: mesh?.neighbours.length ?? 0 })
        .then((info) => {
          roomSignals.setInfo(info);
          meshSignals?.setInfo(info);
        }, () => {})
        .then(() => roomSignals.start())
        .then((peers) => {
          // Who left the room is no longer one of its players (unless still signalling in it).
          for (const p of [...inRoom]) if (!peers.includes(p) && !weave.live.includes(p)) inRoom.delete(p);
          enter(peers);
        }, () => {}),
    15_000,
  );
  const hide = () => {
    roomSignals.stop();
    meshSignals?.stop();
  };
  const g = globalThis as { addEventListener?: (t: string, f: () => void) => void; removeEventListener?: (t: string, f: () => void) => void };
  g.addEventListener?.('pagehide', hide);
  return {
    send: (peer, msg, o) => weave.send(peer, msg, o),
    broadcast: (msg, o) => weave.broadcast(msg, o),
    onMessage: (fn) => weave.onMessage(fn),
    onStatus: (fn) => weave.onStatus(fn),
    get peers() {
      return weave.peers;
    },
    route: (peer) => weave.route(peer),
    get nat() {
      return weave.nat;
    },
    get neighbours() {
      return mesh?.neighbours ?? [];
    },
    close: () => {
      clearInterval(timer);
      g.removeEventListener?.('pagehide', hide);
      mesh?.close();
      offRoom();
      offOpen();
      weave.close();
      signals.close();
      roomSignals.stop();
      meshSignals?.stop();
    },
  };
};
