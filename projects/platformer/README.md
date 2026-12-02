# Platform Race

A platform racing game for 1 to 8 players per room, built with [Mesh2Play](https://serot-dev.github.io/mesh2play/). Developed by Serot.Dev · MIT License · [Español](README.es.md)

Every player runs the same deterministic race (integers at 60 ticks a second) and only inputs travel, player to player over WebRTC, with rollback: your own runner answers at once, the others are predicted and corrected. The hub only introduces the players.

> **In progress.** This is phase 1 of 6: the engine, the three bodies, pushes, checkpoints, the athletics track, the network and the controls. Rooms with friends, item boxes, more circuits, accounts and progress come next.

## Play it

**Inside the Mesh2Play repository**, build the demos and open the page in Chrome:

```powershell
node examples/browser/build.mjs
start docs/public/demos/platformer.html
```

The page holds two players side by side (`?players=1…8` for more), each a complete client with its own account and keys, connected over real WebRTC through a hub that runs inside the page. Click a player to control it.

**With Vite** (also how the downloaded project will run):

```powershell
npm.cmd run dev      # the game on http://localhost:5173
npm.cmd run hub      # a hub for your network, reached through the same address
```

Then open `http://<your computer>:5173/?hub=http://<your computer>:5173` on every device: each one is one player, and the page shows the link to share.

## Controls

| Action | Keyboard | Gamepad |
|---|---|---|
| Run | ← → or A D | Left stick or d-pad |
| Jump (hold for higher) | Space, ↑ or W | Bottom button |
| Action: use your first item (you carry two, in a queue) | E, Shift or Enter | Left or right button |

They can be changed on the **Controls** screen and are saved. On phones and tablets, on-screen buttons appear: a pad to move on the left, jump and action on the right (turn the phone sideways).

## The bodies

| Body | Speed | Jump | Weight | Agility | Its own way |
|---|---|---|---|---|---|
| Short | 4 | 2 | 2 | 4 | Fits through one-tile gaps |
| Tall | 3 | 4 | 3 | 2 | Reaches platforms four tiles up |
| Heavy | 3 | 2 | 4 | 3 | Breaks crates, pushes the others |

Every body adds up to 12. On the athletics track, run by the automatic runner, the three finish less than half a second apart in a 30-second race.

## Code

| Folder | What is in it |
|---|---|
| `src/rules/` | The race: bodies, circuits, the deterministic step, the automatic runner. No browser, no network. |
| `src/tracks/` | Circuits as data. |
| `src/app/` | The page: joining a room, the race over the network, drawing, controls. |
| `test/` | Determinism, physics, balance, 8 players over a bad network, and a check in real Chrome. |
