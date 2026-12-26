// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `@mesh2play/hub`: the minimal, optional server of Mesh2Play — HTTP contract,
 * typed client, reference implementation and conformance suite.
 * @packageDocumentation
 */
export * from './types';
export { HubClient, HubError, keyProof, pickEdge, verifySeat, verifyRevocation, verifyBans, type HubClientOptions, type MatchView, type MailView, type PartyView, type CharacterView } from './client';
export { createHub, toNodeHandler, withClientIp, type HubOptions, type ExtraRoute, type NodeRequestLike, type NodeResponseLike } from './server';
export { HubClock, type HubTimeSource } from './clock';
export { runConformance, type ConformanceResult, type ConformanceOptions } from './conformance';
export { ECONOMY_RULES, type EconomyAction, type MarketRule } from './economy';
export { ROOM_RULES, DEFAULT_ROOM_TYPES } from './rooms';
export { JUSTICE_RULES, banMark, bannedBy } from './justice';
export { WITNESS_RULES, verifyDraw } from './witness';
export { DEFAULT_ICE_SERVERS, DEFAULT_STAFF_ROLES, type HubStatus } from './server';
export { cloudflareTurn, turnOnly, type CloudflareTurnOptions, type IceServer, type TurnProvider } from './turn';
export { verifyStripeSignature, hmacHex, type StoreOptions, type StripeOptions } from './payments';
export type { IapOptions, AppleIapOptions, GoogleIapOptions, VerifiedPurchase } from './iap';
