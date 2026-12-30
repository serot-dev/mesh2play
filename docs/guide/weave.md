# Weave: the players carry the game

Two players who cannot reach each other directly are the hardest case of any peer-to-peer game. A home router that blocks incoming connections, a phone on mobile data behind its operator's shared address: the direct connection fails, and the usual answer is a TURN server that relays the traffic, paid for by whoever runs the game.

**Weave** is Mesh2Play's answer: every player of a game keeps a few links to the players nearest to it on the internet (**the game's mesh**), and when two players of a room cannot link well, one of them carries the other's messages, sealed. The hub only introduces them, and TURN goes last, for what no player can carry.

## How a connection is made

| | Way | What it costs | Used when |
|---|---|---|---|
| 1 | **Direct** (WebRTC, with the hub's STUN servers to learn each player's public address) | Nothing | Almost always |
| 2 | **Through a player linked to both**: a third player of the room, or a neighbour on the game's mesh introduced for the pair | Nothing; that player sends a few KB/s more | No direct link; the direct link goes through TURN; or it is much slower than going through that player (a detour) |
| 3 | **An [edge hub](/guide/edge-hubs)** (optional, a small server of yours) | That server | You have one, and no player as near can carry the pair |
| 4 | **TURN** (optional, a provider or your own) | The provider's price, only for these pairs | You configured one, and nobody can carry the pair |
| 5 | **The hub**, for the room's messages: no live play | The hub's requests | Nothing above worked |
| 6 | **A clear message** | — | Nothing above was possible |

- **Room messages** (who is in the room, ready, runner, votes, chat) **always get through**, by the hub if nothing else, so two players who cannot connect still see each other and are told why they cannot play together.
- **What no player can carry.** Some networks (some offices, schools and public Wi-Fi) let out only web traffic, over TCP port 443. Links between browsers need UDP, so there only something on port 443 gets through: an edge hub, or a TURN over TLS on 443 (`turns:…:443`). The same goes for two players alone on hard networks with nobody else online.

| Set-up | Who connects for live play |
|---|---|
| Direct + the players | The great majority |
| + an edge hub, or a TURN over TLS on 443 | Practically everyone |
| Neither | Everyone but networks that block UDP and pairs nobody can carry, who still share the room and are told why they cannot race |

A race sends about 15 KB/s per pair of players (inputs, not video), so a computer carries a few pairs without its player noticing.

## Links opened through the mesh

A WebRTC link needs a few signals before it opens (a knock, an offer, an answer, the addresses). Through the hub each one waits for a poll: a second or two in all, and about eight requests the hub pays for. When one of the player's links already reaches the other player (a neighbour on the mesh, a player of the room, an area neighbour), the signals go through that player instead:

- **A key signed once.** Each player signs its sealing key once per page with its device key (its id is its public key), and the key reaches the other player through the one in between. The receiver checks the signature: nobody on the way can put its own key in its place.
- **Sealed signals.** The signals then go sealed, as anything carried does: they hold each player's network addresses, and the player in between sees neither them nor the addresses.
- **A few round trips.** In the [arena](/guide/open-world), 87 % of the links open this way (98 % in a crowd); in Chrome, a player that comes near three others opens the link it lacked with no signal through the hub.
- **The hub when it must.** With nobody linked to both, signals go through the hub as before. If the other's key does not come back this way within 1.5 s, or a link signalled this way failed, that pair uses the hub for a minute, and a player signalled through the hub answers the same way.
- **Phones too.** They pass other players' signals on (a few hundred bytes to open a link), unless the player turned helping others off.

## The game's mesh

Every player of a game, whatever its room, is in the hub's mesh room `m:<app>`. Its presence gives each player's **public note**: device, network and place on the Netmap (the rest of the note stays for staff). From it, each player keeps **neighbours** (`GameMesh`):

- **The nearest on the Netmap, computers first**: four on a computer, two on a phone or tablet, and one chosen at random, so the mesh never splits into islands.
- **Calm**: every 30 s the farthest neighbour is swapped for one at least 30 % nearer, one at a time, never one carrying or carried; a neighbour that closes the link is left alone for 10 minutes; links to players outside the room that nobody uses close after a minute; past `maxLinks` (three times the neighbours) the least useful go first.

**Carriers come from the mesh.** A player of a room with no live way to another one (or only through TURN) for 6 s introduces it to up to two of its own neighbours: computers that are not busy, reach it without TURN, and are nearest to both on the Netmap, proven carriers first (those that already link without TURN to a player on a hard network). The other player links to them through the mesh room, and they carry the pair. A carrier that is already linked to both and much faster than the direct path carries it too: Internet routes are often not the shortest, and a neighbour in between can beat them (a **detour**: shorter by 20 ms and a fifth at least, kept while it stays 5 ms shorter).

**Scenes are a layer on top.** There is one system for every game, small or huge: `joinWorld` opens the game's links once, and the player is in one scene at a time. A scene only says whom to link with: in a room of up to 16 seats, everyone with everyone (one hop, the least delay there is); in a bigger room and in the [open world](/guide/open-world), each one with the players near it. Two who cannot link directly go through another player in any of them. A scene's messages go only to its players: a neighbour on the mesh carries sealed bytes and never gets them, and what it sends as the scene's is dropped.

## The Netmap

Each player has a place on the **Netmap** (Vivaldi network coordinates, with heights), so the round trip between any two players is about the distance between their places, without ever measuring it. Every round trip measured on a link moves the player a little, like a spring pulled to its length:

`x ← x + 0.25 · w · (rtt − ‖x − xⱼ‖) · u(x − xⱼ)`, with `w = e / (e + eⱼ)`

where `e` is how wrong its predictions have been (it trusts the surer of the two more), and a median of the last five samples keeps one late packet from moving anything. The height is the access link's share (a phone on mobile data stands taller than a computer on fibre). On a simulated internet of 40 players in five cities, the median pair is predicted within 2 %. The place travels in the presence note (`g=x,y,h`) and in the neighbours' messages.

## TURN last, and each player's network

- **TURN only carries what no player can.** Every 3 s each player checks how its links go; while a computer linked to both reaches them without TURN, carries fewer than four pairs and is at most 40 ms slower, it carries the pair (and keeps it while it is at most 80 ms slower, so the way does not flip), and the TURN link waits as a standby. `turn: 'direct'` keeps the direct link always.
- **Each player's network.** `probeNat` asks the hub's STUN servers once, sending nothing to anyone else: an **easy** NAT keeps one public port for every destination (most home routers), a **hard** one opens a new port for each (common on mobile data); it also tells whether UDP is blocked and whether there is IPv6. `reachesHard` marks a proven carrier. The `?net` readout and the staff panel show it.
- **Fewer retries.** A pair that fails to link tries again after 15 s, then twice as long each time, up to 5 minutes, and at once on a knock from the other side, a change of network or `retryNow()`.
- **What a browser cannot do.** Browsers cannot open ports of their own, so native tricks (many ports at once, guessing the next port) are out of reach.

## Use it

`joinWorld` (package `mesh2play`) does all of this. Underneath, for a game of its own:

```ts
import { GameMesh, HubSignaler, Netmap, PeerLinks, SignalRelay, SignalerSet, Weave, canCarry, probeNat } from '@mesh2play/weave';
import { signValue } from '@mesh2play/proof';

const { iceServers } = await hub.iceServers();
const room = new HubSignaler({ hub, room: `r:${roomId}`, peer: me, greeter: true, greeterPoll: 2000 });
const lobby = new HubSignaler({ hub, room: 'm:my-game', peer: me, greeter: canCarry(), greeterPoll: 5000 });
const signals = new SignalerSet({ fallback: 'mesh' });
signals.add('room', room);
signals.add('mesh', lobby);
const players = new Set(await room.start());
const relay = new SignalRelay(signals); // the links' signals: through the mesh when they can
const links = new PeerLinks({ signaler: relay, me, rtc: { iceServers } });
const netmap = new Netmap();
const sign = (v: unknown) => signValue(device.secretKey, v); // me = device.publicKey
const weave = new Weave({ links, signaler: signals, relay, sign, me, netmap, nat: probeNat({ iceServers }), member: (p) => players.has(p) });
signals.saw('room', players);
weave.connectAll(players);
await new GameMesh({ lobby, links, weave, netmap, me, onPresence: (p) => signals.saw('mesh', p) }).start();
weave.onRoute((peer, route) => console.log(peer, route)); // 'direct', 'bridge', 'hub', 'none'
```

- `weave.route(peer)`: `connecting`, `direct`, `bridge` (through another player), `hub` (room messages only) or `none`. `weave.open` lists every player reachable by any way; `weave.live`, those reachable for live play.
- `onStatus` says `open` when a player becomes reachable and `closed` only when it no longer is by any way.
- Options: `bridge: false` (this player carries for nobody), `bridgeBytesPerSecond` (64,000 per pair), `hubLane: false` (no room messages through the hub), `failAfterMs` (20 s), `meetAfterMs` (6 s: when to introduce carriers), `detours`, `turn`, `rank`; `sign`, `verify` and `relay` (links opened through the mesh), `carrySignals: false` (pass on no other player's signals).

[Platform Race](/games/platform-race) uses all of it, with a setting to stop its computer carrying for others.

## Hosting and capacity

**Nothing new to host.** Carriers run in the players' browsers; the server only has the hub. All of it works with the PHP hub on ordinary shared web hosting. The mesh room holds 1,000 players: a player who finds it full simply plays without the mesh, and `roomLimits: { 'm:': 5000 }` (PHP: `'room_limits' => ['m:' => 5000]`) makes it bigger.

**How many players at once.** Estimated from the hub's measured numbers ([On a 5 € hosting](/guide/hub#on-a-5-€-hosting-or-a-raspberry-pi)). What a hub pays for is requests:

| A player… | Node hub (long-poll) | PHP hub (no long-poll) |
|---|---|---|
| In a room (waiting or playing) | ~8 requests a minute | ~34 a minute (a poll every 2 s) |
| In the game's mesh room too | +~2 (its presence read every 30 s; its polls go in the room's) | +~2 (the same; +~12 on a computer with a hub from before 0.5) |
| In a big open world, its mesh included | ~3.5 | ~3 |

- **PHP on shared hosting** (about 150 requests a second): roughly **200 players at once in rooms**, or 3,000 in an open world.
- **Node on a small server** (about 5 €, 2 vCPU): roughly **10,000 players at once**.

To get real numbers for your game, run `examples/bench/hub-load.ts` against your hub. Past that, more PHP servers on the same database take more players; a client that does its own signalling can move it to [hubs in `edgeOnly` mode](/guide/hub#when-it-is-worth-it) (optional: what they are for, and what they cost).

## Not only games

Nothing in Weave is about games: it carries messages between browsers. Chats, collaborative whiteboards and editors can use it the same way. It is made for small messages (64 KB/s per carried pair: not for video or large files); carriers are other users, so an app with few people online leans more on the hub or a TURN; and a carrier cannot read the messages but does see who talks to whom, when and how much: an app with sensitive data should say so, or let each user turn carrying off.

## What a carrier does

It forwards bytes between two players it is linked to, and never reads them: messages through anyone else are sealed end to end (`SealKeys`: ECDH on P-256 and AES-GCM, with the sender and the receiver bound into each message, so a carrier can neither read, change, replay nor forge them). The public keys travel through the hub, which vouches for who sent each signal, or through the mesh, signed by their player's device key. A reliable message arrives in order, is confirmed end to end and is sent again until it is: a carrier that goes, or the switch to another way, loses nothing. Each carrier takes at most 64,000 bytes a second per pair and four pairs' budget in all; past four pairs it says it is busy, and new pairs look elsewhere.

## When a player's upload is full

What a player sends goes once to each of the others, so its upload is the first thing to run out: a phone with little signal, a home line with a video call on it. A browser queues what does not fit, and never drops it: every state then arrives after all the older ones, later and later. In Chrome, on a line that takes a third of what is sent, states were 9 s old after 12 s, and growing.

`PeerLinks` looks at how long what it gave each link has waited, not at a fixed budget, so it fits any line and changes with it:

- **Only the newest waits.** Once something has waited 25 ms, each thing's newest state takes the place of the older one, and what has waited longest goes first: no thing is forgotten. Same line, same test: 80 ms old in the middle case, and as many states as the line takes.
- **What must arrive always goes** (`reliable`), and what is urgent goes before the rest: a hit's result, an input that changed, a ping.
- **Each link by itself.** One player with a bad connection gets less often what the others get in full.
- **It asks for less.** Players that look elsewhere get two updates a second instead of five, and it carries for no new pair.

Name what a message is about with `key`, so that a newer one can replace it (`send(peer, state, { reliable: false, key: 'door' })`): an unreliable message without a key is dropped while there is no room. `joinWorld` names them all. `links.full`, `weave.full` and `world.net().full` tell when it happens. Nothing to configure.

## Healing on its own

1. A carrier that goes: the pair takes another player linked to both, or the hub, at once; 6 s later it is introduced to new carriers.
2. A neighbour that goes: the next review links to the next nearest.
3. A direct link that gives up (a phone that changed networks or slept) closes on both sides, and the side that lost it opens another at once, signalled through a player linked to both (about 0.1 s in Chrome on one computer) or the hub; meanwhile the messages go through a carrier. A link that keeps being lost is opened again once every 10 s, and when the network changes every pair tries again at once. A link the other side closed on purpose (it left, or does not need it) is not opened again.

Even if every carrier disappears at once, matches carry on one step lower and come back up as players link again. Nobody has to restart anything: the hub keeps no list of carriers, only the mesh room's presence, which lapses like any room.

## Lessons from earlier peer-to-peer networks

Early Skype ran on "supernodes", users' computers that kept the network working. In December 2010 a bug in one client version made many of them crash together, the remaining ones took their load and fell too, and the service was down for about a day. libp2p keeps its relays on a short leash for a different reason: a relay carries other people's traffic, so it is limited and meant as a step towards a direct link.

| Risk | How Weave avoids it |
|---|---|
| A buggy version takes the nodes down together | A carrier only forwards sealed bytes between two players linked to it, so nothing inside a message can crash it |
| Overload spreads from node to node | A carrier says when it is busy, each pair has a byte budget, and what goes over it is dropped instead of piling up; links past `maxLinks` close. Worse service, never a collapse |
| Everyone reconnects at once after a failure | Failed links wait 15 s, then twice as long each time; polls back off with jitter |
| The network cannot work without them | Carriers are an extra layer: direct links, the hub and TURN work without them |
| Phones cannot be nodes | They never carry and keep two neighbours |
| A node used as a free proxy | A carrier forwards only this protocol, between two players linked to it, within a byte budget |
| A node that reads, forges or delays | Sealed end to end; one that goes away is replaced at once. One that only delays is not measured yet |

## The record and the switches

`onRoute` reports every change of the way to each player: send it to your logs. To see every player's ways from the hub, send `describeConnections` with `HubSignaler.setInfo`: see [Who is online](/guide/operations#who-is-online). To turn the game's mesh off without publishing anything, limit its room to one player: `roomLimits: { 'm:': 1 }` in Node, `'room_limits' => ['m:' => 1]` in PHP; rooms then carry only between their own players.
