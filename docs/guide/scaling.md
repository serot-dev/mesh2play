---
description: "Grow with Mesh2Play from ordinary hosting to a million people: what limits each step, measured numbers and what to add."
---
# Growing

A critical look at where Mesh2Play's limits are, with measured numbers rather than promises. Short version: **thousands of concurrent players on one cheap host is measured; a million concurrent players needs about twenty small servers plus a database cluster** — the library does not change, the deployment does.

<Drawing name="scale" />

## How many players

| Where | How many | What sets it |
|---|---|---|
| A room where everyone links with everyone | up to 16 | Each player sends its state to all the others |
| A bigger room (a battle royale), by areas | the `max` of its type, up to 10,000 | The hub's `roomTypes`; crowded together, as the next row |
| One spot, all crowded together | 1,000 measured (simulated) | The players' own devices: more hubs change nothing here |
| One open world | 1,000 as it comes, a few thousand with `roomLimits` | Its room lives on one hub or one edge |
| The whole game, one hub | ~200 in rooms or ~3,000 in open worlds on shared PHP hosting; ~10,000 on a small Node hub or edge | [What each player asks of the hub](/guide/scaling#on-a-5-€-hosting-or-a-raspberry-pi) |
| The whole game, more servers | a million by the plan below (calculated, not measured) | Edges side by side, PHP servers on one database, and players spread over rooms and [worlds](/guide/rooms) |

More PHP servers on the same database, or more edges, let more people play the game at once. (`joinWorld` signals through the anchor hub; edges take the signalling of clients that open their own rooms with [`pickEdge`](/guide/scaling#hubs-that-only-signal-edgeonly), and the plan below counts on them.) Two anchor hubs with a database each are two separate games: accounts, friends and leaderboards are not shared.

## Where the load goes

| Work | Who pays | How it scales |
|---|---|---|
| Real-time simulation (movement, combat, AI) | Each player its own things; a committee of a few for each shared thing | Grows **with** the players: each one pays for itself |
| Game traffic (inputs, deltas) | Player-to-player (WebRTC) | Per player, with those near it: independent of total players |
| Something many follow (a boss, a scoreboard) | Two trees from its root | A few messages per player, tens a second at the root |
| Signalling (idle polls, handshakes) | Edge hubs, per region | Stateless, add edges as you grow |
| Accounts, saves, receipts | Anchor hub + database | Stateless PHP behind a load balancer; receipts aggregated |
| Assets (sprites, audio, maps) | CDN | Content-addressed, cached forever |

## Step by step

Every step keeps the same code and the same API.

### Step 1 — one shared hosting account (up to ~5,000 players)

- Upload `hub-php/` to `api.mygame.com`, run the installer, use MySQL.
- Host the game's static files on the same account or any static host.
- Put Cloudflare (free plan) in front and set `trusted_ip_headers => ['CF-Connecting-IP']`.
- STUN for the players comes ready in `config.php` (free public servers). A TURN needs UDP, so it goes on a small VPS when you want one ([STUN and TURN](/guide/turn#what-each-one-does-and-how-to-set-it)).

### Step 2 — a VPS (up to ~50,000)

- PHP-FPM with 8–16 workers, MariaDB or PostgreSQL on the same machine or a managed database.
- Install APCu (rate limiting in memory).
- Serve assets from a CDN with `buildManifest` (immutable, content-addressed files).

### Step 3 — edge hubs per region (hundreds of thousands)

Move idle signalling polls off the anchor hub:

```bash
# on each edge machine (any cheap VPS, no database)
HUB_SECRET=<same secret as config.php> HOME_URL=https://api.mygame.com PORT=8081 ORIGINS=https://mygame.com npx tsx examples/server/edge-hub.ts
# or the PHP hub with 'edge_only' => true, 'home_url' => 'https://api.mygame.com' and SQLite
```

```ts
const edgesByRegion = { eu: ['https://edge-eu1.mygame.com', 'https://edge-eu2.mygame.com'], na: ['https://edge-na1.mygame.com'] };
const edge = await game.edge(pickEdge(room, edgesByRegion[world.region]));
const signaler = new HubSignaler({ hub: edge, room, peer });
```

### Step 4 — a million players

- 3–4 anchor hub servers (PHP) behind a load balancer; they are stateless.
- A managed MySQL/PostgreSQL with replicas, or distributed SQL (TiDB, Vitess/PlanetScale, CockroachDB).
- ~16 edge processes across regions.
- Your judges send receipts in batches (`ReceiptBatcher`): ~17,000 receipts/s fit in a few hub servers.

### Checklist before launch

- Same `secret` on home and edges; keep it out of the repository.
- `allowed_origins` set to your game's domain.
- STUN servers in the hub (`ice_servers`, ready by default) and, for players on networks that allow no direct connection, a TURN (`turn`). Test two players on different networks: a phone on mobile data and a computer at home.
- Backups of the database; the `secret` is needed to verify old tokens and loot seeds.
- A staged load test with real devices.

## Hubs that only signal: `edgeOnly`

Idle signalling polls are most of the hub's traffic. Move them to **edge hubs**: small servers with no accounts database, one or more per region, sharing the anchor hub's `secret`. They answer requests only: the one that links with the players and carries for them is [another program](https://github.com/serot-dev/mesh2play/tree/main/packages/edge), and both can be on the same machine.

1. The game logs in to the anchor hub and asks for an **edge ticket** (`POST /v1/edge/ticket`, valid 15 minutes, lists the account's device keys).
2. It signals through the edge hub chosen for the room with `pickEdge` (rendezvous hashing: everyone in a room meets on the same edge).
3. When the ticket expires, the client renews it from the anchor hub automatically.

```ts
import { pickEdge } from '@mesh2play/hub';
const url = pickEdge('eu-room-12', ['https://edge-eu1.mygame.com', 'https://edge-eu2.mygame.com']);
const edge = await game.edge(url);                    // HubClient with auto-renewing ticket
const signaler = new HubSignaler({ hub: edge, room: 'eu-room-12', peer: key });
```

Run an edge hub with PHP (`'edge_only' => true` in `config.php`, SQLite is enough) or Node (`examples/server/edge-hub.ts`). Give each edge the anchor hub's URL (`'home_url'` in PHP, `homeUrl` in Node) and it pulls bans and erased accounts every 10 s (`revocation_poll_seconds`): their tickets stop working there at once instead of when they expire. If the anchor hub is unreachable the edge keeps its last list, and tickets still expire (≤ 15 min, `edge_ticket_ttl`). An edge whose clock is off (a small machine without NTP) signs its requests with the anchor hub's time, read from `/v1/health`, and logs how far off it is; a clock set back does not pause the polls. Set up NTP anyway: ticket expiry is still checked against the edge's own clock.

**An `edgeOnly` hub holds the hub's key.** `secret` signs every session: whoever reads it from that server can come into your hub as any player, staff included. Run one only on a machine as well guarded as the anchor hub's. An [edge hub of `@mesh2play/edge`](https://github.com/serot-dev/mesh2play/tree/main/packages/edge) has a key of its own instead, and losing it gives nobody else's session.

**Signalling rooms on edges.** A signalling room lives on one edge, the same for everyone (`pickEdge(room, edges)`): the game's mesh room `m:<app>` too. Rooms with seats stay on the anchor hub, which signs the seats. Signalling room limits are set on the edges, where the rooms are.

### When it is worth it

It is **optional**: a game works on the anchor hub alone (PHP on shared hosting included). It is for clients that open their own signalling rooms, as above: `joinWorld` signals through the anchor hub.

**What it is for.** Most of a hub's work is signalling: players saying they are there (polls) and the signals that open links. Taking it off the anchor hub lets a cheap PHP hub serve many more players, and a Node edge answers at once (long-poll) instead of at the next poll.

| | Without an edge (anchor hub only) | With a Node edge |
|---|---|---|
| A link that nobody linked to both can signal (the first ones a player opens) | 1 to 2 s through a PHP hub's polls | A few hundred ms |
| Links signalled through another player (87 to 99 % of them, see [Weave](/guide/connection#links-opened-through-the-mesh)) | Unchanged: they do not touch any hub | Unchanged |
| Load on the anchor hub | Every poll of every player (on PHP, ~34 a minute each in a room, ~3 in the open world) | Logins, seats, saves only |
| Players at once, roughly | ~200 in rooms, ~3,000 in an open world, on PHP shared hosting | ~10,000 per small Node edge, several edges side by side |

**What it costs.**
- **A server to run.** A small VPS (about 5 € a month) with Node, TLS and NTP, kept up, sharing the anchor hub's `secret`. One more thing to update and watch.
- **One edge per room.** Everyone in a room meets on the same edge (`pickEdge`): a very big open world (`w:<app>`) lives on one edge, so raise its room limit there (`roomLimits: { 'w:': 5000 }`).
- **Tickets.** Each player asks the anchor hub for a ticket (15 minutes, renewed by itself); bans and erased accounts reach the edges within ~10 s with `homeUrl`.

**When you do not need one.** A game of rooms of a few players, a few hundred players at once, or one whose players link mostly through each other already (most links in a crowd do): the anchor hub is enough, and an edge only adds a server. Add one when the anchor hub's polls are what limits you, or when first links must open faster than PHP's polls allow. For players on networks that block UDP, what helps is an [edge hub](https://github.com/serot-dev/mesh2play/tree/main/packages/edge) or a TURN.

**Long-poll signalling.** The Node hub holds `GET /v1/signal/poll?wait=20` until a signal arrives (up to `signalWaitMaxMs`, 25 s), so WebRTC handshakes do not wait for the next poll and an idle player costs ~3 requests per minute. `HubSignaler` uses it automatically. In PHP it is opt-in (`'signal_wait_max' => 20`) because every waiting poll keeps a PHP worker busy: turn it on only on a VPS or a dedicated edge, not on shared hosting. At most `signal_wait_slots` polls wait at once (default 2; raise it to a few below your PHP-FPM `pm.max_children`); the others are answered at once and their players poll at the normal pace. Before this cap, 300 players waiting on 4 workers left none for logins, saves or `/health`.

Without long-poll (PHP on shared hosting), a player with nothing to do polls every 25 s, and one that sends a signal polls fast at once. A player already in a small room learns that a newcomer is knocking only at its next poll, and a link that is not open in 20 s gives up, so in rooms that people join (lobbies, races) make everyone a greeter: `greeter: true, greeterPoll: 2000` (30 polls a minute while waiting, within the default rate limit). Platform Race does this.

## What a hub takes

Measured with `examples/bench/hub-load.ts` on a 2 vCPU cloud machine (database on the same machine). Sign-ups and logins are the expensive requests on purpose: each one is a bcrypt hash, ~250 ms of one core at cost 12. The Node hub has one thread, so a burst (everyone logging in again after a restart) queues behind it; PHP spreads it over its workers. Sessions last 7 days and renew themselves, so this happens rarely.

| | Idle poll | Cloud save | Receipts, signed one by one | Receipts, aggregated |
|---|---|---|---|---|
| PHP 8.3 + SQLite, 1 process | ~530 req/s | ~285 req/s | ~970 /s | — |
| PHP 8.3 + MariaDB, 4 workers | ~1,060 req/s | ~600 req/s | ~960 /s | ~8,900 /s |
| TypeScript hub on Node 22, 1 process | ~7,000–9,900 req/s | ~6,000–8,900 req/s | ~800 /s | ~13,000 /s |

By those polls, one small PHP server (2 vCPU) holds roughly **20,000 players of an open world, or 1,800 in rooms**; with edge hubs taking the polls, the anchor hub only sees logins, saves and receipts. See [Growing](/guide/scaling) for a full plan.

### On a 5 € hosting or a Raspberry Pi

Game traffic goes between players; the hub only sees logins, saves, receipt batches and signalling polls. With the defaults, an idle player polls every 25 s (2.4 requests per minute; each poll also keeps it present in the room), and greeters poll every 2 to 5 s so newcomers connect within a few seconds: everyone in a small room, about 16 of the computers in a big one (`greets`; the hub says how many are in a room), the others being reached through the mesh. A player of `joinWorld` polls its game's mesh and its scene in one request (`also`), and reads the mesh's presence every 30 s, every 2 minutes in a mesh of more than 50: about 3 requests a minute in a big open world (3.5 on a Node hub's long-poll), 7 before 0.5.

Measured: the PHP hub with SQLite, pinned to **one CPU core**, answers about **600 polls per second** at full load. A cheap host will not let you use a whole core all the time, so budget a quarter of it, about 150 requests per second:

| Who | Requests per minute | Players in 150 req/s |
|---|---|---|
| Idle player | 2.4 | ~3,700 |
| Greeter (a computer) | 12 | — |
| Chat closed, with `ChatInbox` | 0 (the signalling poll carries a mail hint) | — |
| Chat open, with `ChatInbox` (3 s while busy, up to 30 s when quiet) | +2 to +20 | — (a short time per session) |
| Matchmaking, polling every 3 s while searching | +20 | — (a short time per match) |
| `joinWorld` player in a room (a poll every 2 s, so newcomers get in at once) | ~34 | ~260 |
| `joinWorld` player in a big open world (its two rooms in one poll) | ~3 | ~3,000 |
| 2,000 players in one open world, about 16 computers greeting in each room (saves every 5 min, a receipt batch every 5 s for each 50 players) | — | ~125 req/s: nearly all that a cheap host gives |

A Raspberry Pi 4 or 5 should land within a factor of two of one cloud core for this work (not measured here: run `examples/bench/hub-load.ts` against yours). For more, add edge hubs for the polls ([Edge hubs](#hubs-that-only-signal-edgeonly)).

## What each player asks of it

**Nothing new to host.** Carriers run in the players' browsers; the server only has the hub. All of it works with the PHP hub on ordinary shared web hosting. The mesh room holds 1,000 players: a player who finds it full simply plays without the mesh, and `roomLimits: { 'm:': 5000 }` (PHP: `'room_limits' => ['m:' => 5000]`) makes it bigger.

**How many players at once.** Estimated from the hub's measured numbers ([On a 5 € hosting](/guide/scaling#on-a-5-€-hosting-or-a-raspberry-pi)). What a hub pays for is requests:

| A player… | Node hub (long-poll) | PHP hub (no long-poll) |
|---|---|---|
| In a room (waiting or playing) | ~8 requests a minute | ~34 a minute (a poll every 2 s) |
| In the game's mesh room too | +~2 (its presence read every 30 s; its polls go in the room's) | +~2 (the same; +~12 on a computer with a hub from before 0.5) |
| In a big open world, its mesh included | ~3.5 | ~3 |

- **PHP on shared hosting** (about 150 requests a second): roughly **200 players at once in rooms**, or 3,000 in an open world.
- **Node on a small server** (about 5 €, 2 vCPU): roughly **10,000 players at once**.

To get real numbers for your game, run `examples/bench/hub-load.ts` against your hub. Past that, more PHP servers on the same database take more players; a client that does its own signalling can move it to [hubs in `edgeOnly` mode](/guide/scaling#when-it-is-worth-it) (optional: what they are for, and what they cost).

## Measured numbers

**Players.** In a crowd each player links with 40 to 50 others and sends about 200 messages a second, the same with 80 or 1,000 around it ([the open world](/guide/open-world#crowds)). A computer keeps more neighbours and carries for others; a phone is carried.

**Shared things.** A world boss with 1,000 players packed round it: its committee's leader, the root of its trees, received 115 of their messages a second; when it crashed, the whole crowd showed the next leader's state 2.8 s later, every hit counted once ([details](/guide/open-world#followed-by-a-crowd-a-world-boss)).

**Hub** ([details](/guide/scaling#what-a-hub-takes)):

| | Idle polls | Receipts (aggregated) |
|---|---|---|
| PHP + MariaDB, small 2 vCPU server | ~1,060 req/s | ~8,900 /s |
| Node edge/reference hub, 1 process | ~7,000–9,900 req/s | ~13,000 /s |

## A plan for one million concurrent players

Assumptions: an idle player polls two rooms on its edge every 25 s (its game's mesh and its scene) and reads the mesh's presence every 2 minutes (~0.11 req/s, the two rooms usually on different edges; polling keeps it present), and about 16 computers greet in each room (every 2 to 5 s); an active player produces ~1 receipt per minute (~17,000 receipts/s in total); each player saves every few minutes. The players are in rooms or spread over [worlds](/guide/rooms) of a few thousand: the room of one world lives on one edge.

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
3. **NAT traversal.** A share of players cannot connect directly. [Weave](/guide/connection) has other players, or the hub, carry them; a TURN over TLS is the last resort for networks that block UDP ([STUN and TURN](/guide/turn#what-each-one-does-and-how-to-set-it)).
4. **Browser limits.** Each browser keeps tens of WebRTC connections at most; in a crowd a player keeps 40 to 50, within limits.
5. **Ban propagation to edges.** Edges with `home_url` / `homeUrl` pull bans and erasures every 10 s and refuse those tickets at once; without it, tickets still expire (15 min by default).

## What stays hard

- **Trust bootstrapping.** With few honest players, committees are weak; a shared thing with fewer members than its importance asks for is `provisional` ([few players](/guide/offline)) instead of pretending.
- **External audit.** Cryptography uses audited libraries (@noble, libsodium) and the VRF matches RFC 9381 test vectors, but the protocol as a whole has not had an independent security audit yet. Do one before real money is involved.
- **Real-world load test.** The numbers above come from benchmarks and simulations on one machine. Before launch, run a staged test with real devices and networks.
- **Operations.** Moderation (flags, bans), backups and monitoring are your job; the hub gives you the endpoints, not the team.

## If something fails, and what next

- `rate_limited` for honest people: many share one address; raise `ratePerMinute`, and set `trustedIpHeaders` if there is a proxy in front.
- Next: [security](/guide/security).
