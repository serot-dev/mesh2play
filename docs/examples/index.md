# Examples

Three kinds, for three needs:

- **By concept**: one idea each, in a short file, running right here with its code beside it. Read them to understand a part of the library and copy it into your game.
- **Complete projects**: whole small games you can play, download and change. The first one is [Platform Race](/games/platform-race), a platform racing game for 1 to 8 players per room; a card game by rooms, an isometric online RPG and a simple 3D game come later.
- **Technical demos**: the library at full stretch (crowds, tribunals, load), to see what it can do.

## By concept

Each one shows two players side by side, connected over real WebRTC through a hub that runs in the page.

| Example | Shows |
|---|---|
| [Move a player and see it on another screen](/examples/concepts/move) | connecting peer to peer through the hub, sending positions, checking what arrives |
| [Rollback: online that feels local](/examples/concepts/rollback) | `Netplay`, a deterministic game, prediction and rollback, with a lag slider |
| [Chat between players](/examples/concepts/chat) | `Chat`: the checks every screen makes, a word filter, mutes |
| [Save progress in the cloud](/examples/concepts/save) | `load` and `save` with versions, and a conflict between two devices |
| [Crafting, decided by an authority](/examples/concepts/craft) | `craft` and `craftable`, a host that keeps the bags and checks every intent |
| [Skills and effects](/examples/concepts/skills) | `SkillBook` and `EffectBook` in a duel: mana, cooldowns, a stun, a passive |
| [Rooms and matchmaking](/examples/concepts/rooms) | the hub's queue pairing players close in skill, and a private room with a code |
| [Friends, parties and guilds](/examples/concepts/social) | requests, blocking, a party with its own room and chat, a guild, messages kept for offline friends |
| [World events on the hub's time](/examples/concepts/events) | `EventCalendar` and `HubClock`: the same events on every screen, whatever each device's clock says |
| [Decorate your own space](/examples/concepts/space) | a player space only its owner writes, versions, visiting another player's room |
| [Fair loot nobody can reroll](/examples/concepts/loot) | `game.loot` and `claimLoot`: the same drop on every retry and device, taken once |
| [Playing offline, and replays caught](/examples/concepts/offline) | attempt chain, chests offline, `sync`, and a replay from a backup flagged |
| [Proof-of-Play: a result nobody can fake](/examples/concepts/proof) | signed taps, judges that replay them, a score the hub records only with their signatures |
| [Trading between players](/examples/concepts/trade) | a judged starting purse, a direct trade with escrow, a market where two buyers at once get one sale, an auction |
| [Voice that fades with distance](/examples/concepts/voice) | `VoiceChat` over the game's signaling, `proximityVolume`, mute |

Coming next: rooms and matchmaking, world events, decorating your own space, fair loot, a Proof-of-Play result, playing offline and voice.

## Technical demos

| Example | Shows | Try it |
|---|---|---|
| [Rollback duel](/examples/duel) | rollback netcode you can play against a bot over a laggy network | **in the browser** (playable) |
| [Dungeon MMO slice](/examples/dungeon) | ECS, area of interest, combat, loot, skills, effects, delta replication, validated intents | **in the browser** |
| [Mesh mode](/examples/mesh) | the whole Proof-of-Play flow catching a cheating node | **in the browser** |
| [World boss](/examples/worldboss) | a crowd fighting one boss kept by a committee whose leader crashes, with the frames each player sees | **in the browser**, with pictures |
| [Collaborative whiteboard](/examples/whiteboard) | a **non-game** app with ordered operations and optimistic preview | **in the browser** |
| [Minimal real server](/examples/server) | accounts, cookie-authenticated WebSocket, replication | in a terminal |
| [Load benchmark](/examples/benchmark) | how many players one process holds | in a terminal |

To run any of them on your computer: Node 20 or newer, a copy of the repository, `npm ci && npm run build` once, then the command on its page. `npm run examples` runs them all in a row, and CI runs them on every change.
