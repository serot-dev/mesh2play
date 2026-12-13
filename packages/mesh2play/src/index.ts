// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `mesh2play`: the one entry point. A game declares what each thing is and calls `joinWorld`; the
 * library signs in, puts the player in rooms with seats signed by the hub, and keeps every player in
 * charge of what it controls, so nobody waits for anybody.
 * @packageDocumentation
 */
export { joinWorld, type JoinOptions, type RoomChoice, type World, type PresenceHandle, type NetReport, type LinkReport } from './world';
export { parseRoomRef, type LeaveReason, type Room, type Rooms, type RoomOptions, type Waiting } from './rooms';
export { connectWeb, type Connect, type ConnectOptions, type NatInfo, type RoomLinks, type Route } from './transport';
export { SeatedLinks, type Seated, type SeatedLinksOptions } from './seats';
export { own, presence, committeeSize } from '@mesh2play/verified';
export type { OwnSpec, OwnKind, PresenceSpec, PresenceKind, Action, StepContext, Importance, Position, ThingId, ThingView, AnyKind } from '@mesh2play/verified';
export { Mesh2Play } from '@mesh2play/sdk';
export type { StoreLike } from '@mesh2play/sdk';
