// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `@mesh2play/verified`: Verified P2P. Every player is in charge of what it controls and sees it
 * at once; nobody waits for anybody. The developer says what each thing is; the library chooses
 * how it is synchronised. Also rollback for one-on-one games (`RollbackSession`, `Netplay`), and
 * replication by changes for games with a server of their own (`Replicator`).
 * @packageDocumentation
 */
export {
  own,
  presence,
  committeeSize,
  type OwnSpec,
  type OwnKind,
  type PresenceSpec,
  type PresenceKind,
  type AnyKind,
  type Action,
  type AffectContext,
  type Viewer,
  type StepContext,
  type Position,
  type ThingId,
  type TickConfig,
  type Importance,
} from './kinds';
export { VerifiedWorld, type VerifiedWorldOptions, type ThingView, type WorldStats, type Links } from './world';
export { Committee, COMMITTEE_TAG, checkMandate, handedOver, joinHandovers, treeRoots, type Handover, type CommitteeOptions, type CommitteeSpec, type CommitteeLinks, type Mandate, type Roster, type SharedContext, type Gift, type Outcome, type Fault } from './committee';
export { RollbackSession, type RollbackSim, type RollbackOptions, type RollbackStats, type PlayerId } from './rollback/rollback';
export { InputRelay, type ConfirmedFrame, type InputRelayOptions } from './rollback/relay';
export { Reconciler } from './rollback/reconcile';
export { Replicator, ReplicaStore, quantize, type EntityState, type DeltaPacket, type ReplicatorOptions } from './rollback/replicator';
export { DeltaCodec, type DeltaSchema, type FieldCodec } from './rollback/delta-codec';
export { History, type HistoryOptions } from './rollback/history';
export { Netplay, type NetplayOptions, type NetplayLinks } from './rollback/netplay';
