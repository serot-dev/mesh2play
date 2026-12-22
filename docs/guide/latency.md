# Hiding latency

Light needs time to travel; servers and players are far apart. Mesh2Play gives you five complementary techniques (in `@mesh2play/sync` and `@mesh2play/client`). Pick per game, or combine.

| Technique | Model | Best for | Feel |
|---|---|---|---|
| **Predict / rollback** | everyone simulates from inputs | duels, arenas, small fast matches, co-op dungeons | your actions are instant; remote mistakes are fixed silently |
| **Reconciliation** | server sends state; client predicts itself | MMOs, large worlds | your own character is instant; others are interpolated |
| **Delta replication** | server sends only changes, by priority | any server-authoritative game | saves bandwidth; combine with interpolation |
| **Entity interpolation** | others drawn a little in the past, between two real positions | showing every other player, in any model | smooth, never wrong; others are ~100 ms behind |
| **Lag compensation** | the host checks a shot against the world the shooter saw | shooters with a host | a hit on screen is a hit |

### What the best games do, and the piece for each

| Kind of game | Your own character | The other players | Pieces |
|---|---|---|---|
| Fighting, platformer, small arena (up to ~8) | instant (prediction) | predicted, corrected by rollback; guess a little then assume a stop | `Netplay` with `predict` (`ahead`) |
| Shooter with a host | instant (prediction), corrected by the host | interpolated ~100 ms behind, short extrapolation on a lost packet | `Reconciler`, `InterpolationBuffer` with `extrapolateMs`, `History` |
| MMO / big world | instant: each player runs its own things | interpolated, only those in your area of interest | `Reconciler`, `Replicator`, `InterpolationBuffer` |
| Racing | instant | predicted (keep doing the same: nobody brakes at once) | `Netplay` with the default `predict` |

The rule behind all of them: **your own input never waits** (you see it at once and the authority corrects it if needed), and **the others are shown from real data**: interpolated between positions that really happened, or predicted only for as long as a guess is likely to be right.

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

`InputRelay` is the tiny server piece: it confirms one tick at a fixed pace and replaces a missing input with a fallback, so **a player with a bad connection cannot freeze the others**. It never runs game logic, so it costs almost nothing. Call `confirmDue()` once per server tick: after waiting for a late tick it confirms the backlog at once, so the relay never stays behind.

Try it: the [playable rollback duel](/examples/duel) lets you compare rollback, rollback with a small input delay (what fighting games do) and classic delay-based netcode at the same latency.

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

## Entity interpolation (showing the other players)

Draw every other player a little in the past, between two positions that really arrived: it never jumps and never guesses. Set the delay to about two of their updates (at 15 a second, ~130 ms). When an update is late or lost, `extrapolateMs` keeps them moving at their last speed for a short while instead of freezing:

```ts
import { InterpolationBuffer } from '@mesh2play/client';

const path = new InterpolationBuffer(130, { extrapolateMs: 150 });
path.push(performance.now(), 10, 20); // when a position arrives
const at = path.sample(performance.now()); // every frame: where to draw them
```

In the [first concept example](/examples/concepts/move), with 60% of the packets lost, the other player froze for up to 7 frames in a row without `extrapolateMs` and never with it.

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
