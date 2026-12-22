# The player mesh

`@mesh2play/mesh` connects players to each other, and `mesh2play`'s world keeps what they share running when some of them leave. In browsers it runs over WebRTC data channels; in tests over `SimNet`, a simulated network that injects the faults of a real one the same way every time.

```bash
npm i mesh2play
```

## Joining

1. The player logs in to the [hub](/guide/hub) and registers a device key.
2. `HubSignaler` announces it in the game's mesh room (`m:<game>`) and in its room, if it is in one, and gets a sample of the players already there.
3. WebRTC handshakes go through the hub's HTTP API: polling fast while one is under way, every 25 s when idle, every 5 s on computers (they greet newcomers).
4. Once a player is linked, **new introductions travel through the mesh**: a player linked with both passes the signals on, sealed (`SignalRelay`). The hub is asked only when nobody is linked with both or nothing came back in 1.5 s.

```ts
import { joinWorld } from 'mesh2play';

const world = await joinWorld({ hub: session, game: { id: 'my-game', version: '1' }, things: { hero }, sight: 300 });
```

`joinWorld` does all of this. The pieces underneath (`PeerLinks`, `Weave`, `Areas`, `DualTopic`) are in [@mesh2play/mesh](/packages/mesh), for a game that wants its own.

## Links, carriers and who is still there

- **Every player reaches every other one of its room** (`Weave`): directly, through a player linked with both (of the room, or a neighbour on the game's mesh), or through the hub for room messages. What goes through anyone else is sealed end to end. See [Weave](/guide/weave).
- **A player gone without a word is found in about two seconds** (`Probe`, as SWIM does): a link silent for a second gets pings, and with no answer two players linked with both are asked to ping it too. WebRTC alone takes from several seconds to thirty. A link that loses a third of its messages is never taken down.
- **Computers carry, phones are carried**: a computer keeps more neighbours and passes on more; a pair whose direct link goes through TURN is carried by a computer linked with both, if one is close.
- **Eclipse resistance**: `PeerLinks` keeps a quarter of its slots for links this player opens itself, so strangers who knock cannot take every link.
- **Round trips are measured by this player's own WebRTC stack**, never taken from what a peer says about itself.

## Many players in one world

There are no hosts and no sectors: each player runs only its own things, and what everyone shares is kept by a few of them.

- **Who is near** ([The open world](/guide/open-world)): each player links with those whose cells touch its own and those within sight; in a crowd, with its nearest 16 (10 on phones), and it sees the rest through its neighbours. A player's work stays the same with 80 or 1,000 around it.
- **Something many follow** ([trees](/guide/open-world#something-many-follow-a-boss-a-scoreboard-a-document)): what one player publishes goes down two trees, each player passing it on to a few, and what each player adds goes up them and counts once. Their root hears tens of messages a second, not one per player.
- **A shared thing** ([kept by a few](/guide/open-world#a-thing-kept-by-a-few-a-boss-the-ball-a-door)): a boss, the ball, a door is kept by a committee of the players near it. One leads; the others run each tick too and confirm it. Its leader leaving pauses nobody for long, and no action is lost or run twice. With `crowd`, its leader is also the root of the trees that carry it to everyone.

## Latency in practice: a raid fought to the end

`examples/raid` (`npx tsx examples/raid/run.ts`, and a test in CI) fights a boss with six players on different connections. The fight is kept by a committee of two players ([`Committee`](/packages/verified#committee)): it is led by the player the others measured closest (`rankHosts`, given as each candidate's `rank`), the other runs every tick too and confirms it, and three operator judges audit it from outside. The fight runs at 20 Hz, and the state travels from the leader with `Replicator` (acks) and `DeltaCodec` on the unreliable channel.

| Player | RTT to the leader | Press → seen (median) | Down |
|---|---|---|---|
| fibre (the leader) | 0 ms | 64 ms (a tick or two) | — |
| cable (the other member) | 28 ms | 50 ms | 3 kbit/s |
| Wi-Fi, 1.5% loss | 36 ms | 78 ms | 8 kbit/s |
| DSL | 52 ms | 84 ms | 8 kbit/s |
| 4G, 5% loss, 4.5 s outage | 78 ms | 155 ms | 10 kbit/s |
| another continent | 158 ms | 188 ms | 10 kbit/s |

Press → seen is the round trip to the leader, plus waiting for the next tick, plus the connection's jitter; the library adds nothing else (the other member confirms apart, without delaying anyone), and a slow, lossy or cheating player does not change anyone else's numbers (tested). The cable player's numbers are after the leader crashed: it led from then on. To go lower:

- **Your own actions:** predict them on the client (`Reconciler`), so the player sees them at once; the leader's answer only corrects.
- **The tick wait:** run the fight at 30 or 60 Hz (the wait averages half a tick).
- **The leader:** `rankHosts` puts the closest player first; the other member takes over when it crashes, so a crash costs a freeze of about 0.5–1 s, not the fight (`leaseMs: 500` with a tick every 50 ms; measured in `examples/raid`, no action lost).

## Thousands in one place: a world boss

[`examples/worldboss`](/examples/worldboss) fights one boss in an open world with hundreds of players: each owns its hero, a committee of three of the players guarding the lair keeps the boss, its state reaches everyone down two trees, one rooted at the committee's leader and one at its substitute, and every hit and chest pick-up goes up them. Halfway through, the leader crashes.

<Shot src="/examples/worldboss-fight.png" alt="300 players fighting the boss: the truth on the left, next to what three of them see">

**What you see:** 300 players, 12 s into the fight: the truth on the left, next to what three of them see. Green rings: the committee; gold: its leader. Grey dots: the players a screen sees through its neighbours; grey squares: the whole crowd's map.

**Notice:** each screen draws the players near it where they are, and the boss the same everywhere.

</Shot>

With 60 to 300 players, no screen waited more than 0.20 to 0.23 s for the boss after the crash (each ran it on by itself meanwhile, and the substitute sent what it predicted; before the substitute, every screen waited about 3 s), the whole crowd showed the next leader's state 1.3 to 1.5 s after it; every hit counted once (but the last one the crashed leader had not yet sent), no chest went to two players, and the trees' root received 38 to 46 messages a second. In the arena, 1,000 players packed round a boss gave the same: the crowd on the next leader 2.8 s after the crash, every hit counted ([numbers](/guide/open-world#followed-by-a-crowd-a-world-boss)).

What it does not show yet: real players on real networks.

## How it compares

Mesh2Play borrows proven ideas instead of inventing new ones:

| Idea | Taken from | Where in Mesh2Play |
|---|---|---|
| A leader with terms; a tick counts once most of the committee confirms it | Raft | `Committee` |
| Indirect probes before taking a player for gone | SWIM | `Probe` |
| A forest of trees where each player relays in one only | SplitStream | `DualTopic` |
| Running totals that count once whatever the order (a grow-only counter) | CRDTs | `Topic.add`, committee totals |
| Neighbours by Voronoi cells | VON | `Areas` |
| Network coordinates to guess a round trip | Vivaldi | `Netmap` |
| Priority accumulator: far entities are sent less often but never starve | Unreal (Iris), Netcode for Entities | `Replicator({ maxUpdates })` |
| Rollback with input delay | GGPO | `Netplay`, `RollbackSession` |
| Reserved outbound links against eclipse attacks | gossipsub | `PeerLinks({ reserveOutbound })` |

What Mesh2Play adds on top: a crowd that follows a leader only with a mandate signed by most of its committee, totals signed by each player, auditors outside the committee, and receipts the hub keeps for what has value.

## From 0.4

0.4 ran the world on player hosts: sectors (`ElasticSectors`, `SectorGrid`, `SectorHandoff`), tribunals that failed over (`TribunalSession`), shards for crowds (`CrowdShards`), time dilation and a gossip overlay (`MeshNode`). 0.5 removes them: no player simulates anyone else's things, so there is nothing to hand over at a border and no host to overload. What replaced each one is in the [roadmap](https://github.com/serot-dev/mesh2play/blob/main/design/roadmap.md#what-05-changes-from-04).
