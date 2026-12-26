// Mesh2Play — developed by Serot.Dev — MIT License
/** One STUN or TURN server, as `RTCPeerConnection` takes it. */
export interface IceServer {
  urls: string[];
  username?: string;
  credential?: string;
}

/**
 * Free public STUN servers, the default `iceServers` of both hubs: enough for most players to connect
 * to each other over the internet. Replace them with your own whenever you like.
 */
export const DEFAULT_ICE_SERVERS: readonly { urls: string[] }[] = [
  { urls: ['stun:stun.cloudflare.com:3478'] },
  { urls: ['stun:stun.l.google.com:19302'] },
];
