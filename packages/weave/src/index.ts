// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `@mesh2play/weave`: the network of the players — direct links and ways through others (`Weave`),
 * who is near in an open world (`Areas`), trees many follow (`Topic`, `DualTopic`), signalling,
 * chat, voice and a simulated network for tests (`SimNet`), over transports with reliable and
 * unreliable lanes (WebRTC, WebSocket, WebTransport, memory).
 * @packageDocumentation
 */

export { jsonCodec, encodeBytes, type Codec } from './transport/codec';
export {
  BaseConnection, Listeners,
  type Connection, type ServerTransport, type ClientChannel, type ClientStatus, type SendOptions, type TransportKind,
} from './transport/transport';
export { frame, FrameReader, DEFAULT_MAX_FRAME } from './transport/framing';
export { MemoryTransport, type MemoryTransportOptions } from './transport/memory';
export { TokenBucket } from './transport/ratelimit';
export { MessageRouter, type RouterOptions, type RejectReason, type MessageSchema } from './transport/router';
export { TicketIssuer } from './transport/tickets';
export { AnchorDoor, AnchorLink, type AnchorDoorOptions, type AnchorLinkOptions } from './transport/anchor-link';
export { WsServerTransport, type WsTransportOptions, type WsSocketLike, type WsServerLike, type UpgradeRequest } from './transport/ws-server';
export { WebSocketClient, type WebSocketClientOptions } from './transport/ws-client';
export {
  WebTransportServerTransport, WebTransportClient, DEFAULT_MAX_DATAGRAM,
  type WebTransportServerOptions, type WebTransportClientOptions, type WtSessionLike, type WtStreamPair, type WebTransportCtor,
} from './transport/webtransport';
export { RtcPeer, Negotiator, SignalingRelay, ManualSignaler, type RtcPeerOptions, type RtcSignal, type Signaler, type RtcPeerConnectionCtor } from './transport/webrtc';
export { FloodWatch, type FloodWatchOptions } from './transport/floodwatch';
export { VoiceChat, proximityVolume, type VoiceChatOptions } from './transport/voice';
export { connectBest, type ConnectBestOptions } from './transport/connect';
export { HubSignaler, greets, type HubSignalerOptions } from './mesh/hub-signaler';
export { PeerLinks, type PeerLinksOptions, type LinkPath, type LinkStats } from './mesh/links';
export { describeConnections, deviceKind, canCarry, publicNote, PUBLIC_NOTE_KEYS, type DescribeConnectionsOptions } from './mesh/connection-info';
export { Netmap, estimate, coordText, parseCoord, validCoord, type Coord, type NetmapOptions } from './mesh/netmap';
export { SignalerSet } from './mesh/signaler-set';
export { Areas, AREA_TAG, type AreaLinks, type AreasOptions, type Place, type Watcher } from './mesh/areas';
export { delaunayNeighbours, type Point } from './mesh/delaunay';
export { probeNat, classifyNat, type NatInfo, type ProbeNatOptions } from './mesh/nat';
export { Weave, type WeaveOptions, type WeaveRoute, type WeaveEnvelope } from './mesh/weave';
export { GameMesh, type GameMeshOptions, type MeshLobby } from './mesh/game-mesh';
export { SealKeys, type Sealed } from './mesh/seal';
export { SignalRelay } from './mesh/relay';
export { Chat, type ChatOptions, type ChatLinks, type ChatLine } from './mesh/chat';
export { ChatInbox, type ChatInboxOptions } from './mesh/chat-inbox';
export { Topic, TOPIC_TAG, reduceValues, type TopicOptions, type TopicLinks, type TopicCensus, type TopicValue, type TopicRoots } from './mesh/topic';
export { DualTopic, type DualTopicOptions } from './mesh/dual-topic';
export { SimNet, type SimOptions, type SimLinks } from './mesh/sim';
export { Probe, PROBE_TAG, type ProbeOptions, type ProbeLinks } from './mesh/probe';
