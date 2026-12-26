// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `@mesh2play/hub`: what a game uses of the hub, the minimal server of Mesh2Play: its HTTP contract,
 * a typed client, and checks of what it signs. The hub itself is `@mesh2play/hub/server`, so a game
 * never ships it to its players.
 * @packageDocumentation
 */
export * from './types';
export { HubClient, HubError, keyProof, pickEdge, verifySeat, verifyRevocation, verifyBans, verifyPublications, type HubClientOptions, type MatchView, type MailView, type PartyView, type CharacterView } from './client';
export { HubClock, type HubTimeSource } from './clock';
export { ECONOMY_RULES, type EconomyAction, type MarketRule } from './economy';
export { ROOM_RULES } from './rooms';
export { JUSTICE_RULES, banMark, bannedBy } from './justice';
export type { AnchorInfo } from './anchors';
export { WITNESS_RULES, verifyDraw } from './witness';
export { PUBLICATION_RULES, isFor, textIn, type Reader } from './publications';
export { Published, type PublishedOptions, type Shown } from './published';
export { DEFAULT_ICE_SERVERS, type IceServer } from './ice';
