// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `@mesh2play/mesh`: the player mesh — direct links with relays (`Weave`), hub
 * signalling over plain HTTP, areas of interest (`Areas`), trees many follow
 * (`Topic`, `DualTopic`), netplay, chat, and a simulated network for tests (`SimNet`).
 * @packageDocumentation
 */
export { HubSignaler, greets, type HubSignalerOptions } from './hub-signaler';
export { ReceiptBatcher, type ReceiptBatcherOptions, type PendingBatch } from './batcher';
export { PeerLinks, type PeerLinksOptions, type LinkPath, type LinkStats } from './links';
export { describeConnections, deviceKind, canCarry, publicNote, PUBLIC_NOTE_KEYS, type DescribeConnectionsOptions } from './connection-info';
export { Netmap, estimate, coordText, parseCoord, validCoord, type Coord, type NetmapOptions } from './netmap';
export { SignalerSet } from './signaler-set';
export { Areas, AREA_TAG, type AreaLinks, type AreasOptions, type Place, type Watcher } from './areas';
export { delaunayNeighbours, type Point } from './delaunay';
export { probeNat, classifyNat, type NatInfo, type ProbeNatOptions } from './nat';
export { Weave, GameMesh, SealKeys, SignalRelay, type WeaveOptions, type WeaveRoute, type WeaveEnvelope, type GameMeshOptions, type MeshLobby, type Sealed } from './weave';
export { Netplay, type NetplayOptions, type NetplayLinks } from './netplay';
export { Chat, type ChatOptions, type ChatLinks, type ChatLine } from './chat';
export { ChatInbox, type ChatInboxOptions } from './chat-inbox';
export { Topic, TOPIC_TAG, reduceValues, type TopicOptions, type TopicLinks, type TopicCensus, type TopicValue, type TopicRoots } from './topic';
export { DualTopic, type DualTopicOptions } from './dual-topic';
export { SimNet, type SimOptions, type SimLinks } from './sim';
export { Probe, PROBE_TAG, type ProbeOptions, type ProbeLinks } from './probe';
