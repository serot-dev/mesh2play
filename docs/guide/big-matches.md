---
description: "How many players fit in one Mesh2Play room or world, and how to build races, arenas and battle royales with dozens or hundreds of players from the pieces that already exist: sectors, handoff, crowd shards, prediction and room limits."
---
# Big matches: many players in one race or arena

How many players can play together depends on **who simulates what**, not on the hub. This page says where each model stops, and how to build a game past those limits (a race with 64 runners, a battle royale with 100 players) with pieces Mesh2Play already has and tests. Nothing here needs a new package: it is a way of putting them together.

## How many players, with each model

| Model | Players in one match | Why it stops there |
|---|---|---|
| **Rollback** ([`Netplay`](/recipes/netplay)): every screen runs the whole match from everyone's inputs | up to **~8** | Every player sends inputs to every other one, and a late input makes every screen re-run every player. Fighting games, small races, party games |
| **One host per room** ([`Replicator`](/recipes/rooms), interpolation): one player runs the match, the others send inputs and get its state | **~16–64** | The host's upload and CPU. Sports, co-op, shooters with 2–16 players |
| **Sectors**: each area has its own host; players move between them | **hundreds to thousands** in one world | Each host only runs its own area. A sector of 64 players costs its host under 1 ms a tick |
| **Crowd shards** in one spot (a world boss, the last circle of a battle royale) | **150+ in one place** | A spot gets as many hosts as its crowd needs, each running about 60 players |

The browser sets one more limit: it keeps a few tens of WebRTC connections at most, so "everyone connected to everyone" stops working past about 20–30 players. Sectors and crowd shards connect each client to **its host only**.

## The hub's limit per room

Whatever the model, the hub itself caps every signalling room: `maxRoomPeers` (64 by default) and `roomLimits` by room-name prefix. A newcomer to a full room gets `409 room_full`; those inside are never refused, and on PHP parallel requests never overfill a room. Set your game's real sizes there, so a modified client cannot squeeze more players in:

```ts
const hub = createHub({
  secret,
  roomLimits: { 'pub:mygame:duel:': 2, 'pub:mygame:race:': 8, 'mygame-br-': 100 },
});
```

With sectors, each sector's host and its players meet in a room of their own (for example `mygame-br-<match>-<sector>`), so the limit protects each one. See [Public rooms](/guide/hub#public-rooms).

## A race with 64 runners

A track is a long strip, so its sectors are **stretches of it**. The leaders and the last ones are far apart and never touch; the pack in the middle is where a stretch has many runners.

1. **Sectors along the track.** A `SectorGrid` as tall as the track has one row of sectors: each one is a stretch. Make a stretch at least twice the longest reach (a push, an item) plus the ownership margin ([how big is a sector?](/guide/sectors#how-big-is-a-sector)).
2. **Each stretch has a host**, a runner with a good connection, ideally one of the runners in it. It runs the runners, the boxes and the creatures in its stretch.
3. **Your own runner is predicted** on your screen (`Reconciler`): no delay when you press jump. The others are drawn a little in the past from what the host sends (`InterpolationBuffer`).
4. **Crossing into the next stretch** never shows: runners near a border are already ghosts in the next stretch, and `SectorHandoff` hands the runner over at a tick ([crossing a border](/guide/sectors#crossing-a-border-sticky-ownership-plus-ghosts)). Sticky ownership keeps a runner from going back and forth on the line.
5. **A push or an item hit across a border** reaches the owner of the runner hit, exactly once, with `RemoteActions` ([acting across a border](/guide/sectors#acting-across-a-border)).
6. **Results** are signed by each stretch's host and checked by auditors who re-run it, as with any sector ([tribunals](/guide/mesh-mode)).

```ts
// The track as a strip of sectors: one row, each sector a stretch of 96 tiles.
const grid = new SectorGrid({ width: track.width, height: track.height, sectorSize: 96 });
// The host of a stretch, every tick, for each runner it runs:
const next = grid.ownerOf(mine, runner.x, runner.y, 4);
if (next !== mine) handoff.release(runner.id, hostOf(next), tick, snapshot(runner), pendingInputs(runner));
// Your screen: your runner predicted, the others interpolated.
const me = new Reconciler(start, stepRunner);
const seq = me.predict(input);          // send { seq, input } to your stretch's host
me.reconcile(fromHost.state, fromHost.ack);
const other = new InterpolationBuffer(100);
other.push(performance.now(), fromHost.x, fromHost.y);
```

Rollback stays the best choice for up to 8: everyone sees everyone exactly, with no host at all. Past that, the model above is what scales.

## A battle royale with 100 players

1. **The map** is cut by `ElasticSectors`: crowded areas split, empty ones merge, and only the match's authority (its tribunal, or the hub) publishes the layout, once per epoch ([changing the layout](/guide/sectors#changing-the-layout-without-breaking-anything)).
2. **Fights near a border** are handled as in the race: ghosts, `SectorHandoff`, `RemoteActions`. Shots are judged at the tick the shooter saw, with a capped rewind ([lag compensation](/guide/latency#lag-compensation-shooters)).
3. **The last circle** brings everyone to one spot. Give it `CrowdShards`: one host per about 60 players, each player talking only to its own host, and shared things (the storm, a supply drop) owned by one of them ([crowd shards](/guide/sectors#thousands-in-one-spot-crowd-shards)).
4. **What each player receives** is bounded: `Replicator({ maxUpdates })` sends the closest first and never starves the far ones; `DeltaCodec` makes each update about 3.5× smaller than JSON.
5. **A host that drops** is replaced by a warm standby in about half a second ([failover](/guide/mesh-network#failover)); a host that cheats is caught by the auditors who re-run its sector.
6. **An overloaded spot** slows down a little instead of breaking (`TimeDilation`), and its neighbours sharing the fight follow it.

```ts
const sectors = new ElasticSectors({ width: 2048, height: 2048, maxLoad: 48, minSize: 96 });
const crowd = new CrowdShards({ perShard: 60 });
// The match's authority, once per epoch:
sectors.update(alivePlayers);
publish(sectors.toJSON());
crowd.update(playersInCircle.length, rankedCandidates);
publish(crowd.toJSON());
// Each host, every tick:
const speed = dilation.record(tickCostMs, slowestNeighbourBp);
```

For a commercial game, keep one fallback ready: if the last circle has no player with enough upload to host, the hub can point that one sector at a server of yours. It is one sector for the last minutes, not a server per match.

## An MMO: more players without more hub

In an MMO the world is cut into sectors, and dungeons, arenas and matches are rooms with their own host ([which pieces for which game](/guide/game-types)). A sector holds about 64 players per host and a crowd shard about 60, so the world grows by adding hosts, and **the hosts are the players' own machines**. Measured: 600 players in one siege spread over 15 sectors, the busiest with 55; a broadcast reaching 50,000 simulated nodes in at most 10 hops.

What the hub pays for does not grow with the fighting: accounts, saves, receipts and signalling (an idle player polls about every 25 s). A million players need about twenty small servers plus a database, with the simulation still on the players' machines ([scaling](/guide/scaling)). What does cost money as you grow: a TURN relay if you hide players' addresses, and moderation and operations.

## Before launch: prove it

Test it the way the library tests itself, not with a promise:

- `SimNetwork` with 100+ players, packet loss and duplicates: no entity simulated by two hosts at once, every hit applied once.
- A host dropping in the middle of a race, a fight exactly on a border, a host that lies about a result, the last circle with every player in it.
- Then real devices: the [load test](/guide/scaling#load-test-with-real-processes) from several machines against your staging hub.
