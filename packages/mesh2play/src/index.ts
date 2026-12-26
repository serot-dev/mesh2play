// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `mesh2play`: the one entry point. A game declares what each thing is and calls `joinWorld`; the
 * library signs in, links the player with the game's players, puts it in rooms with seats signed by
 * the hub or in the open world with the players near it, and keeps every player in charge of what
 * it controls, so nobody waits for anybody.
 * @packageDocumentation
 */
export { joinWorld, shared, type SharedKind, type JoinOptions, type RoomChoice, type World, type PresenceHandle, type NetReport, type LinkReport, type CrowdView, type WorldTopic, type WorldTopicOptions, type WorldShared, type WorldSharedOptions, type WorldAmbient, type WorldAmbientOptions, type RoomChannel } from './world';
export { lockstep, type Lockstep, type LockstepOptions } from './lockstep';
export { turns, type Move, type Turn, type TurnContext, type TurnsKind, type TurnsOptions, type WorldTurns } from './turns';
export { parseRoomRef, type LeaveReason, type Room, type MatchOptions, type Matching, type Rooms, type RoomOptions, type Waiting } from './rooms';
export { connectWeb, type Connect, type ConnectOptions, type GameLinks, type NatInfo, type Route, type Scene } from './transport';
export { SeatedLinks, type Seated, type SeatedLinksOptions } from './seats';
export { own, presence, committeeSize } from '@mesh2play/verified';
export type { OwnSpec, OwnKind, PresenceSpec, PresenceKind, Action, AffectContext, StepContext, Importance, Position, ThingId, ThingView, AnyKind, Viewer, SharedContext, Gift, Outcome } from '@mesh2play/verified';
export { Mesh2Play, MemoryStore, type GameOptions, type KeyValueStore, type LastRoom, type StoreLike, type WebStorageLike } from './session/game';
export { buildManifest, verifyAsset, AssetLoader, type AssetEntry, type AssetManifest, type AssetLoaderOptions } from './session/assets';
export { needsUpdate } from './session/version';
export { IsoProjection } from './screen/iso';
export { vectorToDir, screenDirToIsoDir, keysToDir } from './screen/directions';
export { InterpolationBuffer, lerpAngle, type InterpolationOptions } from './screen/interpolation';
export { VirtualJoystick, KeyboardDirection, type DirectionState, type JoystickOptions } from './screen/input';
export { ActionInput, type ActionBindings, type ActionInputOptions, type BindingStore, type GamepadLike } from './screen/actions';
export { VERSION } from '@mesh2play/core';
