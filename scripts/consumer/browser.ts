// Mesh2Play — developed by Serot.Dev — MIT License
import { Mesh2Play, KeyboardDirection, joinWorld, own, presence } from 'mesh2play';
import { createI18n } from 'mesh2play/i18n';
import { HubClient, pickEdge } from '@mesh2play/hub';
import { HubSignaler, PeerLinks, Weave, DualTopic, RtcPeer, connectBest } from '@mesh2play/weave';
import { msgpackCodec } from '@mesh2play/weave/msgpack';
import { DeltaCodec, RollbackSession, VerifiedWorld, Committee, committeeSize } from '@mesh2play/verified';
import { AOIGrid, World, attack } from '@mesh2play/game';
import { generateKeyPair, verifyValue } from '@mesh2play/proof';
import { Rng } from '@mesh2play/core';
(globalThis as Record<string, unknown>).m2p = { Mesh2Play, HubClient, pickEdge, HubSignaler, PeerLinks, Weave, DualTopic, RtcPeer, msgpackCodec, connectBest, DeltaCodec, RollbackSession, AOIGrid, generateKeyPair, verifyValue, Rng, World, attack, KeyboardDirection, VerifiedWorld, Committee, committeeSize, joinWorld, own, presence, createI18n };
