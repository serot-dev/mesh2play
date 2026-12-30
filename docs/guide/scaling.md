# Scaling to millions

A critical look at where Mesh2Play's limits are, with measured numbers rather than promises. Short version: **thousands of concurrent players on one cheap host is measured; a million concurrent players needs about twenty small servers plus a database cluster** — the library does not change, the deployment does.

## How many players

| Where | How many | What sets it |
|---|---|---|
| A room where everyone links with everyone | up to 16 | Each player sends its state to all the others |
| A bigger room (a battle royale), by areas | the `max` of its type, up to 10,000 | The hub's `roomTypes`; crowded together, as the next row |
| One spot, all crowded together | 1,000 measured (simulated) | The players' own devices: more hubs change nothing here |
| One open world | 1,000 as it comes, a few thousand with `roomLimits` | Its room lives on one hub or one edge |
| The whole game, one hub | ~200 in rooms or ~3,000 in open worlds on shared PHP hosting; ~10,000 on a small Node hub or edge | [What each player asks of the hub](/guide/hub#on-a-5-€-hosting-or-a-raspberry-pi) |
| The whole game, more servers | a million by the plan below (calculated, not measured) | Edges side by side, PHP servers on one database, and players spread over rooms and [worlds](/recipes/worlds) |

More PHP servers on the same database, or more edges, let more people play the game at once. (`joinWorld` signals through the anchor hub; edges take the signalling of clients that open their own rooms with [`pickEdge`](/guide/hub#edge-hubs-signalling-near-the-players), and the plan below counts on them.) Two anchor hubs with a database each are two separate games: accounts, friends and leaderboards are not shared.

## Where the load goes

| Work | Who pays | How it scales |
|---|---|---|
| Real-time simulation (movement, combat, AI) | Each player its own things; a committee of a few for each shared thing | Grows **with** the players: each one pays for itself |
| Game traffic (inputs, deltas) | Player-to-player (WebRTC) | Per player, with those near it: independent of total players |
| Something many follow (a boss, a scoreboard) | Two trees from its root | A few messages per player, tens a second at the root |
| Signalling (idle polls, handshakes) | Edge hubs, per region | Stateless, add edges as you grow |
| Accounts, saves, receipts | Anchor hub + database | Stateless PHP behind a load balancer; receipts aggregated |
| Assets (sprites, audio, maps) | CDN | Content-addressed, cached forever |

## Measured numbers

**Players.** In a crowd each player links with 40 to 50 others and sends about 200 messages a second, the same with 80 or 1,000 around it ([the open world](/guide/open-world#crowds)). A computer keeps more neighbours and carries for others; a phone is carried.

**Shared things.** A world boss with 1,000 players packed round it: its committee's leader, the root of its trees, received 115 of their messages a second; when it crashed, the whole crowd showed the next leader's state 2.8 s later, every hit counted once ([details](/guide/open-world#followed-by-a-crowd-a-world-boss)).

**Hub** ([details](/guide/hub#capacity)):

| | Idle polls | Receipts (aggregated) |
|---|---|---|
| PHP + MariaDB, small 2 vCPU server | ~1,060 req/s | ~8,900 /s |
| Node edge/reference hub, 1 process | ~7,000–9,900 req/s | ~13,000 /s |

## A plan for one million concurrent players

Assumptions: an idle player polls two rooms on its edge every 25 s (its game's mesh and its scene) and reads the mesh's presence every 2 minutes (~0.11 req/s, the two rooms usually on different edges; polling keeps it present), and about 16 computers greet in each room (every 2 to 5 s); an active player produces ~1 receipt per minute (~17,000 receipts/s in total); each player saves every few minutes. The players are in rooms or spread over [worlds](/recipes/worlds) of a few thousand: the room of one world lives on one edge.

| Piece | Load | What to run |
|---|---|---|
| Edge hubs (signalling) | ~115,000 req/s | ~16 Node edge processes (2–3 per region), `pickEdge` routes rooms |
| Anchor hub (accounts, saves, receipts) | ~17,000 receipts/s aggregated + ~5,000 req/s saves/logins | 3–4 PHP servers behind a load balancer |
| Database | a few thousand writes/s | Managed MySQL/PostgreSQL with replicas, or distributed SQL (TiDB, Vitess/PlanetScale, CockroachDB) |
| Assets | launch-day downloads | CDN with `immutable` caching |
| Simulation | all game logic | the players' own machines |

All pieces exist and are tested today: stateless anchor hubs, edge tickets and edge-only hubs, rendezvous routing, receipt batches and `ReceiptBatcher`. The PHP hub uses only standard SQL with upserts, and passes the conformance suite on MariaDB, PostgreSQL and SQLite.

For comparison, a classic authoritative MMO would also have to pay for the **simulation** of every player on its own servers — usually the largest cost.

## Load test with real processes

`npm run load -- --hub <url> --admin <token> --workers 8 --players 50 --room 5` starts separate OS processes. Each one runs simulated players that use real HTTP to the hub and real WebRTC data channels (node-datachannel) to the players of their room, which live in other processes. They meet through the hub, exchange binary packets at 20 Hz, and judges push receipt batches the whole time. From one machine every simulated player shares one address: start the hub with a high per-address limit and a cheap hash, e.g. `RATE=1000000 BCRYPT_COST=8 npm run hub:dev` (PHP: `rate_per_minute`, `bcrypt_cost`), or the hub refuses most sign-ups.

Measured on a single machine with **2 CPU cores** (every process, the hub and the database on the same machine):

| Test | Hub | Players connected to their room | Packets delivered | Receipts final | Errors |
|---|---|---|---|---|---|
| 4 processes × 25 players | Node (long-poll) | 100/100 in 1.7 s | 114,100 / 114,100 | 4,928 in 15 s | 0 |
| 4 processes × 25 players | PHP + MariaDB (polling) | 100/100 in 3.8 s | 96,000 / 96,000 | 3,894 in 15 s | 0 |
| 8 processes × 50 players | Node (long-poll) | 400/400 in 6.6 s | 286,000 / 286,000 | 20,116 in 15 s | 0 |

The packet RTT in the 400-player run (p50 80 ms) is the 2 cores running 1,600 WebRTC connections. On real devices each player has their own CPU. Before launch, run the same script from several machines (`--offset` keeps their accounts apart) against your staging hub.

## Limits and how they are handled

1. **Visibility and hot spots.** No network shows a million players in one place. In a crowd each player sees its nearest closely and the rest through its neighbours, and a tree's map shows the whole crowd's shape; nobody runs anyone else's things, so a hot spot overloads no one. See [The open world](/guide/open-world).
2. **Sybil resistance.** Cheap fake accounts could try to dominate committees. Defences: `keep` (who may keep a thing), reputation, bonds, VRF sortition, region and account exclusion, random audits with canaries. Make accounts cost something real (time played, verified email, a purchase) before they may keep what has value.
3. **NAT traversal.** A share of players cannot connect directly. [Weave](/guide/weave) has other players, or the hub, carry them; a TURN over TLS is the last resort for networks that block UDP ([STUN and TURN](/guide/hub#connecting-players-over-the-internet-stun-and-turn)).
4. **Browser limits.** Each browser keeps tens of WebRTC connections at most; in a crowd a player keeps 40 to 50, within limits.
5. **Ban propagation to edges.** Edges with `home_url` / `homeUrl` pull bans and erasures every 10 s and refuse those tickets at once; without it, tickets still expire (15 min by default).

## What stays hard

- **Trust bootstrapping.** With few honest players, committees are weak; a shared thing with fewer members than its importance asks for is `provisional` ([few players](/guide/offline)) instead of pretending.
- **External audit.** Cryptography uses audited libraries (@noble, libsodium) and the VRF matches RFC 9381 test vectors, but the protocol as a whole has not had an independent security audit yet. Do one before real money is involved.
- **Real-world load test.** The numbers above come from benchmarks and simulations on one machine. Before launch, run a staged test with real devices and networks.
- **Operations.** Moderation (flags, bans), backups and monitoring are your job; the hub gives you the endpoints, not the team.
