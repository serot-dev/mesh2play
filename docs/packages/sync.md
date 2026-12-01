# @mesh2play/sync

Latency hiding and bandwidth saving. Read [Hiding latency](/guide/latency) for when to use each piece.

```bash
npm i @mesh2play/sync
```

## RollbackSession

Predict/rollback for deterministic simulations.

```ts
import { RollbackSession, type RollbackSim } from '@mesh2play/sync';

class MySim implements RollbackSim<State, Input> {
  snapshot() { ... } restore(s) { ... } step(inputs) { ... }   // or wrap an @mesh2play/ecs World
}

const session = new RollbackSession(new MySim(), {
  players: ['a', 'b'], local: 'a', emptyInput: 0,
  inputDelay: 0,          // 0 = instant; 1–2 ticks reduce rollbacks
  maxPrediction: 12,      // stall instead of drifting too far
  predict: (player, last) => last,
});

const sent = session.addLocalInput(input);            // send it to the relay/peers
session.addRemoteInput('b', tick, input);             // P2P without relay; false if ignored (unknown player, duplicate, tick outside the window a real peer can be in)
session.addConfirmedFrame(tick, inputsOfAllPlayers);  // authoritative frames (relay)
session.advance();                                    // rollback if needed + simulate a tick
session.confirmedTick; session.stats;                 // { rollbacks, resimulatedTicks, stalls }
```

## InputRelay

Server piece for rollback/lockstep games. Confirms ticks at a fixed pace; a late player gets a fallback input instead of freezing everyone; first input wins (history cannot be rewritten).

```ts
const relay = new InputRelay({ emptyInput: 0, lateTicks: 2, maxAheadTicks: 30 });
relay.join('a'); relay.join('b');
relay.submit('a', tick, input);                 // from the network
for (const frame of relay.confirmDue()) broadcast(frame); // each server tick: every tick now ready
```

## Reconciler

Client prediction for server-authoritative state.

```ts
const me = new Reconciler(initial, (state, input) => nextState);
const seq = me.predict(input);
me.reconcile(serverState, ackSeq);
me.state; me.corrections; me.unacknowledged;
```

## Replicator and ReplicaStore

Per-client delta replication with an optional bandwidth budget.

On an **unreliable** channel (the usual for game state), use `acks: true`. Clients send back `mirror.tick`, usually inside their input messages, and the host calls `rep.ack()`. Each packet carries every change the client has not confirmed, so lost, duplicated or reordered packets never lose state. This is tested with 40% loss, duplicates, reordering and lost acks. Without `acks`, send packets on a reliable, ordered channel.

**Reconnects and host changes.** Start a new session so the client never keeps entities that vanished meanwhile: the host calls `rep.welcome(client, tick + 1)` and sends that `fromTick` reliably; the client calls `mirror.reset(fromTick)` and answers `ready` with it; the host calls `rep.ready(client, fromTick)`. Nothing is sent to the client in between, so no new state can land before its reset (tested in `examples/raid` with a host crash and a 4.5 s outage).

```ts
const rep = new Replicator({ maxUpdates: 64, acks: true });
const packet = rep.build(clientId, tick, [[id, { x, y, hp }, distance], ...]);
// { tick, spawn?: [id, full][], update?: [id, changedFields][], despawn?: id[] }
rep.ack(clientId, ackTick);                    // the client confirmed the packet of that tick
rep.build(clientId, tick, visible, 16);        // a budget for this client only (it listens to several hosts)
rep.drop(clientId); rep.reset(clientId); rep.forget(entityId);

const mirror = new ReplicaStore();             // client
mirror.apply(packet);                          // → { spawned, updated, despawned }; older or repeated packets are skipped
mirror.entities;                               // Map<id, state>
mirror.tick;                                   // send it back: it is the ack
quantize(12.3456, 0.01);                       // 12.35: avoid resending tiny changes
```

[Full API →](/api/)

## DeltaCodec: packets in binary

Stateless binary form of a `DeltaPacket`, safe on unreliable channels. Give the fields you send often a type, and they travel without names or tags. In the siege benchmark it is ~3.5× smaller than JSON and ~2.7× smaller than MessagePack.

```ts
import { DeltaCodec } from '@mesh2play/sync';

const codec = new DeltaCodec({ x: { step: 0.25 }, y: { step: 0.25 }, hp: 'int', alive: 'bool', name: 'str' });
conn.send(codec.encode(packet), { reliable: false });   // host
mirror.apply(codec.decode(bytes));                       // client: throws RangeError on malformed input
```

Field types: `'int'` (varint), `{ step }` (quantized number), `'f32'`, `'f64'`, `'bool'`, `'str'`. Fields outside the schema still work; they carry their name. Both sides must use the same schema, so version it with your game.

What a hostile peer cannot send: NaN or ±Infinity, a field called `__proto__`, entity ids or ticks beyond 2^53, invalid UTF-8, or more than `maxEntities` / `maxFields` (4096 / 64). The decoder refuses them, and the Rust core refuses exactly the same packets (differential fuzzing in `native/test.sh`). `ReplicaStore.apply` also checks JSON packets and throws a `TypeError` without changing anything.

`RollbackSession` also takes a player out from a tick on (`retire`), tells how far each player's inputs are known (`knownUntil`), gives the settled state for desync checks (`settledState`) and rolls forward from another screen's state (`resync`, with `history` ticks of inputs kept). `Netplay` uses them; see [Online as easy as local](/recipes/netplay).
