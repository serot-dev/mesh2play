// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `@mesh2play/sync`: latency hiding and bandwidth saving — predict/rollback
 * sessions, an input relay, client reconciliation and delta replication.
 * @packageDocumentation
 */
export { RollbackSession, type RollbackSim, type RollbackOptions, type RollbackStats, type PlayerId } from './rollback';
export { InputRelay, type ConfirmedFrame, type InputRelayOptions } from './relay';
export { Reconciler } from './reconcile';
export { Replicator, ReplicaStore, quantize, type EntityState, type DeltaPacket, type ReplicatorOptions } from './replicator';
export { DeltaCodec, type DeltaSchema, type FieldCodec } from './delta-codec';
export { History, type HistoryOptions } from './history';
