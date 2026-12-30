---
description: "From Mesh2Play 0.4 to 0.5: what to change in the game, in the hub and in the imports, package by package and name by name."
---
# From 0.4 to 0.5

0.5 puts one entry point, `joinWorld`, on top of everything: it signs in, links the players, puts them in rooms or in the open world, and keeps what they share. The pieces underneath are still there, in fewer packages.

**You can move in two steps.** First the packages and names (an afternoon: the tables below); the game goes on working as it did. Then, when it suits you, what you wrote by hand (signalling, rooms, hosts) for `joinWorld`.

## 1. The hub first

Update the hub before the game: a 0.4 game works with a 0.5 hub, but a 0.5 game needs a 0.5 hub (`joinWorld` says `hub_outdated` otherwise).

- **PHP:** upload the new files over the old ones and keep `config.php`. The first request updates the database.
- **Node:** the hub is imported from `@mesh2play/hub/server` now: `import { createHub, toNodeHandler } from '@mesh2play/hub/server'`.
- **Edge hubs**, if you have any: the same, after the anchor hub.
- **Check it:** `https://<your hub>/v1/status` has `signIn` in its answer (a 0.4 hub has none).

What the game's owner should look at, in `createHub` (Node) or `config.php` (PHP):

| | What changes |
|---|---|
| `roomLimits` / `room_limits` | A game's mesh (`m:`) and its open world (`w:`) hold 1,000 players and a room with seats as many as the biggest type has; before, 64 each. What you set goes first |
| `roomTypes` / `room_types` | New. Rooms with seats: how many players, who gets in, how long a seat is kept. `joinWorld` needs them to create rooms |
| `notice`, `noticeUntil` in the status | Gone: publish a `notice` ([News, events and settings](/guide/operations#news-events-and-settings)) |
| `ratePerMinute` | A signed-in account gets three times as much |
| `minReputationToHost` / `min_reputation_to_host` | Gone. `judgeMinReputation` / `judge_min_reputation` (100 by default) is what a key needs to sign as a judge: if you had raised the old one, set this one |
| Reports | What a player says of another is a hint for your staff and takes nothing from anybody; only a verdict does ([Reports, verdicts and appeals](/guide/hub#reports-verdicts-and-appeals)) |

## 2. The packages

| 0.4 | 0.5 |
|---|---|
| `@mesh2play/sdk`, `@mesh2play/client` | `mesh2play` (`createI18n` in `mesh2play/i18n`) |
| `@mesh2play/net` | `@mesh2play/weave` (`msgpackCodec` in `@mesh2play/weave/msgpack`) |
| `@mesh2play/mesh` | `@mesh2play/weave`; `Netplay` in `@mesh2play/verified`; `ReceiptBatcher` in `@mesh2play/proof` |
| `@mesh2play/sync` | `@mesh2play/verified` |
| `@mesh2play/trust` | `@mesh2play/proof` |
| `@mesh2play/hub` | `@mesh2play/hub` for the game; `@mesh2play/hub/server` for whoever runs a hub |
| `@mesh2play/auth` | `@mesh2play/hub/server` |
| `@mesh2play/rules`, `@mesh2play/world`, `@mesh2play/ecs` | the [game kit](/examples/game-kit), to copy into your game; `rollDrops` is in `@mesh2play/core` |
| `@mesh2play/core` | the same |

```bash
npm uninstall @mesh2play/sdk @mesh2play/client @mesh2play/net @mesh2play/mesh @mesh2play/sync @mesh2play/trust @mesh2play/auth @mesh2play/rules @mesh2play/world @mesh2play/ecs
npm install mesh2play          # and, if you use them on their own: @mesh2play/weave @mesh2play/verified @mesh2play/proof @mesh2play/core
```

A game now carries only what it imports: one that used the inventory alone goes from 97 KB to 9.

Players on 0.4 and 0.5 do not play together: `PeerLinks` packs messages in a way 0.4 cannot read. Set `clientVersion` in the hub so that open pages reload.

## 3. What is gone, and what does its work

| 0.4 | 0.5 |
|---|---|
| `TribunalSession`, `FailoverEvent` (a host and its standby) | [`world.shared`](/guide/how-it-works#_4-shared-things-a-committee): a committee, with a substitute ready to lead |
| `ElasticSectors`, `ElasticSector`, `ElasticLayout`, `Area` | [The open world](/guide/open-world): each player links with those near it |
| `CrowdShards`, `CrowdLayout` | Trees: `world.topic`, or `crowd` in a shared thing |
| `TimeDilation` | Nobody slows down: a slow player stops leading instead |
| `MeshNode`, `MeshWire`, `MeshTransport`, `MeshStats`, `isMeshWire` | `Weave`, `GameMesh` |
| `SimNetwork`, `buildSimMesh`, `SimMesh` | [`SimNet`](/packages/weave#simnet-a-simulated-network-the-same-every-time) |
| `ModeController`, `chooseMode`, `MeshMode`, `ModeInput`, `ModePolicy`, `game.observe`, `game.mode` | The game runs the same with any number of players; a shared thing with few of them is `provisional` |
| `SectorGrid`, `SectorHandoff`, `RemoteActions`, `m2p_sector_*` | `own` for what a player controls, `act` for what many do to one thing |
| `InputRelay.confirmNext()` | `confirmDue()` |
| `Replicator.reset(client)` | `welcome()` and `ready()` |
| `rankHosts()`; `canHost`, `minToHost` in `ReputationBook`; `canHost` in `hub.node()` | `rankByRtt()`; `canJudge`, `minToJudge`; `canJudge` |

## 4. Then, `joinWorld`

What a game wired by hand in 0.4, and what does it now:

| In 0.4 you wrote | In 0.5 |
|---|---|
| `Mesh2Play.create`, `HubSignaler`, `iceServers`, `PeerLinks`, `connectAll` | `joinWorld({ hub, app, things })` |
| Rooms from a signalling room's presence | `world.rooms`: a code or an invite link, public rooms, quick play, waiting lists |
| Your own position messages and an `InterpolationBuffer` | An `own` kind: its owner runs it, the others predict it exactly |
| A host that runs the monster, and what to do when it leaves | `world.shared` |
| Moves sent over `links` and checked by hand | [`turns`](/guide/turns) |
| `Netplay` over a room's links | [`lockstep`](/recipes/netplay) |
| Who is typing, cursors | `presence` |

Start with the [quick start](/guide/quick-start), and read [How it works](/guide/how-it-works) for what goes on underneath.
