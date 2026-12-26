// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `mesh2play`: the one entry point. A game declares what each thing is and calls `joinWorld`; the
 * library signs in, links the player with the game's players, puts it in rooms with seats signed by
 * the hub or in the open world with the players near it, and keeps every player in charge of what
 * it controls, so nobody waits for anybody.
 * @packageDocumentation
 */
export { joinWorld, shared, type SharedKind, type JoinOptions, type RoomChoice, type World, type PresenceHandle, type NetReport, type LinkReport, type CrowdView, type WorldTopic, type WorldTopicOptions, type WorldShared, type WorldSharedOptions, type WorldAmbient, type WorldAmbientOptions } from './world';
export { parseRoomRef, type LeaveReason, type Room, type Rooms, type RoomOptions, type Waiting } from './rooms';
export { connectWeb, type Connect, type ConnectOptions, type GameLinks, type NatInfo, type Route, type Scene } from './transport';
export { SeatedLinks, type Seated, type SeatedLinksOptions } from './seats';
export { own, presence, committeeSize } from '@mesh2play/verified';
export type { OwnSpec, OwnKind, PresenceSpec, PresenceKind, Action, AffectContext, StepContext, Importance, Position, ThingId, ThingView, AnyKind, Viewer, SharedContext, Gift, Outcome } from '@mesh2play/verified';
export { Mesh2Play } from '@mesh2play/sdk';
export type { StoreLike } from '@mesh2play/sdk';
