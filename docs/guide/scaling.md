---
description: "Grow with Mesh2Play from ordinary hosting to a million people: what limits each step, measured numbers and what to add."
---
# Growing

A critical look at where Mesh2Play's limits are, with measured numbers rather than promises. Short version: **tens of thousands of players at once on one Node hub is measured (simulated players, real HTTP); a million would need about a hundred edge hubs and 250 cores for the hub and its database** (calculated) — the library does not change, the deployment does.

<Drawing name="scale" />

## How many players

| Where | How many | What sets it |
|---|---|---|
| A room where everyone links with everyone | up to 16 | Each player sends its state to all the others |
| A bigger room (a battle royale), by areas | the `max` of its type, up to 10,000 | The hub's `roomTypes`; crowded together, as the next row |
| One spot, all crowded together | 2,000 measured (simulated) | The players' own devices: more hubs change nothing here |
| One open world | 1,000 as it comes, a few thousand with `roomLimits` | Its room's list lives on the anchor hub, however many edge hubs its players are linked with |
| The whole game, one hub | On shared PHP hosting, ~120 in rooms or ~900 in open worlds; on a Node hub, ~6,000 in rooms or ~20,000 in open worlds; more with [edge hubs](#edge-hubs) | [What each player asks of the hub](#how-many-players-one-hub-holds) |
| The whole game, more servers | a million by the plan below (calculated, not measured) | Edge hubs side by side, PHP servers on one database, and players spread over rooms and [worlds](/guide/rooms) |

More PHP servers on the same database, or more [edge hubs](#edge-hubs), let more people play the game at once. Two anchor hubs with a database each are two separate games: accounts, friends and leaderboards are not shared.

## Where the load goes

| Work | Who pays | How it scales |
|---|---|---|
| Real-time simulation (movement, combat, AI) | Each player its own things; a committee of a few for each shared thing | Grows **with** the players: each one pays for itself |
| Game traffic (inputs, deltas) | Player-to-player (WebRTC) | Per player, with those near it: independent of total players |
| Something many follow (a boss, a scoreboard) | Two trees from its root | A few messages per player, tens a second at the root |
| Signalling (idle polls, handshakes) | The anchor hub, or edge hubs that ask it for all their players at once | Add edge hubs as you grow |
| Accounts, saves, receipts | Anchor hub + database | Stateless PHP behind a load balancer; receipts aggregated |
| Assets (sprites, audio, maps) | CDN | Content-addressed, cached forever |

## Step by step

Every step keeps the same code and the same API.

### Step 1 — one shared hosting account (up to ~900 players at once)

- Upload `hub-php/` to `api.mygame.com`, run the installer, use MySQL.
- Host the game's static files on the same account or any static host.
- Put Cloudflare (free plan) in front and set `trusted_ip_headers => ['CF-Connecting-IP']`.
- STUN for the players comes ready in `config.php` (free public servers). A TURN needs UDP, so it goes on a small VPS when you want one ([STUN and TURN](/guide/turn#what-each-one-does-and-how-to-set-it)).

### Step 2 — a VPS (up to ~20,000)

- A Node hub, up to ~20,000 players at once in open worlds or ~6,000 in rooms; or PHP, about 3,000 or 450 for each core.
- PHP: PHP-FPM with 8–16 workers, MariaDB or PostgreSQL on the same machine or a managed database.
- Install APCu (rate limiting in memory).
- Serve assets from a CDN with `buildManifest` (immutable, content-addressed files).

### Step 3 — edge hubs per region (hundreds of thousands)

Start an [edge hub](https://github.com/serot-dev/mesh2play/tree/main/packages/edge#run-it) near your players, on any cheap VPS with no database, and list it in the anchor hub's `edges`. The game does not change: `joinWorld` finds the nearest one and uses it. More in [Edge hubs](#edge-hubs).

### Step 4 — a million players

- Anchor hub servers (PHP) behind a load balancer; they are stateless. With the database, about 250 cores in all.
- A managed MySQL/PostgreSQL with replicas, or distributed SQL (TiDB, Vitess/PlanetScale, CockroachDB).
- Edge hubs across regions, ~10,000 players each.
- Your judges send receipts in batches (`ReceiptBatcher`): ~17,000 receipts/s fit in a few hub servers.

### Checklist before launch

- The hub's `secret` and each edge hub's kept out of the repository. They are different, and no edge hub needs the hub's.
- `allowed_origins` set to your game's domain.
- STUN servers in the hub (`ice_servers`, ready by default) and, for players on networks that allow no direct connection, a TURN (`turn`). Test two players on different networks: a phone on mobile data and a computer at home.
- Backups of the database; the `secret` is needed to verify old tokens and loot seeds.
- A staged load test with real devices.

## Edge hubs

An [edge hub](https://github.com/serot-dev/mesh2play/tree/main/packages/edge) is **optional**: a small server of yours, with no database, near the players. A game works on the anchor hub alone (PHP on shared hosting included). With one, each player keeps a link with it, and it does two jobs:

- **It links with the players**: introduces them to each other in a moment, and carries for those that cannot link.
- **It asks the anchor hub for all of them at once**: who is in each room, and the signals that open links. What was a request of each player every few seconds is a few requests a second in all.

The anchor hub is still the one that knows who is in each room. So the players of one room, or of one open world, can be on different edge hubs, or on none, and find each other all the same. If an edge hub goes, its players go to the next one, or ask the anchor hub themselves.

### When it is worth it

Measured with `examples/bench/edge-world.ts`: 2,000 players in one open world, sending 200 signals a second to each other (a Node hub, all on one machine).

| | Without edge hubs | With four |
|---|---|---|
| Requests the anchor hub gets | 718 a second | 22 a second |
| The anchor hub's work | 49 % of a core | 8 % |
| The edge hubs' work, all four | — | 15 % of a core |
| A signal arrives | half in 13 ms, 99 % in 37 ms | half in 183 ms, 99 % in 574 ms |

On a PHP hub they help rooms most: with their polls gone, 1,000 players in rooms take about 0.25 cores instead of 2.2 ([measured](#how-many-players-one-hub-holds)). In an open world they take about the same with edge hubs or without: what is left is keeping who is there, saves and receipts.

**What it costs.**
- **A server to run.** A small VPS (about 5 € a month) with Node and HTTPS. One more thing to update and watch.
- **Signals between edge hubs are slower than on a Node hub**, as the table shows: they travel together, two or three times a second. Two players on the same edge hub get theirs at once, and on a PHP hub without long-poll it is still faster than waiting for the next poll.
- **A key to keep.** An edge hub has its own, never the hub's `secret`. Whoever steals it cannot come in as a player, read their signals or change them, but can vouch for what things give: [take it out of `edges`](https://github.com/serot-dev/mesh2play/tree/main/packages/edge#so-that-it-watches-what-things-give).

**When you do not need one.** A game of rooms of a few players, or a few hundred players at once, all on networks that let UDP through. Add one when the anchor hub's polls are what limits you, or when some of your players cannot link.

**Long-poll signalling.** The Node hub holds `GET /v1/signal/poll?wait=20` until a signal arrives (up to `signalWaitMaxMs`, 25 s), so WebRTC handshakes do not wait for the next poll and an idle player costs ~3 requests per minute. `HubSignaler` uses it automatically. In PHP it is opt-in (`'signal_wait_max' => 20`) because every waiting poll keeps a PHP worker busy: turn it on only on a VPS, not on shared hosting. At most `signal_wait_slots` polls wait at once (default 2; raise it to a few below your PHP-FPM `pm.max_children`); the others are answered at once and their players poll at the normal pace. Before this cap, 300 players waiting on 4 workers left none for logins, saves or `/health`.

Without long-poll (PHP on shared hosting), a player with nothing to do polls every 25 s, and one that sends a signal polls fast at once. A player already in a small room learns that a newcomer is knocking only at its next poll, and a link that is not open in 20 s gives up, so in rooms that people join (lobbies, races) make everyone a greeter: `greeter: true, greeterPoll: 2000` (30 polls a minute while waiting, within the default rate limit). Platform Race does this.

## What a hub takes

Measured with `examples/bench/hub-load.ts` on a 2 vCPU cloud machine (database on the same machine). Sign-ups and logins are the expensive requests on purpose: each one is a bcrypt hash, ~250 ms of one core at cost 12. The Node hub has one thread, so a burst (everyone logging in again after a restart) queues behind it; PHP spreads it over its workers. Sessions last 7 days and renew themselves, so this happens rarely.

| | Idle poll | Cloud save | Receipts, signed one by one | Receipts, aggregated |
|---|---|---|---|---|
| PHP 8.3 + SQLite, 1 process | ~530 req/s | ~285 req/s | ~970 /s | — |
| PHP 8.3 + MariaDB, 4 workers | ~1,060 req/s | ~600 req/s | ~960 /s | ~8,900 /s |
| TypeScript hub on Node 22, 1 process | ~7,000–9,900 req/s | ~6,000–8,900 req/s | ~800 /s | ~13,000 /s |

Those are single requests, one kind at a time. What whole players take, all their requests together, is next.

### How many players one hub holds

Measured with `examples/bench/hub-players.ts`, over real HTTP: each simulated player asks what a `joinWorld` player asks. It polls, reads who is there, renews its seat in a room, saves every 5 minutes and earns a receipt a minute, and it comes in anew every 20 minutes. On a cloud machine at 2.1 GHz:

| Hub | Players | Work of the hub | A short request, 99 % |
|---|---|---|---|
| Node, one open world | 10,000 | 41 % of a core | in 13 ms |
| Node, one open world | 18,000 | 69 % of a core, 950 MB | in 9 ms |
| Node, rooms of 8 | 5,000 | 73 % of a core | in 16 ms |
| Node, rooms of 8 | 8,000 | 94 %: full | in 216 ms |
| Node, 8 edge hubs | 40,000 | 48 % of a core | in 9 ms |
| PHP + MariaDB, one open world | 3,000 | 1 core, the database included | in 13 ms |
| PHP + MariaDB, one open world | 6,000 | 1.7 cores | in 268 ms |
| PHP + MariaDB, rooms of 8 | 800 | 1.8 cores | in 23 ms |
| PHP + MariaDB, 8 edge hubs | 6,000 | 1.5 cores | in 442 ms |

(The machine did other work meanwhile, which may make the waits longer. The edge hubs are simulated too: what they ask of the hub is real, their players' links are not there. Past 18,000 without them, this machine did not allow the Node hub more open connections.)

- **A Node hub uses one core**, whatever the machine has. It keeps everything in memory, and its state is written as one text: 0.9 s for 100,000 accounts with 2 KB saves, during which it answers nobody, and past about 200,000 such accounts the text no longer fits in Node (calculated). Count your registered accounts too, not only those playing: for many, use the PHP hub.
- **A sign-in with a password takes 0.35 s of that core** (bcrypt at cost 12): about three a second. Sessions last 7 days, so it shows only when everybody signs in at once. Guests take a few milliseconds.
- **A PHP hub grows with its cores**, and with more servers on the same database: for each 1,000 players, about 0.3 cores in open worlds and 2.2 in rooms, or 0.25 in either with edge hubs.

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
| `joinWorld` player in a room (a poll every 2 s, so newcomers get in at once) | ~34 | ~260, by its polls alone |
| `joinWorld` player in a big open world (its two rooms in one poll) | ~3 | ~3,000, by its polls alone |
| 2,000 players in one open world, about 16 computers greeting in each room (saves every 5 min, a receipt batch every 5 s for each 50 players) | — | ~125 req/s: nearly all that a cheap host gives |

A Raspberry Pi 4 or 5 should land within a factor of two of one cloud core for this work (not measured here: run `examples/bench/hub-load.ts` against yours). For more, add edge hubs for the polls ([Edge hubs](#edge-hubs)).

## What each player asks of it

**Nothing new to host.** Carriers run in the players' browsers; the server only has the hub. All of it works with the PHP hub on ordinary shared web hosting. The mesh room holds 1,000 players: a player who finds it full simply plays without the mesh, and `roomLimits: { 'm:': 5000 }` (PHP: `'room_limits' => ['m:' => 5000]`) makes it bigger.

**How many players at once.** What a hub pays for is requests:

| A player… | Node hub (long-poll) | PHP hub (no long-poll) |
|---|---|---|
| In a room (waiting or playing) | ~8 requests a minute | ~34 a minute (a poll every 2 s) |
| In the game's mesh room too | +~2 (its presence read every 30 s; its polls go in the room's) | +~2 (the same; +~12 on a computer with a hub from before 0.5) |
| In a big open world, its mesh included | ~3.5 | ~3 |

- **PHP on shared hosting** (a quarter of a core): roughly **120 players at once in rooms**, or 900 in an open world (about 1,000 in either with edge hubs).
- **Node on a small server** (about 5 €, 2 vCPU): roughly **6,000 players at once in rooms**, or 20,000 in open worlds.

Both from [what was measured](#how-many-players-one-hub-holds), with saves, receipts and newcomers. To get real numbers for your game, run `examples/bench/hub-players.ts` against a hub of yours made for it. Past that, add [edge hubs](#edge-hubs) (optional: what they are for, and what they cost), and more PHP servers on the same database.

## Measured numbers

**Players.** In a crowd each player links with 40 to 50 others and sends about 200 messages a second, the same with 80 or 1,000 around it ([the open world](/guide/open-world#crowds)). A computer keeps more neighbours and carries for others; a phone is carried.

**Shared things.** A world boss with 1,000 players packed round it: its committee's leader, the root of its trees, received 115 of their messages a second; when it crashed, the whole crowd showed the next leader's state 2.8 s later, every hit counted once ([details](/guide/open-world#followed-by-a-crowd-a-world-boss)). With 2,000 (version 0.6), 110 messages a second, the next leader's state 1.6 s later, and again every hit counted once ([details](/guide/open-world#followed-by-a-crowd-a-world-boss)).

**Hub** ([details](/guide/scaling#what-a-hub-takes)):

| | Idle polls | Receipts (aggregated) |
|---|---|---|
| PHP + MariaDB, small 2 vCPU server | ~1,060 req/s | ~8,900 /s |
| Node hub, 1 process | ~7,000–9,900 req/s | ~13,000 /s |

## A plan for one million concurrent players

Assumptions: each player is in two rooms (its game's mesh and its scene), and its edge hub tells the anchor hub so every 35 s; an active player produces ~1 receipt per minute (~17,000 receipts/s in total); each player saves every few minutes. The players are in rooms or spread over [worlds](/guide/rooms) of a few thousand.

| Piece | Load | What to run |
|---|---|---|
| Edge hubs | 1,000,000 links; ~57,000 players and rooms told to the anchor hub a second | ~100 processes of 10,000 players each (`maxLinks`; measured with 2,000) |
| Anchor hub (accounts, presence, saves, receipts) | those, ~17,000 receipts/s aggregated and ~5,000 req/s saves/logins | ~90 PHP cores behind a load balancer (and ~160 for the database), from 0.25 cores for each 1,000 players |
| Database | ~57,000 small presence writes/s and a few thousand others | Managed MySQL/PostgreSQL with replicas, or distributed SQL (TiDB, Vitess/PlanetScale, CockroachDB) |
| Assets | launch-day downloads | CDN with `immutable` caching |
| Simulation | all game logic | the players' own machines |

All pieces exist and are tested today: stateless anchor hubs, edge hubs, receipt batches and `ReceiptBatcher`; not all together at that size. The PHP hub uses only standard SQL with upserts, and passes the conformance suite on MariaDB, PostgreSQL and SQLite.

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
5. **Bans on edge hubs.** The anchor hub checks every player each time its edge hub asks for it, so a ban counts there within 35 s, and the edge hub closes its link in seconds.

## What stays hard

- **Trust bootstrapping.** With few honest players, committees are weak; a shared thing with fewer members than its importance asks for is `provisional` ([few players](/guide/offline)) instead of pretending.
- **External audit.** Cryptography uses audited libraries (@noble, libsodium) and the VRF matches RFC 9381 test vectors, but the protocol as a whole has not had an independent security audit yet. Do one before real money is involved.
- **Real-world load test.** The numbers above come from benchmarks and simulations on one machine. Before launch, run a staged test with real devices and networks.
- **Operations.** Moderation (flags, bans), backups and monitoring are your job; the hub gives you the endpoints, not the team.

## If something fails, and what next

- `rate_limited` for honest people: many share one address; raise `ratePerMinute`, and set `trustedIpHeaders` if there is a proxy in front.
- Next: [security](/guide/security).
