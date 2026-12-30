---
description: "Which Mesh2Play pieces to use for each kind of game, online experience and collaborative app."
---
# Which pieces for what you make

Two questions decide nearly all of it: **how many are together**, and **whose each thing is**. The drawing answers the first; [Kinds of things](/guide/things), the second.

<Drawing name="models" />

## By what you make

`joinWorld` puts the players together; what each thing is (`own`, `shared`, `turns`, `presence`) says who runs it and how it is checked. Everything you do not use stays out of your bundle.

| Game or app | What plays it | What is checked | Around it |
|---|---|---|---|
| Fighting, party (2–8 players) | [`lockstep`](/guide/netplay) in a room: every screen runs the whole match | Each player controls only its inputs; screens compare their state | Leaderboards, store |
| Racing (karts, cars, bikes) | `own` for each racer, in a room; what the track shares (boxes, a shortcut) as `shared`. Up to 8, `lockstep` too | Pushes and items judged by whoever gets them, as the other saw it; karts checked with `checkLoadout` | [Rooms and matchmaking](/guide/rooms), lap-time boards (`lowerIsBetter`), parts as items ([a kart racer](/guide/gameplay#example-a-kart-racer)), [Platform Race](/games/platform-race) |
| Sports (football, basketball, 5v5 to 11v11) | `own` for each player; the ball as `shared`, led by whoever has it (`lead`) | The ball's committee | Parties, matchmaking by skill, seasons, cosmetics |
| Cards, board games, turn-based tactics | [`turns`](/guide/turns); a hand in an `own` thing with `visibleTo` | Each move, with your rules, on several screens | Ratings, store, cosmetics |
| Quiz and trivia (one asks, many answer) | [`turns`](/guide/turns) with everybody's turn at once, and `ctx.spent` for who was quick | Each answer once, in its question's time | [Room codes and invites](/guide/rooms), chat, leaderboards, [voice](/guide/voice) |
| Shooters (2–16 per match) | `own` in a room; shots with `affect`, judged where the target was when the shooter saw it | The target's rules, [fair to both](/guide/open-world#shots-fair-to-both) | Matchmaking, parties, loadouts as items, battle pass |
| Battle royale, arenas of up to 100 | A room of up to 100 seats, played by areas; the storm as `shared` with `crowd` ([big matches](/guide/big-matches)) | The same, and committees for what is shared | Store, battle pass (entitlements), matchmaking |
| ARPG, MMO | [The open world](/guide/open-world): `own` for each hero; bosses, doors and chests as `shared`, a world boss [followed by a crowd](/guide/open-world#followed-by-a-crowd-a-world-boss) | Committees, witnesses for what gives something of value, receipts | Full economy, drops, guilds, worlds |
| MMO with dungeons, arenas and matches | The open world, and each instance a [room](/guide/rooms) on the same links | The same in both | One account, one inventory and one ledger for all of it |
| Survival, building, farming | The open world; what is built as `shared` with `sleep` | Committees and receipts | [Keep and share a space](/guide/shared-world), market, houses and bases |
| Block worlds | The open world on the ground plane; each chunk near the players as `shared` | The chunk's committee | `VoxelWorld` + [shared data](/guide/shared-world), plots, chat, voice |
| Open-world sessions (vehicles, cities) | The open world, with a bigger `sight` for fast vehicles | Committees, receipts | Matchmaking, parties, properties in shared data, store |
| Co-op (2–8 players) | A room: `own` for each hero, the enemies as `shared` | Committees; receipts for valuable loot | Saves, parties, voice |
| Real-time strategy | [`lockstep`](/guide/netplay#strategy-only-the-orders-travel) with orders only | Screens compare their state | Matchmaking, leaderboards |
| Idle, asynchronous | Nothing in real time | Receipts checked by the hub, attempt chains | Ledger, store, leaderboards |
| A virtual room, a museum, a fair | [`own`](/guide/virtual-room) for each avatar; what is on show as `shared`. Above 16 people, by areas | Each change, with your rules | [Voice by distance](/guide/voice), [chat](/guide/chat), [invitations](/guide/rooms) |
| A concert, a talk, a class for many | A [topic](/guide/things#topics-from-one-to-many) from whoever leads it; hands and applause with `add` | Only the root publishes, signed | Countdown (`world.ambient`), rooms, staff roles |
| A document, a map, a plan edited together | [`shared`](/guide/things) for each part, and the hub keeps it ([shared data](/guide/shared-world)) | Each change on what the one before left | Accounts, `presence` for the cursors |
| Boards, votes, meetings, whiteboards | [`shared`, `turns` and `presence`](/guide/board) | Each change, with your rules | Accounts, saves, voice |

## Ready-made building blocks

| Need | Piece |
|---|---|
| Accounts, Google login, sessions | hub (`register`, `login`, `loginWithGoogle`) |
| Find players, servers, regions | `world.rooms`, `worlds`, edge hubs |
| Direct connections | `joinWorld`; on their own, `PeerLinks`, `ManualSignaler`; STUN/TURN from the hub ( [STUN and TURN](/guide/turn#what-each-one-does-and-how-to-set-it)) |
| Deterministic randomness, loot | `Rng`, `seedFrom`, `rollDrops`, sealed loot |
| Inventory, trading, market | `assets`, `offerTrade`, `sell` |
| Houses, bases, vehicle parts, upgrades | `setContents`, `modify` receipts |
| Real-money products, memberships | store, entitlements |
| Leaderboards, friends, guilds | hub social endpoints |
| Chat, messages to friends and guilds | `Chat`, `sendMessage` ([Chat](/guide/chat)) |
| Voice | `VoiceChat` ([Voice](/guide/voice)) |
| Parties | `createParty`, `rooms.match({ …, party: true })` ([Matchmaking](/guide/rooms#parties)) |
| 3D: height, rotations, engines | `AOIGrid({ layerHeight })`, `InterpolationBuffer` with z, `lerpAngle` ([3D and engines](/guide/3d)) |
| Persistent shared world, blocks | `sharedPut` / `sharedList`, `VoxelWorld` ([Keep and share a space](/guide/shared-world)) |
| Matchmaking | `world.rooms.match` ([Rooms and matchmaking](/guide/rooms)) |
| Rooms and invites | `world.rooms`, `invite` / `invites` ([Rooms and matchmaking](/guide/rooms)) |
| Offline / solo play | attempt chains, sealed loot ([Offline, and with few people](/guide/offline)) |
| Inventory, equipment (rings, two-handed), status effects, crafting | `Inventory`, `equipFromInventory`, `EffectBook`, `craft` ([Items, quests, events and crafting](/guide/gameplay)) |
| Staff roles, maintenance, notices, moderation, updates | the staff page (`/admin`), `world.published`, `world.on('status')`, `needsUpdate` ([The panel and day to day](/guide/operations)) |
| Quests, world events, consumables, passive skills, damage types | `QuestBook`, `EventCalendar`, `useItem`, `SkillBook`, `damageType` ([Items, quests, events and crafting](/guide/gameplay)) |
| Safe towns, PvP zones, guild wars, duels | `canHarm` ([PvP zones](/guide/gameplay#pvp-zones)) |
| Shots that hit what the shooter saw | `affect` with `ctx.at(action.seen)`; on a server of yours, `History` |
| Native engines | Rust core with C and C# bindings |

If something you need is missing, the pieces are small enough to compose: most "features" in an online game are a deterministic rule (your code) plus a receipt (Mesh2Play).
