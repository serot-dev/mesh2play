---
description: "Why Mesh2Play: online multiplayer games at the cost of a website, cheat-proof economies and everything around the game included, compared with client-server, Nakama, Colyseus and Photon."
---
# Why Mesh2Play

Mesh2Play mixes two models. The game runs between the players, as in P2P. What has value (accounts, gold, items, progress, rankings) is checked by more than one machine and kept by a small server, as in client-server. This page says what that gains and what it costs, without promises.

## In 30 seconds

- **An online game on any low-cost web hosting.** The players run the game between them over [Anchored Mesh](/guide/anchored-mesh); a small anchor hub (PHP on any web hosting, or Node) keeps what matters. About 1,000–1,500 players online on an entry-level plan, thousands on a slightly bigger one.
- **Cheating on value is caught without your own servers.** Tribunals drawn in private sign what players earn, a sample is audited, and offline play is checked for replays — while honest players are never flagged for clearing their browser or playing on two devices.
- **Everything around the game is in the box.** Accounts, characters, friends, guilds, parties, chat, voice, matchmaking, inventory, trades with escrow, an auction house with categories, a real-money store, leaderboards, a world that stays.
- **Any genre.** Kahoot-style quizzes, card and board games, racing, fighting, sports and shooters (rollback or lag compensation), co-op, survival, building and crafting, block worlds, MMOs with rooms and dungeons, and thousands of players around one boss.
- **Easy to run.** A browser update is an upload: nobody downloads anything. The PHP hub updates by copying files, with no restart. Staff roles (admin, GM, moderator, tester…), maintenance with a message and an allow-list, notices for everyone, mutes, kicks, temporary bans and a staff log are built in. See [Running the game](/guide/operations).
- **Nobody can switch it off.** MIT licence, your hosting, your database; a match keeps running even when the hub is down.

## In one table

| | Classic client-server | Classic P2P library | Mesh2Play |
|---|---|---|---|
| Who runs the game | Your servers | One player (the host) | The players of each zone, checking each other |
| Monthly cost for ~1,500 players online | ~100–300 € (dedicated) to over 1,000 € (big cloud, with traffic) | Almost 0 € | ~5 € (one small hub) |
| Latency | Player → server → player | Direct between players | Direct between players in the same zone |
| Cheating on value (gold, items, ranking) | Hard: the server decides | Easy: the host decides | Hard: tribunals sign receipts, random audits |
| Cheating in real time (aim, speed) | Hardest to cheat | Easy | Peers validate inputs and detect desyncs; weaker than a server that decides every shot |
| The host leaves or is attacked | — (the server stays) | The match ends or stalls | A standby takes over in about 0.5 s |
| Accounts, friends, guilds, chat, store | Built or bought apart | Not included | Included (two hubs, one API) |
| Persistent world | Yes | No | Yes (saves, shared data, receipts) |
| Players' IP addresses | Hidden | Visible to everyone | Seen only by the zone; hosts rotate; attackers are traced. Fully hidden only with TURN |
| Thousands in one spot | Yes, with big servers | No | Yes: one host per 60 players in the spot (crowd shards); 3,150 around one boss measured in simulation |
| Without any server | No | Yes | Yes (offline, or a code/QR between two players) |
| Operations | A team, 24/7 | Nothing | One small server, or a Raspberry Pi |

## Cost, in one chart

<Shot src="/frames/costs.png" alt="Monthly cost for 1,500, 5,000 and 10,000 players online: classic on a big cloud, classic on dedicated machines, and Mesh2Play">

**What you see:** the estimated monthly cost of running an online game for 1,500, 5,000 and 10,000 players connected at once, in three ways.

**Legend:** red, a classic server on a big cloud (AWS, Google Cloud…); orange, a classic server on rented dedicated machines; green, Mesh2Play, where you only pay for the hub. The scale is logarithmic: each line is ten times the one below.

**Notice:** the green bars stay one or two orders of magnitude lower, because the simulation and its traffic run on the players' devices.

</Shot>

Estimates, not invoices: the assumptions (players per server, prices after the June 2026 increases, traffic per player) are in `examples/compare/costs.ts`, so you can change them and redraw. The gap comes from where the work runs: a classic server pays for the simulation of every player and the traffic it sends them; here both stay with the players, and the hub keeps accounts, saves and the economy.

## Scorecard

Five dots is the best of the three. Our own judgement, explained in the sections below.

| | Classic client-server | Classic P2P library | Mesh2Play |
|---|---|---|---|
| Cost | ●○○○○ | ●●●●● | ●●●●● |
| Latency between nearby players | ●●●○○ | ●●●●● | ●●●●● |
| Cheating on gold, items, rankings | ●●●●● | ●○○○○ | ●●●●○ |
| Cheating in real time (aim, speed) | ●●●●● | ●○○○○ | ●●●○○ |
| The host or server fails | ●●●●○ | ●○○○○ | ●●●●○ |
| Thousands in one spot | ●●●●● | ●○○○○ | ●●●●○ |
| Accounts, social, store, economy included | ●●●○○ | ●○○○○ | ●●●●● |
| Players' IP addresses | ●●●●● | ●○○○○ | ●●●○○ (●●●●● with TURN) |
| Work to run it | ●●○○○ | ●●●●● | ●●●●○ |
| Proven at large scale | ●●●●● | ●●●○○ | ●●○○○ |

Where it loses, it loses by one or two dots; where it wins, it wins by a lot (cost is two orders of magnitude).

## Against client-server and the tools you are probably comparing

What each one gives you out of the box, as published by their makers (November 2026). "—" means you build it or add another product. Against classic client-server, Mesh2Play gives up only the last step of real-time anti-cheat (a server that decides every shot) and wins on cost, operations, offline play and what comes in the box.

| | Mesh2Play | Classic client-server | Nakama (+ Hiro) | Colyseus | Photon Fusion / Quantum | PlayFab | SpacetimeDB | Trystero |
|---|---|---|---|---|---|---|---|---|
| What it is | P2P game library + small hub | your own dedicated servers | game backend server | authoritative room server | hosted netcode | hosted backend services | database that runs your server logic | serverless WebRTC rooms |
| Licence | MIT | whatever you build or buy | Apache 2.0 (Hiro: paid licence) | MIT | proprietary | proprietary | own licence, hosted or self-run | MIT |
| Runs on €5 PHP hosting or a Raspberry Pi | yes | — | — | — | — (their cloud) | — (their cloud) | — | no server at all |
| Who runs the game | the players, checked by tribunals | your servers | your server | your server | their cloud | — (no netcode) | the database | the players, unchecked |
| Rollback netcode | yes (`Netplay`) | you build it | — | — | yes (Quantum) | — | — | — |
| Anti-cheat without your own servers | tribunals, signed receipts, audits | — (strongest anti-cheat, but it needs the servers) | — | — | — | — | — | — |
| Accounts, friends, guilds, parties, chat | yes | built or bought apart | yes | — | chat as a separate product | yes | — | — |
| Inventory, trades with escrow, auctions, markets per zone, premium currency rules | yes | built or bought apart | with Hiro | — | — | inventory, catalog and stores | — | — |
| Staff roles, maintenance mode, notices, temporary bans | yes | built apart | some (admin console) | — | — | some (Game Manager) | — | — |
| Shop with categories and filters | yes | built or bought apart | with Hiro | — | — | yes (catalog search) | — | — |
| Offline play with replay detection | yes | — (rarely offline) | — | — | — | — | — | — |
| Thousands in one spot | crowd shards (simulated) | yes, with big servers | your servers | your servers | their cloud | — | the database | — |
| What 1,000–2,000 players online cost | ~€5–20 a month | ~€100–300 (dedicated) to over €1,000 (cloud) a month | your servers | your servers | $250–500 a month | usage-based | usage-based | €0 (no services) |

### Nobody can switch it off

In 2026 two game-server providers closed within weeks of each other: Unity stopped running Multiplay hosting on 31 March, and Hathora shut its game hosting on 5 May after being bought by an AI company; at least one released game, Stormgate, lost its online modes. Mesh2Play has no service of ours in the middle: the library is MIT, the hub is your PHP or Node server on any host, and a running match keeps going even if the hub is down. If you move hosts, you copy a folder and a database.

### Where the others are ahead

- **Engine SDKs and consoles.** Nakama and Photon ship mature plugins for Unity, Unreal and Godot and console support; Mesh2Play's native core is younger.
- **LiveOps tools.** Hiro, Satori and PlayFab bring dashboards, A/B tests, personalisation and scheduled events; Mesh2Play has an admin API, not a console.
- **Time in production.** They run games with millions of players; Mesh2Play's large-scale numbers are measured on one machine or simulated.

## Your game, your mechanics

Mesh2Play does not decide what your game is. Every package works on its own, so you take only what you need, and new mechanics are your code plus existing pieces — never a fork.

| You write | Mesh2Play does |
|---|---|
| The rules: movement, combat, spells, crafting recipes, AI, quests | Runs them in step on every machine, hides latency, rewinds and re-simulates |
| What can be earned and traded (your tribunal rules) | Draws judges, signs receipts, audits, keeps the ledger |
| Your items, their `attrs`, your catalog | Inventory, escrow, market, shop, store, with no double spending |
| Your own endpoints and hooks, if you need them | Accounts, sessions, limits, rooms, matchmaking, chat, voice |

Writing the game is close to writing it offline: a deterministic `step(state, inputs)` and a draw function. Changing a built-in behaviour means passing your own function or option (rules, scoring, limits, transports, stores), not editing the library. Every extension point is in [Adding new mechanics](/guide/extending).

## Where it beats client-server

- **Cost.** A classic server pays for the simulation of every player, usually its biggest bill, and the traffic it sends them. Here both are spread over the players; the hub only introduces them and keeps what matters. See [Scaling](/guide/scaling).
- **Latency in the same zone.** Players near each other talk directly, without a trip to a far data centre.
- **No single point of failure for play.** If the hub is down, matches already running go on; a host that falls is replaced in about half a second.
- **Everything around the game is there.** Accounts, characters, friends, guilds, parties, chat, matchmaking, store, an economy that cannot be faked, a world that stays: a small studio does not have to build or rent them.

## Where client-server still wins

- **Very dense single shards, beyond a few thousand.** Crowd shards give a spot one host per 60 players: 3,150 around one boss keep every host under a home upload (simulated, with real packet sizes). Each host still hears the whole crowd, so past about 4,000 in one spot a classic cluster of big servers (EVE Online style) is still ahead.

<Shot src="/frames/crowd-chart.png" alt="Upload of the busiest host as 3,150 players gather around one boss and leave">

**What you see:** 90 seconds of a simulated event: players gather around one boss (up to 3,150) and then leave.

**Legend:** blue area, players in the spot; red, what a single host serving the whole crowd would have to upload (it goes off the chart, up to 8 MB/s); green, the busiest host with crowd shards; dashed grey, a typical home upload (4 Mbit/s).

**Notice:** the green line never crosses the dashed one: no player's connection is overloaded, even at the peak.

</Shot>
- **Every player connects, always.** Players connecting to each other need a STUN server (free, handed out by the hub) and, on networks that allow no direct connection (some home routers and mobile operators among them), a relay: a neighbour in the player mesh, other players through [Weave Relays](/guide/weave) (being built), or a TURN (its bandwidth costs money). With a server, everyone just connects to it ([STUN and TURN](/guide/hub#connecting-players-over-the-internet-stun-and-turn)).
- **Competitive anti-cheat.** In a ranked shooter, a server that decides every shot is harder to fool than peers checking each other.
- **A world that lives with nobody online.** NPCs or an economy that keep running with no player connected need something always on.
- **Proven at scale.** Big games have years in production, operations teams and DDoS protection. Mesh2Play's numbers beyond one machine are estimates, and the protocol has not had an independent security audit yet ([what stays hard](/guide/scaling#what-stays-hard)).

## What it adds to other P2P libraries

Most P2P libraries solve one piece: connecting two browsers (WebRTC wrappers), or keeping a match in step (rollback netcode). Mesh2Play adds:

- **Trust without a server:** tribunals drawn in private (VRF), signed receipts, audits, disputes. Value comes from receipts, never from one player's word.
- **Worlds, not only matches:** sectors that hand players over at borders, area of interest, 3D and voxels.
- **Host failover** in about 0.5 s, and resync of a screen that drifted.
- **Protection of hosts' addresses at no cost:** few learn them, hosts rotate, attackers are traced ([Security](/guide/security#players-ip-addresses-at-no-cost)).
- **A hub that keeps the rest:** accounts, characters, social, chat, matchmaking, store and economy. The same API in Node and PHP, kept identical by a conformance suite and differential tests.

## What you can build with it

| Kind | Examples | Start with |
|---|---|---|
| MMO RPG | A persistent world with quests, loot and guilds | [Sectors](/guide/sectors), [Economy](/recipes/economy), [Characters](/recipes/characters), [Mounts, pets and skills](/recipes/companions), [Items, effects, crafting, quests and PvP](/recipes/gameplay) |
| Casual games with rooms | Party games, cards, board games with friends | [Rooms with friends](/recipes/rooms) |
| MMO with rooms | An open world plus instanced dungeons, arenas and matches, one economy for all | [Sectors](/guide/sectors), [Rooms with friends](/recipes/rooms), [Matchmaking](/recipes/matchmaking) |
| Shooters | FPS / TPS matches, battle royale | [Online as easy as local](/recipes/netplay), [lag compensation](/guide/latency#lag-compensation-shooters) |
| Competitive matches | Fighting, racing, sports, arena | [Online as easy as local](/recipes/netplay), [Matchmaking](/recipes/matchmaking) |
| Quiz and party games | Kahoot-style trivia, drawing games | [Rooms with friends](/recipes/rooms), [Chat](/recipes/chat) |
| Co-op, survival and crafting | Raids, dungeons, Minecraft-like building, crafting with [`transact`](/guide/extending) | [A persistent shared world](/recipes/shared-world), [3D](/guide/3d) |
| Platformers with worlds | Several worlds or servers to pick | [Worlds and server picker](/recipes/worlds) |
| Beyond games | Shared whiteboards, virtual events, classroom simulations, anything several people edit at once | [Mesh network](/guide/mesh-network), [Voice](/recipes/voice) |

Not sure which pieces you need? See [Which pieces for which game](/guide/game-types).
