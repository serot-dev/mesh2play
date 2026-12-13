// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Design contract for 0.5: `@mesh2play/weave`, the mesh. Direct links to a few neighbours
 * chosen by latency and interest, a broadcast tree that repairs itself, and relaying through a
 * neighbour for players with no direct link. No TURN needed; a configured TURN goes last.
 */
import type { Hlc } from '@mesh2play/core';

/** A player: the fingerprint of its public key. */
export type PlayerId = string;

/** How a link is made. `turn` only when the game configured a TURN server. */
export type LinkRoute = 'local' | 'internet' | 'neighbour' | 'hub' | 'turn';

/** One link, as the `?net` readout and the staff panel show it. */
export interface LinkReport {
  readonly peer: PlayerId;
  readonly route: LinkRoute;
  /** The neighbour that relays, for `neighbour`. */
  readonly via?: PlayerId;
  /** Round trip in ms. */
  readonly rtt?: number;
  /** Through TURN: how this player reaches it (`tcp` and `tls` are choppy). */
  readonly relay?: 'udp' | 'tcp' | 'tls';
}

/** The network a player is on, from two STUN answers (`probeNat`). */
export interface NatInfo {
  /** `easy`: one public port for every destination; `hard`: a port per destination (symmetric NAT). */
  readonly mapping: 'easy' | 'hard' | 'unknown';
  /** UDP reaches the internet. False: only the hub, or TURN over TCP or TLS. */
  readonly udp: boolean;
  readonly ipv6: boolean;
}

/** What a device can carry. It is never given more. */
export interface Budget {
  readonly device: 'pc' | 'tablet' | 'phone';
  /** Measured upload, kbit/s. */
  readonly upKbps: number;
  readonly onBattery: boolean;
  /** The tab or app is in front. */
  readonly visible: boolean;
  /** Share of the budget in use, 0 to 1. */
  readonly load: number;
}

/** A Netmap coordinate (Vivaldi with height): distance between two predicts their round trip. */
export interface Coordinate {
  readonly x: number;
  readonly y: number;
  readonly height: number;
  /** How sure the estimate is, 0 (sure) to 1. */
  readonly error: number;
}

/** The latency map: estimates the round trip to anyone without measuring it. */
export interface Netmap {
  readonly me: Coordinate;
  /** Estimated round trip in ms, or undefined before any measurement. */
  estimate(peer: PlayerId): number | undefined;
}

/** The whole mesh as this player sees it. */
export interface NetReport {
  readonly links: readonly LinkReport[];
  /** Active neighbours and the reserve that replaces them at once. */
  readonly active: number;
  readonly passive: number;
  readonly budget: Budget;
  /** This player's network, once known. */
  readonly nat: NatInfo | null;
  /** It links without TURN to a player on a hard network: a proven carrier. */
  readonly reachesHard: boolean;
}

/** How players first meet: the hub, or an invite link without a hub (as today). */
export interface Signaler {
  start(): Promise<readonly PlayerId[]>;
  send(to: PlayerId, data: unknown): Promise<void>;
  onSignal(fn: (from: PlayerId, data: unknown) => void): () => void;
  stop(): void;
}

export interface WeaveOptions {
  me: PlayerId;
  signaler: Signaler;
  /** STUN from the hub; a TURN server only if the game configured one. */
  iceServers?: RTCIceServer[];
  /** Active neighbours (default 5) and reserve (default 30). */
  active?: number;
  passive?: number;
  /** Overrides of the measured budget. */
  budget?: Partial<Budget>;
  /**
   * `last` (default): while a computer carries a pair without TURN and not much slower (40 ms), it
   * does, and the TURN link waits as a standby. `direct`: a direct link always wins, TURN or not.
   */
  turn?: 'last' | 'direct';
}

export interface SendOptions {
  /** Delivered and in order (default), or fast and maybe lost. */
  reliable?: boolean;
  /** Only to players subscribed to this topic (a room, an area, a document). */
  topic?: string;
}

/** The mesh of one player. */
export declare class Weave {
  constructor(options: WeaveOptions);
  readonly me: PlayerId;
  readonly netmap: Netmap;
  /** To every player of the topic, through the broadcast tree. */
  broadcast(msg: unknown, options?: SendOptions): void;
  /** To one player, directly or through a neighbour, sealed end to end. */
  send(to: PlayerId, msg: unknown, options?: SendOptions): void;
  subscribe(topic: string): () => void;
  onMessage(fn: (from: PlayerId, msg: unknown, at: Hlc) => void): () => void;
  /** Players to hear often (the library computes the interest set; a game may add to it). */
  focus(players: readonly PlayerId[]): void;
  report(): NetReport;
  close(): void;
}
