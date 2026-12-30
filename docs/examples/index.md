# Examples

Three kinds, for three needs:

- **By concept**: one idea each, in a short file, running right here with its code beside it. Read them to understand a part of the library and copy it into your game.
- **Complete projects**: whole small games you can play, download and change. The first one is [Platform Race](/games/platform-race), a platform racing game for 1 to 8 players per room; a card game by rooms, an isometric online RPG and a simple 3D game come later.
- **Technical demos**: the library at full stretch (crowds, judges, load), to see what it can do.

## By concept

Each one shows two players side by side, connected over real WebRTC through a hub that runs in the page.

| Example | Shows |
|---|---|
| [Move a player and see it on another screen](/examples/concepts/move) | `own`: your hero at once, the others where they are |
| [Rollback: online that feels local](/examples/concepts/rollback) | `Netplay`, a deterministic game, prediction and rollback, with a lag slider |
| [Chat between players](/examples/concepts/chat) | `Chat`: the checks every screen makes, a word filter, mutes |
| [Save progress in the cloud](/examples/concepts/save) | `load` and `save` with versions, and a conflict between two devices |
| [Crafting together, with nobody in charge](/examples/concepts/craft) | `shared`: a workshop the players keep together, with `craft` and `craftable` |
| [Skills and effects](/examples/concepts/skills) | `SkillBook` and `EffectBook` in a duel both players run: mana, cooldowns, a stun, a passive |
| [Rooms and matchmaking](/examples/concepts/rooms) | `world.rooms`: a match with players close in skill, and a private room with a code |
| [Friends, parties and guilds](/examples/concepts/social) | requests, blocking, a party with its own room and chat, a guild, messages kept for offline friends |
| [World events on the hub's time](/examples/concepts/events) | `EventCalendar` and `HubClock`: the same events on every screen, whatever each device's clock says |
| [Decorate your own space](/examples/concepts/space) | a player space only its owner writes, versions, visiting another player's room |
| [Fair loot nobody can reroll](/examples/concepts/loot) | `game.loot` and `claimLoot`: the same drop on every retry and device, taken once |
| [Playing offline, and replays caught](/examples/concepts/offline) | attempt chain, chests offline, `sync`, and a replay from a backup flagged |
| [Proof-of-Play: a result nobody can fake](/examples/concepts/proof) | signed taps, judges that replay them, a score the hub records only with their signatures |
| [Trading between players](/examples/concepts/trade) | a judged starting purse, a direct trade with escrow, a market where two buyers at once get one sale, an auction |
| [Voice that fades with distance](/examples/concepts/voice) | `VoiceChat` over the game's signaling, `proximityVolume`, mute |

## In a terminal, with several players at once

Whole games with all their players in one program, on a simulated network. They are the recipes and the guides, running, and CI plays them on every change:

| Example | Shows |
|---|---|
| `npx tsx examples/quick-start/run.ts` | the [quick start](/guide/quick-start): two players in a room and one chest |
| `npx tsx examples/board/run.ts` | [a task board with a vote](/recipes/board), for an app that is no game |
| `npx tsx examples/raid/run.ts` | a boss fought to the end by six players on different connections, whose leader crashes |
| `npx tsx examples/arena/run.ts 80 crowd` | an open world with everybody packed in one place |
| `npx tsx examples/storm/run.ts` | an open world on a bad night: leaders that crash, a split, slow lines and screens, cheats |

## Technical demos

| Example | Shows | Try it |
|---|---|---|
| [Rollback duel](/examples/duel) | rollback netcode you can play against a bot over a laggy network | **in the browser** (playable) |
| [Dungeon MMO slice](/examples/dungeon) | ECS, area of interest, combat, loot, skills, effects, delta replication, validated intents | **in the browser** |
| [Judges, step by step](/examples/judges) | three judges drawn in private, one that lies, and how it is found | **in the browser** |
| [World boss](/examples/worldboss) | a crowd fighting one boss kept by a committee whose leader crashes, with the frames each player sees | **in the browser**, with pictures |
| [Collaborative whiteboard](/examples/whiteboard) | a **non-game** app with ordered operations and optimistic preview | **in the browser** |
| [Minimal real server](/examples/server) | accounts, cookie-authenticated WebSocket, replication | in a terminal |
| [Load benchmark](/examples/benchmark) | how many players one process holds | in a terminal |
| [Game kit](/examples/game-kit) | rules (items, combat, loot, quests), maps, paths, physics and entities | code to copy into your game |

To run any of them on your computer: Node 20 or newer, a copy of the repository, `npm ci && npm run build` once, then the command on its page. `npm run examples` runs them all in a row, and CI runs them on every change.
