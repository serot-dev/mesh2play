---
description: "Anchored Mesh, the architecture of Mesh2Play: people linked with each other, what they win signed by those that saw it, and a small hub that keeps what lasts. The classic problems of P2P, solved."
---
# Anchored Mesh

**Anchored Mesh is how Mesh2Play is built.** What happens live runs on people's devices, linked with each other. What must last, and be neutral, is kept by one small server: the anchor hub.

<Drawing name="mesh" />

| Piece | What it does | Where it runs |
|---|---|---|
| **The mesh** ([connection](/guide/connection)) | Each device runs what is its owner's, shows what is the others', and keeps with a few more what is everybody's | The browser, a native app, a bot |
| **Proof-of-Play** ([how](/guide/proof-of-play)) | What somebody wins is signed by those that saw it happen, up to a limit; past it, by somebody they did not choose | Between the devices and the hub |
| **The anchor hub** ([install it](/guide/hub)) | Accounts, saves, items, balances, rooms, and the last word on what counts. It introduces people to each other, and never runs the game | PHP on ordinary hosting, or Node, Bun, Deno, Cloudflare Workers |

So the fast part costs you nothing, and the part that has to be trusted is small. If the hub goes down, those already linked go on.

An online game, a virtual room and a team's board are the same here: only what the things are changes.

## The classic problems of P2P, solved

| Problem with classic P2P | How Anchored Mesh solves it | Read more |
|---|---|---|
| **Cheating**: the host, or any client, can change the result | Several players run what they share and check each other; with **Proof-of-Play**, several sign every receipt, and the hub checks them before anything counts | [Proof-of-Play](/guide/proof-of-play), [Security and good practices](/guide/security) |
| **The host leaves** and the game ends for everyone | There is no host: each player runs its own things, and what they share is kept by a committee whose next member takes over from the last confirmed tick (0.5–1 s in the raid example) | [Connection](/guide/connection) |
| **Lost progress**: nothing survives the match | Accounts, saves, inventories and the economy live on the anchor hub | [Install the hub](/guide/hub) |
| **Finding players** needs a server anyway | The anchor hub matches players and introduces them; the game itself never goes through it | [Rooms and matchmaking](/guide/rooms) |
| **NAT and firewalls** block direct connections | STUN (free public servers, handed out by the hub); other players as carriers ([Weave](/guide/connection)); a TURN relay as the last option | [STUN and TURN](/guide/turn#what-each-one-does-and-how-to-set-it) |
| **Everyone sees your IP** | Only signed-in players of your own room learn it, and attacking it achieves little: a committee's next member takes over and the anchor hub finds the attacker. To hide it completely, `privacy: 'relay'` | [Players' IP addresses](/guide/security#players-ip-addresses-at-no-cost) |
| **Lag and desyncs** | Rollback netcode with prediction, tested at 80% packet loss with no desync; desyncs detected and repaired | [Rollback: online as easy as local](/guide/netplay) |
| **It does not scale** past a handful of players | Each player runs only its own things and links with those near it; what everyone shares is kept by a few and followed through trees | [The open world](/guide/open-world) |

## And without a hub?

Verified P2P also works with no hub at all, for games where nothing has to outlive the match:

- **Works without a hub:** connecting two or more players (by a code they pass by copy/paste, QR or chat), rollback and lockstep netcode, deterministic simulation, sealed randomness nobody can rig, signed messages, desync detection, shared things that outlive whoever leaves, and offline play with its own attempt log.
- **Needs the anchor hub:** finding strangers to play with, accounts and progress that last, an economy and real money, the final anti-cheat verdict and bans, and finding who attacks a player.

In short: without a hub, a match between players is safe (nobody can change the shared game unnoticed), but nothing is kept once it ends, because no neutral party holds it. Adding the anchor hub later needs no change to the game code. See [Offline, and with few people](/guide/offline).

## On a bad night, measured

`examples/storm` plays a whole open world while everything goes wrong, and checks what every honest player sees. Two towns in two continents (30 ms inside one, 110 between them, 2 % of the fast messages lost), each with a monster everybody hits, chests many go for at once, and doors. In turn: the leaders of both monsters crash, a town's network splits in two for 6 s, one player in ten slows to a frame every 0.9 s, one in ten closes the page. One in ten cheats all along: its monster dies ten times faster, its chests are always its own.

| | 40 players, 45 s | 120 players, 60 s | 300 players, 60 s |
|---|---|---|---|
| The longest a monster stood still on any screen (it changes every 100 ms) | 0.27 s | 0.25 s | 0.27 s |
| The same on the screens the split cut off | 0.2 s | 0.22 s | 0.15 s |
| A change is on the other screens after: half of them, 99 %, the last | 0.1, 0.2, 0.8 s | 0.08, 0.2, 0.8 s | 0.15, 0.4, 1.1 s |
| Hits counted, of those made | 3,095 of 3,095 | 13,911 of 13,911 | 35,070 of 35,070 |
| Chests opened; by two at once | 22; none | 92; none | 438; none |
| Honest players told to the hub as odd | none | none | none |
| Messages each player sends a second | 180 | 270 | 380 |

With 300, each thing is followed by 150 players and its leader still sends to each one by one; `crowd` is for that, and [a thousand round one boss](/guide/big-matches) see each change within half a second. Run it: `npx tsx examples/storm/run.ts 120 60` (`STORM_SEED=7`: another night, the same each time).

## What it does not do yet

- Where the players near a shared thing are, as its step sees it (`near`), comes from the leader; its members check it, but a lie about one player among many is not caught.
- When two committees meet, how old each one's thing is and whether it read what it slept with are its leader's word: a cheat near it can say its own is older and take it over. What it gives then has no witness (theirs did not see that state) until the thing is new again.
- Two accounts that agree can write what a thing slept with, without being near it (30 writes a minute at most each).
- Two of three lying together (the leader and a member) are not caught by their committee. What they win is what a committee may give with no witness, or judges with standing decide ([Proof-of-Play](/guide/proof-of-play)).
- A player that knows no mandate of a thing yet takes the first right one it is shown: one surrounded only by cheats can be shown a false one (it sees a false state; nothing false reaches the others).
- Each player says where it is: a cheater can claim to be elsewhere to see there.

The [roadmap](https://github.com/serot-dev/mesh2play/blob/main/ROADMAP.md) says what comes next.

## Proven ideas it borrows

Mesh2Play borrows proven ideas instead of inventing new ones:

| Idea | Taken from | Where in Mesh2Play |
|---|---|---|
| A leader with terms; a tick counts once most of the committee confirms it | Raft | `Committee` |
| Indirect probes before taking a player for gone | SWIM | `Weave` |
| A forest of trees where each player relays in one only | SplitStream | `DualTopic` |
| Running totals that count once whatever the order (a grow-only counter) | CRDTs | `Topic.add`, committee totals |
| Neighbours by Voronoi cells | VON | `Areas` |
| Network coordinates to guess a round trip | Vivaldi | `Netmap` |
| Priority accumulator: far entities are sent less often but never starve | Networked shooters | `Replicator({ maxUpdates })` |
| Rollback with input delay | Fighting games | `Netplay`, `RollbackSession` |
| Reserved outbound links against eclipse attacks | Gossip networks | `PeerLinks({ reserveOutbound })` |

What Mesh2Play adds on top: a crowd that follows a leader only with a mandate signed by most of its committee, totals signed by each player, auditors outside the committee, and receipts the hub keeps for what has value.

## Go on

[Kinds of things](/guide/things): whose each thing is, the only decision your code has to make.
