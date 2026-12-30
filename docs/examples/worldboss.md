---
description: "Hundreds of players against one world boss with no game server: a committee keeps it, every hit counts once, and it goes on if its leader drops."
---
# World boss kept by a crowd

`examples/worldboss` is a raid against one boss in a shared open world, built only with `joinWorld`:

- **Each player owns its hero** (`own`): it walks, dodges, takes the hits that land on it, falls and comes back 5 s later. It links only with the players nearest to it and sees the rest as a crowd.
- **The boss is a shared thing kept by a committee** (`world.shared` with `crowd: { map: 4 }`): three of the eight players guarding its lair (`keep`) run every tick, one leads, the others confirm. Its state goes to everyone down two trees, one rooted at its leader and one at its substitute; every player's hits (`add`) and chest pick-ups (`act`) go up them, signed, and count once.
- **It telegraphs area attacks** where the crowd stands. They land 2 s later, and whoever is still inside is hurt.
- **When it falls it drops 12 chests**: the first player to pick one up gets it, on every screen.
- **Halfway through, its leader crashes**: its substitute predicts the next ticks and sends them down its tree, so no screen sees the boss stop; it leads within a second, keeps its tree, and the committee takes a new third member.

<Shot src="/examples/worldboss-fight.png" alt="12 s into the fight with 300 players: the truth on the left, next to what three players see">

**What you see:** 300 players, 12 s into the fight: the truth on the left, next to what three of them see.

**Legend:** the left panel, *Truth*, is the real state of the world; each other panel is what that player's screen shows. Coloured dots: heroes (one colour per hero, only to tell them apart). Red disc with a bar: the boss and its health. Orange dashed circle: an area attack about to land. Green rings (Truth only): the committee that keeps the boss; gold ring: its leader. White ring: a watched player; dashed circle: how far it sees. Grey dots (on a player's screen): the crowd, the players it does not link with, drawn where its neighbours see them. Grey squares: the whole crowd's map, how many stand in each cell (lighter: more), counted up the trees, a second or two old.

**Notice:** each white ring is in the same place in the truth and on its own screen, and the crowd keeps its shape: a player links with a few and still sees everyone near it.

</Shot>

<Shot src="/examples/worldboss-chests.png" alt="0.6 s after the boss fell: the chests on the ground, the same on every screen">

**What you see:** 0.6 s after the boss fell (grey): the chests (yellow squares) on the ground past the crowd, and the players running to them; a chest with a dot has just been picked up (the dot: by whom).

**Notice:** the same chests in the same places on every screen, each one picked up by one player. The map (grey squares) still shows the crowd round the boss: it is a second or two old.

</Shot>

## Try it in your browser

Press **Run it**: 60 players, the same code as `examples/worldboss`, bundled for the browser. It takes about half a minute and draws the frames when it ends.

<Demo src="/demos/worldboss.html" code="examples/worldboss/worldboss.ts" title="World boss kept by a crowd" :height="760" />

## What it measures

Simulated network (the same contract as WebRTC and the hub, a real hub in memory), one run each:

| Players | Leader crash: the longest any screen waited for the boss | Whole crowd on the next leader | Every change of the boss older than 0.5 s | Its trees' root receives | Each player sends | Nearest heroes drawn one by one |
|---|---|---|---|---|---|---|
| 60 | 0.20 s | 1.3 s | 100 % | 38 messages/s | 192 messages/s | 100 % |
| 150 | 0.23 s | 1.4 s | 100 % | 42 messages/s | 215 messages/s | 100 % |
| 300 | 0.23 s | 1.5 s | 100 % | 53 messages/s | 209 messages/s | 99.9 % |

Before the substitute, every screen waited for the next leader: about 3 s; with it, before every screen ran the boss on while its states were late, 0.47 to 0.63 s. In every run: each hit counts once (except perhaps the last one the crashed leader sent itself, which never left it), no chest goes to two players, and the committee has three members again 5 s after the crash. The trees' root, a player's home connection, receives tens of messages a second, however many players there are.

What it does not show: real players on real networks have not been measured yet. The run with 1,000 players in one place is in [The open world](/guide/open-world#followed-by-a-crowd-a-world-boss).

## Run it yourself

With Node 20 or newer, in a copy of the repository:

```bash
npm ci && npm run build   # once
npx tsx examples/worldboss/run.ts 300   # players (and a seed); writes the frames to examples/worldboss/frames/
```

CI runs it with 150 players on every change, and a test (`packages/mesh2play/test/worldboss.test.ts`) with 80.
