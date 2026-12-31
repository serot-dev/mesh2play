---
description: "What Mesh2Play is and what it is for: a TypeScript library for people to share something online in real time, a game, an online experience or a team's app, at the cost of a website."
---
# What Mesh2Play is

**Mesh2Play is a TypeScript library for several people to share something online, in real time.** A game, a virtual room, a team's board. What happens live goes straight from one person to another, and a small server, the **hub**, keeps what must last.

<Drawing name="mesh" />

That is [Anchored Mesh](/guide/anchored-mesh): a *mesh* of people, and an *anchor* that keeps what is theirs.

## What you can make

| | For example | Start here |
|---|---|---|
| **Games** | Races, shooters, cards, co-op, an open world with thousands | [Your first game](/guide/quick-start) |
| **Online experiences** | A virtual room, a concert, a museum visited together, a class | [Your first online experience](/guide/virtual-room) |
| **Collaborative apps** | A task board, a whiteboard, a vote, an editor | [Your first collaborative app](/guide/board) |

It works the same for the three. These pages say *player* for whoever takes part, also in an app.

## What it gives you

- **Nobody waits.** Each person sees what they do at once. If somebody has a bad connection, or leaves, the rest go on.
- **It costs what a website costs.** The hub is a folder you upload to ordinary PHP hosting, or a Node program. What moves on the screens never goes through it.
- **Cheating pays little.** What somebody earns counts only if those that saw it sign it ([Proof-of-Play](/guide/proof-of-play)).
- **What goes around it is done.** Accounts, rooms, invitations, friends, chat, voice, saves, items, trades, a shop, a panel for your staff.

## What it is not

- **It does not draw.** Use what you like: Canvas, Three.js, PixiJS, Phaser, or plain HTML.
- **It is not for a website of forms and lists.** With nothing live in it, an ordinary web framework does it better.

## Against the two classic ways

| | Classic client-server | Classic P2P library | Mesh2Play |
|---|---|---|---|
| Who runs the game | Your servers | One player (the host) | Each player its own things; a few keep what they share, checking each other |
| Monthly cost for ~1,500 players online | ~100–300 € (dedicated) to over 1,000 € (big cloud, with traffic) | Almost 0 € | ~5 € (one small hub) |
| Latency | Player → server → player | Direct between players | Direct between players in the same zone |
| Cheating on value (gold, items, ranking) | Hard: the server decides | Easy: the host decides | Hard: several sign each receipt, up to a limit; past it, somebody the hub draws |
| Cheating in real time (aim, speed) | Hardest to cheat | Easy | Peers validate inputs and detect desyncs; weaker than a server that decides every shot |
| The host leaves or is attacked | — (the server stays) | The match ends or stalls | There is no host: a shared thing's next member takes over within a second, and the thing never stops on any screen meanwhile (0.2 s at most, [measured](/guide/committees#when-the-leader-goes)) |
| Accounts, friends, guilds, chat, store | Built or bought apart | Not included | Included (two hubs, one API) |
| Persistent world | Yes | No | Yes (saves, shared data, receipts) |
| Players' IP addresses | Hidden | Visible to everyone | Seen only by the players near it; nobody runs the game for the others; attackers are traced. Fully hidden only with TURN |
| Thousands in one spot | Yes, with big servers | No | Yes: each player runs its own things, the boss is kept by a few and followed through trees; 3,000 round one boss measured in simulation |
| Without any server | No | Yes | Yes (offline, or a code/QR between two players) |
| Operations | A team, 24/7 | Nothing | One small server, or a Raspberry Pi |

## Cost, in one chart

<Shot src="/frames/costs.png" alt="Monthly cost for 1,500, 5,000 and 10,000 players online: classic on a big cloud, classic on dedicated machines, and Mesh2Play">

**What you see:** the estimated monthly cost of running an online game for 1,500, 5,000 and 10,000 players connected at once, in three ways.

**Legend:** red, a classic server on a big cloud (AWS, Google Cloud…); orange, a classic server on rented dedicated machines; green, Mesh2Play, where you only pay for the hub. The scale is logarithmic: each line is ten times the one below.

**Notice:** the green bars stay one or two orders of magnitude lower, because the simulation and its traffic run on the players' devices.

</Shot>

Estimates, not invoices: the assumptions (players per server, prices after the June 2026 increases, traffic per player) are in `examples/compare/costs.ts`, so you can change them and redraw. The gap comes from where the work runs: a classic server pays for the simulation of every player and the traffic it sends them; here both stay with the players, and the hub keeps accounts, saves and the economy.

## Where client-server still wins

- **Very dense single spots, beyond about three thousand.** 1,000, 2,000 and 3,000 players packed round one boss were measured in simulation: each sending about 200 to 270 messages a second, the boss's leader receiving 80 to 155. More in one spot has not been measured yet; a cluster of big servers that hears every player is still the proven way.
- **Every player connects, always.** Players connecting to each other need a STUN server (free, handed out by the hub) and, on networks that allow no direct connection (some home routers and mobile operators among them), a relay: other players through [Weave](/guide/connection), or a TURN (its bandwidth costs money). With a server, everyone just connects to it ([STUN and TURN](/guide/turn#what-each-one-does-and-how-to-set-it)).
- **Competitive anti-cheat.** In a ranked shooter, a server that decides every shot is harder to fool than peers checking each other.
- **A world that lives with nobody online.** NPCs or an economy that keep running with no player connected need something always on.
- **Proven at scale.** Big games have years in production, operations teams and DDoS protection. Mesh2Play's numbers beyond one machine are estimates, and the protocol has not had an independent security audit yet ([what stays hard](/guide/scaling#what-stays-hard)).

## Where to go now

- Make something in fifteen minutes: [a game](/guide/quick-start), [a virtual room](/guide/virtual-room) or [a board](/guide/board).
- See how it works inside, in drawings: [Anchored Mesh](/guide/anchored-mesh).
- Find what your idea needs: [Which pieces for what you make](/guide/game-types).

The API may still change before `1.0`; every change that breaks something is in the [changelog](https://github.com/serot-dev/mesh2play/blob/main/CHANGELOG.md).
