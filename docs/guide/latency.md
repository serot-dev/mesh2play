# Hiding latency

Light needs time to travel; servers and players are far apart. Mesh2Play gives you three complementary techniques in `@mesh2play/sync`. Pick per game, or combine.

| Technique | Model | Best for | Feel |
|---|---|---|---|
| **Predict / rollback** | everyone simulates from inputs | duels, arenas, small fast matches, co-op dungeons | your actions are instant; remote mistakes are fixed silently |
| **Reconciliation** | server sends state; client predicts itself | MMOs, large worlds | your own character is instant; others are interpolated |
| **Delta replication** | server sends only changes, by priority | any server-authoritative game | saves bandwidth; combine with interpolation |

## Predict / rollback (GGPO / Photon Quantum style)

```ts
const session = new RollbackSession(sim, { players: ['a', 'b'], local: 'a', emptyInput: 0 });

// each tick
const sent = session.addLocalInput(readButtons());   // applied NOW on your screen
net.send({ t: 'input', ...sent }, { reliable: false });
session.advance();

// when the authority confirms a tick
session.addConfirmedFrame(frame.tick, frame.inputs);  // rolls back + re-simulates if a guess was wrong
```

How it works:

1. Your input is applied immediately (no input lag).
2. Remote inputs are **predicted** (by default: "they keep doing what they did").
3. When the real input arrives and differs, the session restores the last correct snapshot and re-simulates up to now — in one frame, invisible to the player.
4. If the prediction runs too far ahead (`maxPrediction`), the session briefly stalls instead of diverging.

The simulation must be [deterministic](/guide/determinism) and implement `snapshot()`, `restore()` and `step(inputs)` — an `@mesh2play/ecs` `World` does all three.

### The relay

`InputRelay` is the tiny server piece: it confirms one tick at a fixed pace and replaces a missing input with a fallback, so **a player with a bad connection cannot freeze the others**. It never runs game logic, so it costs almost nothing.

Try it: the [playable rollback duel](/examples/duel) lets you switch between rollback and classic delay-based netcode at the same latency.

## Reconciliation (server-authoritative MMOs)

```ts
const me = new Reconciler(initialState, (s, dir) => moveOneTile(s, dir)); // same rule as the server
const seq = me.predict(dir);                 // move instantly
net.send({ t: 'move', seq, dir });
// server answers with its state and the last input it processed:
me.reconcile(msg.state, msg.ackSeq);         // reset + replay unacknowledged inputs
```

## Delta replication

```ts
const rep = new Replicator({ maxUpdates: 64 });                       // per-packet budget
const packet = rep.build(clientId, tick, visible /* [id, state, distance] */);
if (packet) conn.send({ t: 'delta', ...packet });
```

- New entities are sent in full, known ones only with **changed fields**, vanished ones as ids.
- With a budget, close entities and those waiting longest go first; the rest catch up next tick.
- On the client, `ReplicaStore` rebuilds the state; `InterpolationBuffer` smooths movement.

## Lag compensation (shooters)

A player aims at what is on their screen: the world a little in the past. In a host-authoritative shooter the host keeps the last snapshots and checks each shot against the world the shooter saw, so a hit on screen is a hit. `maxRewind` caps how far back a shot may reach, so a cheater cannot claim an old tick to hit someone who already took cover.

```ts
import { History } from '@mesh2play/sync';

const history = new History<Map<string, { x: number; y: number }>>({ keep: 30, maxRewind: 15 }); // 500 ms at 30 Hz
// every host tick, after simulating:
history.record(tick, new Map(players.map((p) => [p.id, { x: p.x, y: p.y }])));
// a shot { seenTick, target } arrives:
const seen = history.at(tick, shot.seenTick);
const hit = seen?.get(shot.target);
```

The client sends `seenTick` = the tick it was drawing (its interpolation buffer knows it). With rollback (`Netplay`, up to ~8 players) you do not need this: every peer already simulates the shot at the right tick.

## Other levers

- **Region-local hosting**: virtual servers per region, and in Mesh mode `latencyWeight()` favours nodes near the players.
- **UDP lanes**: positions over WebTransport datagrams or WebRTC's fast channel ([Networking](/guide/networking)).
- **Prediction culling**: only predict what is near the local player; let the rest arrive confirmed.
