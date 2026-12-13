// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * How the players of a room reach each other. The default goes player to player (WebRTC), with
 * STUN from the hub; a player without a direct link is reached through another player of the room,
 * a bridge elsewhere in the game, or the hub. Any other way can be plugged in (`JoinOptions.connect`).
 */
import { DEFAULT_ICE_SERVERS, type HubClient } from '@mesh2play/hub';
import { HubSignaler, PeerLinks, Weave, WeaveBridge, WeaveNetwork, describeConnections, probeNat, weaveCanBridge, type NatInfo } from '@mesh2play/mesh';

export type { NatInfo };

/** How messages reach a player now. */
export type Route = 'connecting' | 'direct' | 'bridge' | 'network' | 'hub' | 'none';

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
  close(): void;
}

export interface ConnectOptions {
  hub: HubClient;
  /** The room's id (its signalling room is `r:<id>`). */
  room: string;
  /** This player's key. */
  me: string;
  /** Offer this computer as a bridge for other players while in the room (default: on computers). */
  bridge?: boolean;
}

/** Opens a room's links. */
export type Connect = (o: ConnectOptions) => Promise<RoomLinks>;

/**
 * The default way: the hub introduces the players (signalling), they link directly over WebRTC
 * with the hub's STUN, and Weave reaches whoever has no direct link. Each player tells the hub's
 * staff view how it is connected, and the room is left at once when the page closes.
 */
export const connectWeb: Connect = async ({ hub, room, me, bridge }) => {
  const iceServers = await hub.iceServers().then(
    (r) => r.iceServers,
    () => DEFAULT_ICE_SERVERS.map((s) => ({ urls: [...s.urls] })),
  );
  const rtc = { iceServers };
  // Everyone greets (a poll every 2 s while idle): a newcomer's offer is read within seconds.
  const signaler = new HubSignaler({ hub, room: `r:${room}`, peer: me, fastPoll: 300, greeter: true, greeterPoll: 2000 });
  const direct = new PeerLinks({ signaler, me, rtc });
  // What kind of network this is (asked of the STUN servers once): the neighbours choose carriers by it.
  const nat = probeNat({ iceServers }).catch(() => null);
  const weave = new Weave({ links: direct, signaler, me, network: new WeaveNetwork({ hub, me, rtc }), nat });
  weave.connectAll(await signaler.start());
  const helper = (bridge ?? weaveCanBridge()) ? new WeaveBridge({ hub, me, rtc }) : null;
  void helper?.start().catch(() => {}); // a hub with bridges off: the game goes on
  // Every 15 s: how this player is connected (for the staff view), and links that failed on both sides repaired.
  const timer = setInterval(
    () =>
      void describeConnections({ weave, links: direct, bridge: helper })
        .then((info) => signaler.setInfo(info), () => {})
        .then(() => signaler.start())
        .then((peers) => weave.connectAll(peers), () => {}),
    15_000,
  );
  const hide = () => {
    signaler.stop();
    helper?.stop();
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
    close: () => {
      clearInterval(timer);
      g.removeEventListener?.('pagehide', hide);
      weave.close();
      helper?.stop();
      signaler.stop();
    },
  };
};
