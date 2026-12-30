---
description: "How Mesh2Play hides latency: your own actions at once, the others from what really happened, shots checked against what the shooter saw."
---
# Hiding latency

Light needs time to travel, and players are far apart. The rule behind everything here: **your own input never waits** (you see it at once, and it is corrected if it must be), and **the others are shown from what really happened**, or guessed only for as long as a guess is likely to be right.

With [`joinWorld`](/guide/quick-start) all of this is already working:

| | What you see | How |
|---|---|---|
| **What you control** (`own`) | At once | Your device runs it; nobody has to agree first |
| **The other players** | Where they are, not a guess | They send their input when it changes, and your screen runs the same rules with it; a late change is smoothed in over 120 ms. The wait before showing theirs follows how their connection is doing |
| **What everybody shares** (`shared`: a boss, a chest, a ball) | Your hits and picks at once, nothing frozen if its leader leaves | Predicted from the actions already here, corrected by the committee's tick; a pick that lost is taken back (`attempt`) |
| **A shot** (`affect`) | A hit on screen is a hit | Its target checks it against where it was when the shooter saw it, 250 ms back at most |
| **A match of a few** (`lockstep`) | Fighting game controls | Rollback: everyone runs the match from everyone's input |

<Drawing name="latency" />

## What the best games do, and the piece for each

| Kind of game | Your own character | The other players | Piece |
|---|---|---|---|
| Fighting, platformer, small arena (up to about 8) | At once | Predicted, corrected by rollback | [`lockstep`](/guide/netplay) |
| Shooter, racing, action, MMO | At once | From their input, those in sight | `own`, with [shots fair to both](/guide/open-world#shots-fair-to-both) |
| Something everybody fights over | Your action at once | The thing goes on whoever leaves | [`shared`](/guide/things#shared-things-everybody-s) |
| [@mesh2play/verified](/packages/verified) | Predicted, corrected by the server | Between two real positions, about 100 ms behind | `Reconciler`, `Replicator`, `InterpolationBuffer`, `History` |

The rest of this page is those pieces one by one, for a game that puts them together itself. They are in [`@mesh2play/verified`](/packages/verified) and [`mesh2play`](/packages/mesh2play).

## Reconciliation (with a server that decides)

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
import { InterpolationBuffer } from 'mesh2play';

const path = new InterpolationBuffer(130, { extrapolateMs: 150 });
path.push(performance.now(), 10, 20); // when a position arrives
const at = path.sample(performance.now()); // every frame: where to draw them
```

With 60% of the packets lost, the other player froze for up to 7 frames in a row without `extrapolateMs` and never with it.

## Lag compensation (shooters)

A player aims at what is on their screen: the world a little in the past. With `own` this is done for you (`affect`). A server that decides the shots keeps the last snapshots and checks each one against the world the shooter saw, so a hit on screen is a hit. `maxRewind` caps how far back a shot may reach, so a cheater cannot claim an old tick to hit someone who already took cover.

```ts
import { History } from '@mesh2play/verified';

const history = new History<Map<string, { x: number; y: number }>>({ keep: 30, maxRewind: 15 }); // 500 ms at 30 Hz
// every tick of the server, after simulating:
history.record(tick, new Map(players.map((p) => [p.id, { x: p.x, y: p.y }])));
// a shot { seenTick, target } arrives:
const seen = history.at(tick, shot.seenTick);
const hit = seen?.get(shot.target);
```

The client sends `seenTick` = the tick it was drawing (its interpolation buffer knows it). With rollback (`Netplay`, up to ~8 players) you do not need this: every peer already simulates the shot at the right tick.

## Other levers

- **Regions**: a world for each one (`joinWorld({ world })`), so players meet those near them.
- **UDP lanes**: positions over WebTransport datagrams or WebRTC's fast channel ([Connection](/guide/connection)).
- **Prediction culling**: only predict what is near the local player; let the rest arrive confirmed.

## Try it

<Demo src="/demos/concepts/rollback.html" title="Rollback under a bad network" code="examples/concepts/rollback/main.ts" />

## If something fails, and what next

- Your own character waits: it is a `shared` thing and should be `own`.
- The others jump: look at `world.net()` and at [When something fails](/guide/troubleshooting).
- Next: [rollback](/guide/netplay).
