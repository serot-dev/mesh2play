// Mesh2Play — developed by Serot.Dev — MIT License
import { Mesh2Play } from '@mesh2play/sdk';
import { HubClient, pickEdge } from '@mesh2play/hub';
import { HubSignaler, PeerLinks, MeshNode, ElasticSectors } from '@mesh2play/mesh';
import { RtcPeer, msgpackCodec, connectBest } from '@mesh2play/net';
import { DeltaCodec, RollbackSession } from '@mesh2play/sync';
import { SectorGrid, SectorHandoff } from '@mesh2play/world';
import { generateKeyPair, verifyValue } from '@mesh2play/trust';
import { Rng } from '@mesh2play/core';
import { World } from '@mesh2play/ecs';
import { attack } from '@mesh2play/rules';
import { KeyboardDirection } from '@mesh2play/client';
import { VerifiedWorld, committeeSize } from '@mesh2play/verified';
import { joinWorld, own, presence } from 'mesh2play';
(globalThis as Record<string, unknown>).m2p = { Mesh2Play, HubClient, pickEdge, HubSignaler, PeerLinks, MeshNode, ElasticSectors, RtcPeer, msgpackCodec, connectBest, DeltaCodec, RollbackSession, SectorGrid, SectorHandoff, generateKeyPair, verifyValue, Rng, World, attack, KeyboardDirection, VerifiedWorld, committeeSize, joinWorld, own, presence };
