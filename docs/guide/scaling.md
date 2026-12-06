# Scaling to millions

A critical look at where Mesh2Play's limits are, with measured numbers rather than promises. Short version: **thousands of concurrent players on one cheap host is measured; a million concurrent players needs about twenty small servers plus a database cluster** — the library does not change, the deployment does.

## Where the load goes

| Work | Who pays | How it scales |
|---|---|---|
| Real-time simulation (movement, combat, AI) | Player nodes (tribunals) | Grows **with** the players: more players, more hosts |
| Game traffic (inputs, deltas) | Player-to-player (WebRTC) | Per sector, independent of total players |
| Broadcast (checkpoints, presence, beacon) | The mesh (gossip) | O(log N) hops, constant cost per node |
| Signalling (idle polls, handshakes) | Edge hubs, per region | Stateless, add edges as you grow |
| Accounts, saves, receipts | Home hub + database | Stateless PHP behind a load balancer; receipts aggregated |
| Assets (sprites, audio, maps) | CDN | Content-addressed, cached forever |

## Measured numbers

**Player hosts.** A sector of 64 players costs a host PC under ~1 ms per tick (the [load benchmark](/examples/benchmark) runs 1000 players in ~9 ms/tick on one 2.3 GHz core). A gaming PC can host a sector while playing; phones are only auditors.

**Mesh.** Broadcast reaches 100% of **50,000** simulated nodes in at most 10 hops and ~210 ms, at 7 copies per node; after 20% of nodes crash at once, 99.96% are still reached ([details](/guide/mesh-network#measured-at-scale)).

**Hub** ([details](/guide/hub#capacity)):

| | Idle polls | Receipts (aggregated) |
|---|---|---|
| PHP + MariaDB, small 2 vCPU server | ~1,060 req/s | ~8,900 /s |
| Node edge/reference hub, 1 process | ~7,000–9,900 req/s | ~13,000 /s |

## A plan for one million concurrent players

Assumptions: an idle player polls its edge every 25 s (~0.04 req/s; polling keeps it present), greeters (2 hosts per sector of ~50) every 5 s; an active player produces ~1 receipt per minute (~17,000 receipts/s in total); each player saves every few minutes.

| Piece | Load | What to run |
|---|---|---|
| Edge hubs (signalling) | ~48,000 req/s | ~8 Node edge processes (1–2 per region), `pickEdge` routes rooms |
| Home hub (accounts, saves, receipts) | ~17,000 receipts/s aggregated + ~5,000 req/s saves/logins | 3–4 PHP servers behind a load balancer |
| Database | a few thousand writes/s | Managed MySQL/PostgreSQL with replicas, or distributed SQL (TiDB, Vitess/PlanetScale, CockroachDB) |
| Assets | launch-day downloads | CDN with `immutable` caching |
| Simulation | all game logic | the players' own machines |

All pieces exist and are tested today: stateless home hubs, edge tickets and edge-only hubs, rendezvous routing, receipt batches and `ReceiptBatcher`. The PHP hub uses only standard SQL with upserts, and passes the conformance suite on MariaDB, PostgreSQL and SQLite.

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

1. **Visibility and hot spots.** No network shows a million players in one place. Interest management (`AOIGrid`, `Replicator({ maxUpdates })`), elastic sectors with pinned encounters, and time dilation keep each client's view and each host's load bounded. A 600-player siege costs its busiest host ~8–10 ms per tick and ~0.5 MB/s with `DeltaCodec`; past ~150 players in one pinned area, crowd shards give the spot one host per 60 players (3,150 around one boss: under 0.5 MB/s per host). See [Sectors in practice](/guide/sectors#thousands-in-one-spot-crowd-shards).
2. **Sybil resistance.** Cheap fake accounts could try to dominate tribunals. Defences: reputation needed to host, bonds, VRF sortition, region and account exclusion, random audits with canaries. Make accounts cost something real (time played, verified email, a purchase) before they can host.
3. **NAT traversal.** A share of players cannot connect directly. Mesh relays cover low-bandwidth traffic, and rooms use [Weave Relays](/guide/weave): other players, or the hub, carry those players; a TURN over TLS is the last resort for networks that block UDP ([STUN and TURN](/guide/hub#connecting-players-over-the-internet-stun-and-turn)).
4. **Browser limits.** Each browser keeps tens of WebRTC connections at most; the mesh uses 8–12 neighbours, well within limits.
5. **Ban propagation to edges.** Edges with `home_url` / `homeUrl` pull bans and erasures every 10 s and refuse those tickets at once; without it, tickets still expire (15 min by default).

## What stays hard

- **Trust bootstrapping.** With few honest players, tribunals are weak; the [mode ladder](/guide/offline) falls back to audited and provisional results instead of pretending.
- **External audit.** Cryptography uses audited libraries (@noble, libsodium) and the VRF matches RFC 9381 test vectors, but the protocol as a whole has not had an independent security audit yet. Do one before real money is involved.
- **Real-world load test.** The numbers above come from benchmarks and simulations on one machine. Before launch, run a staged test with real devices and networks.
- **Operations.** Moderation (flags, bans), backups and monitoring are your job; the hub gives you the endpoints, not the team.
