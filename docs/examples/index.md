---
description: "Mesh2Play examples you can run in the browser and copy: rooms, shared things, voice, trades, a world boss and whole games."
---
# Examples

Short ones, one idea each, and whole ones. All of them run on every change of the library, and you can copy their code.

## One idea each

In the browser, with the code beside it: two people side by side, connected for real (WebRTC) through a hub that runs in the page.

### Be together

| Example | Shows |
|---|---|
| [Move a player and see it on another screen](/examples/concepts/move) | `own`: your hero at once, the others where they are |
| [Rollback: online that feels local](/examples/concepts/rollback) | `Netplay`, a deterministic game, prediction and rollback, with a lag slider |
| [Rooms and matchmaking](/examples/concepts/rooms) | `world.rooms`: a match with players close in skill, and a private room with a code |
| [Bots the players move](/examples/concepts/bots) | `shared`: bots with no server, that go on when whoever leads them leaves |
| [World events on the hub's time](/examples/concepts/events) | `EventCalendar` and `HubClock`: the same events on every screen, whatever each device's clock says |
| [Playing offline, and replays caught](/examples/concepts/offline) | attempt chain, chests offline, `sync`, and a replay from a backup flagged |

### Talk

| Example | Shows |
|---|---|
| [Chat between players](/examples/concepts/chat) | `Chat`: the checks every screen makes, a word filter, mutes |
| [Voice that fades with distance](/examples/concepts/voice) | `VoiceChat` over the game's signaling, `proximityVolume`, mute |
| [Friends, parties and guilds](/examples/concepts/social) | requests, blocking, a party with its own room and chat, a guild, messages kept for offline friends |

### Keep and earn

| Example | Shows |
|---|---|
| [Save progress in the cloud](/examples/concepts/save) | `load` and `save` with versions, and a conflict between two devices |
| [Decorate your own space](/examples/concepts/space) | a player space only its owner writes, versions, visiting another player's room |
| [Fair loot nobody can reroll](/examples/concepts/loot) | `game.loot` and `claimLoot`: the same drop on every retry and device, taken once |
| [Crafting together, with nobody in charge](/examples/concepts/craft) | `shared`: a workshop the players keep together, with `craft` and `craftable` |
| [Skills and effects](/examples/concepts/skills) | `SkillBook` and `EffectBook` in a duel both players run: mana, cooldowns, a stun, a passive |
| [Trading between players](/examples/concepts/trade) | a judged starting purse, a direct trade with escrow, a market where two buyers at once get one sale, an auction |
| [Proof-of-Play: a result nobody can fake](/examples/concepts/proof) | signed taps, judges that replay them, a score the hub records only with their signatures |

## Whole, in the browser

| Example | Shows |
|---|---|
| [Platform Race](/games/platform-race) | a complete game to play, download and change: races of up to eight, with rooms, a shop and rankings |
| [Collaborative whiteboard](/examples/whiteboard) | a **non-game** app with ordered operations and optimistic preview |
| [Rollback duel](/examples/duel) | rollback netcode you can play against a bot over a laggy network |
| [World boss](/examples/worldboss) | a crowd fighting one boss kept by a committee whose leader crashes, with the frames each player sees |
| [Judges, step by step](/examples/judges) | three judges drawn in private, one that lies, and how it is found |
| [Dungeon MMO slice](/examples/dungeon) | ECS, area of interest, combat, loot, skills, effects, delta replication, validated intents |

## In a terminal, with many at once

Everybody in one program, on a simulated network:

| Command | Shows |
|---|---|
| `npx tsx examples/quick-start/run.ts` | the [first game](/guide/quick-start): two players in a room and one chest |
| `npx tsx examples/virtual-room/run.ts` | [a virtual room](/guide/virtual-room): people who see each other move, and a presentation they pass together |
| `npx tsx examples/board/run.ts` | [a task board with a vote](/guide/board), for an app that is no game |
| `npx tsx examples/raid/run.ts` | a boss fought to the end by six players on different connections, whose leader crashes |
| `npx tsx examples/bots/run.ts 4 36` | [a match of four people and 36 bots](/guide/bots) that they move, and what it costs each one |
| `npx tsx examples/arena/run.ts 80 crowd` | an open world with everybody packed in one place |
| `npx tsx examples/storm/run.ts` | an open world on a bad night: leaders that crash, a split, slow lines and screens, cheats |

## Code to copy

| | |
|---|---|
| [Game kit](/examples/game-kit) | items, combat, loot, quests, maps, paths, physics and entities |
| [A server of your own](https://github.com/serot-dev/mesh2play/blob/main/examples/server/README.md) | accounts, an authenticated WebSocket and replication, when one server decides everything |
| [Load test](https://github.com/serot-dev/mesh2play/blob/main/examples/bench/README.md) | how many people one process holds |

To run them on your computer: Node 20 or later, a copy of the repository, `npm ci && npm run build` once, and then the command. `npm run examples` runs them all.
