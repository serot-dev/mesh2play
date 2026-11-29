// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `@mesh2play/net`: swappable transports (WebSocket, WebTransport/HTTP3, WebRTC,
 * memory) with reliable and unreliable lanes, codecs, validated routing,
 * rate limits and connection tickets.
 * @packageDocumentation
 */
export { jsonCodec, msgpackCodec, encodeBytes, type Codec } from './codec';
export {
  BaseConnection, Listeners,
  type Connection, type ServerTransport, type ClientChannel, type ClientStatus, type SendOptions, type TransportKind,
} from './transport';
export { frame, FrameReader, DEFAULT_MAX_FRAME } from './framing';
export { MemoryTransport, type MemoryTransportOptions } from './memory';
export { TokenBucket } from './ratelimit';
export { MessageRouter, type RouterOptions, type RejectReason } from './router';
export { TicketIssuer } from './tickets';
export { WsServerTransport, type WsTransportOptions, type WsSocketLike, type WsServerLike, type UpgradeRequest } from './ws-server';
export { WebSocketClient, type WebSocketClientOptions } from './ws-client';
export {
  WebTransportServerTransport, WebTransportClient, DEFAULT_MAX_DATAGRAM,
  type WebTransportServerOptions, type WebTransportClientOptions, type WtSessionLike, type WtStreamPair, type WebTransportCtor,
} from './webtransport';
export { RtcPeer, Negotiator, SignalingRelay, ManualSignaler, type RtcPeerOptions, type RtcSignal, type Signaler, type RtcPeerConnectionCtor } from './webrtc';
export { FloodWatch, type FloodWatchOptions } from './floodwatch';
export { VoiceChat, proximityVolume, type VoiceChatOptions } from './voice';
export { connectBest, type ConnectBestOptions } from './connect';
