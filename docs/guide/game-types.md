---
description: "Which Mesh2Play pieces to use for each kind of game: fighting, racing, sports, shooters, battle royale, ARPG, MMO, survival, card and board games, quizzes and collaborative apps."
---
# Which pieces for which game

Mesh2Play is a box of independent pieces. Pick the ones your game needs; everything else stays out of your bundle.

| Game | Netcode | Trust | Economy & services |
|---|---|---|---|
| Fighting, party (2–8 players) | [`Netplay`](/recipes/netplay) over `PeerLinks` | each player only controls their inputs; results as receipts | leaderboards, store |
| Racing (karts, cars, bikes) | `Netplay` up to ~8; bigger grids: a host-authoritative room with `Replicator` and interpolation | checkpoints crossed in order as receipts; time trials replayed from inputs; each racer's kart checked with `checkLoadout` | leaderboards, [matchmaking](/recipes/matchmaking), lap-time boards (`lowerIsBetter`), cars and parts as items ([a kart racer](/recipes/gameplay#example-a-kart-racer)), [store](/recipes/store) |
| Sports (football, basketball, 5v5 to 11v11) | `Netplay` for small teams; a host-authoritative room with `Replicator` for big ones | the host decides the ball; score as a receipt | parties, matchmaking by skill, seasons (leaderboards), cosmetics |
| Quiz and trivia (Kahoot style: one host, many players) | [a room with a code](/recipes/rooms); the host sends questions, players send answers | the host scores; answers are only revealed when time is up | room codes and invites, chat, leaderboards, voice |
| Turn-based, cards, board games | messages over `PeerLinks` (reliable lane) | rules validated by every peer; result receipt | ratings, store, cosmetics |
| ARPG / MMO | the [open world](/guide/open-world) (`joinWorld`): each player runs its hero; bosses and doors are [shared things](/guide/open-world#a-thing-kept-by-a-few-a-boss-the-ball-a-door), a world boss [followed by a crowd](/guide/open-world#followed-by-a-crowd-a-world-boss) | committees, auditors, receipts | full economy, drops, guilds, worlds |
| Survival / building / crafting / farming | the open world, or host-authoritative | committees and receipts for valuable actions | [composition](/recipes/composition), market, houses/bases |
| Shooters (FPS / TPS, 2–16 per match) | `Netplay` up to ~8; bigger: a host-authoritative room with `Replicator` and [lag compensation](/guide/latency#lag-compensation-shooters) (`History`) | the host decides hits, capped rewind; kills and results as receipts | matchmaking, parties, loadouts as items, battle pass |
| MMO with rooms (open world + instanced dungeons, arenas, matches) | the open world; each instance is a [room](/recipes/rooms) or a [match](/recipes/matchmaking) on the same links | committees in both, receipts for what has value | one account, one inventory and one ledger across both: loot from a dungeon lands in the same economy |
| Battle royale / arena shooters | a room of up to 100 seats played by areas; the storm as a shared thing ([big matches](/guide/big-matches)) | each player's own state, shots judged by their target, committees | store, battle pass (entitlements), matchmaking |
| Block worlds (voxel sandbox) | the open world on the ground plane, block changes as actions on shared chunks | the committee of a chunk checks them | `VoxelWorld` + [shared data](/recipes/shared-world), player plots, chat, voice |
| Open-world sessions (vehicles, cities) | the open world (fast vehicles: a bigger `sight`) | committees, receipts | matchmaking, parties, properties in shared data, store |
| Co-op RPG (2–8 players) | one host-authoritative room, `Replicator` | the host; receipts for valuable loot | saves, parties, voice |
| Co-op puzzle, sandbox, creative tools | `Netplay` or simple messages | owner-authoritative | contents (shared builds), saves |
| Idle / incremental, async PvP | no real-time netcode | hub-verified receipts, attempt chains | ledger, store, leaderboards |
| Non-game collaboration (whiteboards, editors) | messages + `Replicator` | signed inputs | saves, accounts |

## Ready-made building blocks

| Need | Piece |
|---|---|
| Accounts, Google login, sessions | hub (`register`, `login`, `loginWithGoogle`) |
| Find players, servers, regions | `worlds`, `HubSignaler`, edge hubs |
| Direct connections | `PeerLinks`, `RtcPeer`, `ManualSignaler`; STUN/TURN from the hub (`hub.iceServers()`, [STUN and TURN](/guide/hub#connecting-players-over-the-internet-stun-and-turn)) |
| Deterministic randomness, loot | `Rng`, `seedFrom`, `rollDrops`, sealed loot |
| Inventory, trading, market | `assets`, `offerTrade`, `sell` |
| Houses, bases, vehicle parts, upgrades | `setContents`, `modify` receipts |
| Real-money products, memberships | store, entitlements |
| Leaderboards, friends, guilds | hub social endpoints |
| Chat, messages to friends and guilds | `Chat` over `PeerLinks`, `sendMessage` ([Chat](/recipes/chat)) |
| Voice | `VoiceChat` ([Voice](/recipes/voice)) |
| Parties | `createParty`, `findMatch(…, { party: true })` ([Matchmaking](/recipes/matchmaking#parties)) |
| 3D: height, rotations, engines | `AOIGrid({ layerHeight })`, `InterpolationBuffer` with z, `lerpAngle` ([3D games](/guide/3d)) |
| Persistent shared world, blocks | `sharedPut` / `sharedList`, `VoxelWorld` ([A persistent shared world](/recipes/shared-world)) |
| Matchmaking | `findMatch` / `matchStatus` ([Matchmaking](/recipes/matchmaking)) |
| Rooms and invites | `HubSignaler` with a room code, `invite` / `invites` ([Rooms with friends](/recipes/rooms)) |
| Offline / solo play | attempt chains, sealed loot ([Few players, solo & offline](/guide/offline)) |
| Inventory, equipment (rings, two-handed), status effects, crafting | `Inventory`, `equipFromInventory`, `EffectBook`, `craft` ([Gameplay](/recipes/gameplay)) |
| Staff roles, maintenance, notices, moderation, updates | hub admin routes, `onStatus`, `needsUpdate` ([Running the game](/guide/operations)) |
| Quests, world events, consumables, passive skills, damage types | `QuestBook`, `EventCalendar`, `useItem`, `SkillBook`, `damageType` ([Items, effects, crafting, quests and PvP](/recipes/gameplay)) |
| Safe towns, PvP zones, guild wars, duels | `canHarm` ([PvP zones](/recipes/gameplay#pvp-zones)) |
| Shots that hit what the shooter saw | `History` (lag compensation) |
| Native engines | Rust core with C and C# bindings |

If something you need is missing, the pieces are small enough to compose: most "features" in an online game are a deterministic rule (your code) plus a receipt (Mesh2Play).
