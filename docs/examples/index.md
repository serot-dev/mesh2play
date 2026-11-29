# Examples

Small, complete programs that show each part of Mesh2Play working together. All of them live in `examples/` in the repository; the ones marked **in the browser** can be tried right here, without installing anything.

| Example | Shows | Try it |
|---|---|---|
| [Rollback duel](/examples/duel) | rollback netcode you can play against a bot over a laggy network | **in the browser** (playable) |
| [Dungeon MMO slice](/examples/dungeon) | ECS, area of interest, combat, loot, skills, effects, delta replication, validated intents | **in the browser** |
| [Mesh mode](/examples/mesh) | the whole Proof-of-Play flow catching a cheating node | **in the browser** |
| [World boss](/examples/worldboss) | a crowd around one boss over elastic sectors, with the frames each player sees | **in the browser**, with pictures |
| [Collaborative whiteboard](/examples/whiteboard) | a **non-game** app with ordered operations and optimistic preview | **in the browser** |
| [Minimal real server](/examples/server) | accounts, cookie-authenticated WebSocket, replication | in a terminal |
| [Load benchmark](/examples/benchmark) | how many players one process holds | in a terminal |

To run any of them on your computer: Node 20 or newer, a copy of the repository, `npm ci && npm run build` once, then the command on its page. `npm run examples` runs them all in a row, and CI runs them on every change.
