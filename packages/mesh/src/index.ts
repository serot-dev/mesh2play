// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `@mesh2play/mesh`: the player mesh — overlay with gossip, relays and RTT,
 * hub signalling over plain HTTP, the mode ladder, tribunal failover,
 * elastic sectors, time dilation and a simulated network for large-scale tests.
 * @packageDocumentation
 */
export { MeshNode, type MeshNodeOptions, type MeshTransport, type MeshWire, type MeshStats, isMeshWire } from './overlay';
export { SimNetwork, type SimNetworkOptions } from './simnet';
export { HubSignaler, type HubSignalerOptions } from './hub-signaler';
export { chooseMode, ModeController, type MeshMode, type ModeInput, type ModePolicy } from './modes';
export { TribunalSession, type TribunalSessionOptions, type FailoverEvent } from './failover';
export { ElasticSectors, type ElasticSectorsOptions, type ElasticSector, type ElasticLayout, type Area } from './elastic';
export { CrowdShards, type CrowdShardsOptions, type CrowdLayout } from './crowd';
export { TimeDilation, type TimeDilationOptions } from './dilation';
export { buildSimMesh, type SimMesh, type SimMeshOptions } from './bootstrap';
export { ReceiptBatcher, type ReceiptBatcherOptions, type PendingBatch } from './batcher';
export { PeerLinks, type PeerLinksOptions, type LinkPath, type LinkStats } from './links';
export { describeConnections, deviceKind, canCarry, publicNote, PUBLIC_NOTE_KEYS, type DescribeConnectionsOptions } from './connection-info';
export { Netmap, estimate, coordText, parseCoord, validCoord, type Coord, type NetmapOptions } from './netmap';
export { SignalerSet } from './signaler-set';
export { Areas, AREA_TAG, type AreaLinks, type AreasOptions, type Place, type Watcher } from './areas';
export { delaunayNeighbours, type Point } from './delaunay';
export { probeNat, classifyNat, type NatInfo, type ProbeNatOptions } from './nat';
export { WorldLinks, type WorldLinksOptions, type WorldRoom, type WorldHub, type WorldRtc } from './world-links';
export { Weave, GameMesh, SealKeys, SignalRelay, type WeaveOptions, type WeaveRoute, type WeaveEnvelope, type GameMeshOptions, type MeshLobby, type Sealed } from './weave';
export { Netplay, type NetplayOptions, type NetplayLinks } from './netplay';
export { Chat, type ChatOptions, type ChatLinks, type ChatLine } from './chat';
export { ChatInbox, type ChatInboxOptions } from './chat-inbox';
export { Topic, TOPIC_TAG, reduceValues, type TopicOptions, type TopicLinks, type TopicCensus, type TopicValue, type TopicRoots } from './topic';
export { DualTopic } from './dual-topic';
export { SimNet, type SimOptions, type SimLinks } from './sim';
export { Probe, PROBE_TAG, type ProbeOptions, type ProbeLinks } from './probe';
