# Weave Relays: the players carry the game

Two players who cannot reach each other directly are the hardest case of any peer-to-peer game. A home router that blocks incoming connections, a phone on mobile data behind its operator's shared address: the direct connection fails, and the usual answer is a TURN server that relays the traffic, paid for by whoever runs the game.

**Weave Relays** is Mesh2Play's answer: the players themselves carry the traffic for the few who cannot connect, through small **bridges** that come and go while people play and replace one another. The hub only introduces them, and TURN becomes a last resort instead of a requirement.

## How a connection is made

Every link between two players tries these in order, and moves to the next only when the one before failed:

| | Way | What it costs | Used when |
|---|---|---|---|
| 1 | **Direct** (WebRTC, with free public STUN servers to learn each player's public address) | Nothing | Almost always |
| 2 | **Bridge in the room**: a third player already connected to both passes their messages | Nothing; the third player sends a few KB/s more | Rooms of three or more |
| 3 | **Bridge from the network**: a player elsewhere in the game, introduced by the hub | Nothing; the bridge sends a few KB/s more | Computers online offering to bridge |
| 4 | **The hub**: room messages always; live play too as an emergency relay, on a Node hub that can take it | The hub's requests | Nothing above worked |
| 5 | **TURN** (optional, a provider or your own) | The provider's price, only for these pairs | You configured one |
| 6 | **A clear message** | — | Nothing above was possible |

Some things to keep in mind about the order:

- **Each step is used only when the one before failed**, so most players never go past step 1 or 2.
- **Room messages** (who is in the room, ready, runner, votes, chat) **always get through**, by the hub if nothing else, so two players who cannot connect still see each other in the room and are told why they cannot play together, instead of each one seeming to be in a room of its own.
- **Live play through the hub needs a Node hub, and one is enough**: the same hub signs players in and relays. With a PHP hub (shared hosting) the hub carries room messages only.
- **Steps 4 (live) and 5 do the same job**: to connect every player on every network, one of the two is enough. A game on a Node hub can do without TURN; a game on a PHP hub keeps a TURN over TLS on port 443.
- **Nothing comes after TURN** but the message.

STUN is not a relay: it only tells a player its public address, costs nothing and stays part of step 1. What Weave Relays make optional is TURN.

**What no bridge can do.** Some networks (some offices, schools and public Wi-Fi) let out only web traffic, over TCP port 443. Connections between browsers need UDP, so there no player can be a bridge: only a relay reached on port 443 works, the hub (players always reach it: it is where the game loads from) or a TURN over TLS on 443 (`turns:…:443`). The same goes when no bridge is online.

| Set-up | Who connects for live play |
|---|---|
| Direct + bridges | The great majority |
| + a Node hub as live relay | Practically everyone |
| + a TURN over TLS on 443 | Practically everyone, with a PHP hub too |
| PHP hub, no TURN | Everyone but networks that block UDP and pairs with no bridge online, who still share the room and are told why they cannot race |

A race sends about 15 KB/s per pair of players (inputs, not video), so a bridge carries a dozen pairs without its player noticing.

## TURN last, and each player's network

- **TURN only carries what no player can.** With a TURN configured, a direct link may go through it. Every 3 s each player checks how its links go; while a computer of the room reaches both players without TURN, carries fewer than four pairs and is at most 40 ms slower, it carries the pair (and keeps it while it is at most 80 ms slower, so the way does not flip), and the TURN link waits as a standby. `turn: 'direct'` keeps the direct link always.
- **Each player's network.** `probeNat` asks the hub's STUN servers once, sending nothing to anyone else: an **easy** NAT keeps one public port for every destination (most home routers), a **hard** one opens a new port for each (common on mobile data), and it also tells whether UDP is blocked and whether there is IPv6. Players tell their neighbours; `reachesHard` marks a computer that already links without TURN to a player on a hard network, which proves it can carry for players nobody else reaches. The `?net` readout and the staff panel show it.
- **Fewer retries.** A pair that fails to link tries again after 15 s, then twice as long each time, up to 5 minutes, and at once on a knock from the other side, a change of network or `retryNow()`. It used to try every 20 s, each time through the hub.
- **What a browser cannot do.** Browsers cannot open ports of their own, so native tricks (many ports at once, guessing the next port) are out of reach. Two players alone on hard networks, or on a network that blocks UDP, need the hub (fast on Node) or a TURN.

## Use it

`Weave` takes a room's `PeerLinks` and offers the same `send`, `broadcast`, `onMessage`, `onStatus` and `open`, so `Netplay`, `Chat` and your own messages work over it unchanged:

```ts
import { HubSignaler, PeerLinks, Weave, WeaveBridge, WeaveNetwork, weaveCanBridge, Netplay } from '@mesh2play/mesh';

const { iceServers } = await game.hub!.iceServers();
const rtc = { iceServers };
const signaler = new HubSignaler({ hub: game.hub!, room, peer: me, greeter: true, greeterPoll: 2000 });
const weave = new Weave({
  links: new PeerLinks({ signaler, me, rtc }),
  signaler,
  me,
  network: new WeaveNetwork({ hub: game.hub!, me, rtc }), // step 3; leave it out to use only steps 1, 2 and 4
});
weave.connectAll(await signaler.start());
weave.onRoute((peer, route) => console.log(peer, route)); // 'direct', 'bridge', 'network', 'hub', 'none'

const play = new Netplay({ links: weave, me, players: weave.live, sim, emptyInput: 0 });

// On a computer whose player allows it, offer to carry others while playing:
if (weaveCanBridge()) void new WeaveBridge({ hub: game.hub!, me, rtc }).start();
```

- `weave.route(peer)` says how messages reach a player now: `connecting` (still trying), `direct`, `bridge` (through a player of the room), `network` (through a bridge elsewhere), `hub` (room messages only) or `none`.
- `weave.open` lists every player reachable by any way; `weave.live`, those reachable for live play: race with those.
- `weave.ping(peer)` measures the round trip by the way that reaches it (for choosing hosts with `rankHosts`). In a world of sectors, [`WorldLinks`](/guide/sectors#connecting-players-to-a-world) runs one Weave under all of a player's rooms.
- `onStatus` says `open` when a player becomes reachable and `closed` only when it no longer is by any way: a direct link that fails while a bridge carries on is not a departure.
- Options: `bridge: false` (this player does not carry for others in its room), `bridgeBytesPerSecond` (64,000 by default per pair carried), `hubLane: false` (no hub lane) or `hubLane: { live: true }` (live play through the hub: only on a Node hub with long-poll and a rate limit that allows about 20 signals a second per player), `failAfterMs` (20 s: how long a pair tries before it counts as `hub` or `none`), `networkAfterMs` (6 s: when to ask the network for a bridge), `rank` (which room bridge to prefer, for example a player who is not racing).

[Platform Race](/games/platform-race) uses all of it, with a setting to stop its computer being a bridge.

## Hosting and capacity

**Nothing new to host.** Bridges run in the players' browsers; the server only has the hub. Steps 1 to 3 and the room messages through the hub work with the PHP hub on ordinary shared web hosting: bridges announce themselves as public rooms, which it already lists. Only live play through the hub (step 4) needs a Node hub, which needs hosting that runs Node programs (many web hosts do; otherwise a small VPS). Your own TURN (coturn) needs UDP, so it goes on a VPS, or you use a provider.

**How many players at once.** Estimated from the hub's measured numbers ([On a 5 € hosting](/guide/hub#on-a-5-€-hosting-or-a-raspberry-pi)), not measured with Weave Relays yet. What a hub pays for is requests:

| A player… | Node hub (long-poll) | PHP hub (no long-poll) |
|---|---|---|
| In a room (waiting or playing), as in Platform Race | ~8 requests a minute | ~34 a minute (a poll every 2 s, so handshakes arrive in time) |
| Also being a bridge | +~3 | +~30 |
| Playing through a network bridge, while it lasts | +~3 | +~30 |

- **PHP on shared hosting** (budget about 150 requests a second): roughly **250 players at once in rooms**. Plenty for a demo; the polls every 2 s are the limit.
- **Node on a small server** (about 5 €, 2 vCPU; budget about 2,000 requests a second of its measured ~7,000): roughly **10,000 players at once**, rooms, bridges and room messages included. As an emergency relay for live play, each pair costs about 40 requests a second and 30 KB/s, so a few dozen pairs at a time, not thousands.
- **coturn on that server**: bandwidth decides; about 20 TB a month carries some 250 pairs continuously, and only the pairs that find no bridge use it.

To get real numbers for your game, run `examples/bench/hub-load.ts` against your hub. With edge hubs, see [Public rooms and Weave Relays on edges](/guide/hub#edge-hubs-signalling-near-the-players).

## Not only games

Nothing in Weave Relays is about games: it carries messages between browsers. Chats, collaborative whiteboards and editors, or any web app whose users share state live can use it the same way. Keep in mind that it is made for small messages (64 KB/s per bridged pair by default: not for video, calls or large files), that bridges are other users, so an app with few people online at once leans more on the hub or a TURN, and that a bridge cannot read the messages but does see who talks to whom, when and how much: an app with sensitive data should say so, or let each user turn bridging off, as Platform Race does.

## The bridges

**Who is one.** A computer whose player allows it: `weaveCanBridge()` is false on phones and tablets (they sleep, move between networks and pay for data), and the game decides whether to ask. A `WeaveBridge` waits in a public room of its own, `pub:w1:` followed by the start of its key, so the hub lists bridges with how full each one is and needs nothing new.

**How one is chosen.** When a pair finds no way in its room within `networkAfterMs`, the player with the lower id asks the hub for bridges, takes the two least loaded and tells the other player through the hub, so both use the same ones. Both connect to the two: the first that answers carries their messages and the other stands by.

**What a bridge does.** It forwards bytes between two players only when **both** asked it for each other, so nobody can make a bridge send traffic to someone who did not ask for it. It never reads them: messages through anyone else are sealed end to end (`SealKeys`: ECDH on P-256 and AES-GCM, with the sender and the receiver bound into each message, so a bridge can neither read, change, replay nor forge them). The public keys travel through the hub, which already introduces the players and vouches for who sent each signal. A reliable message sent through anyone else arrives in order, is confirmed end to end and is sent again until it is: a bridge that goes, or the switch to another way, loses nothing (it also goes through the standby bridge, and the receiver keeps one copy). Each bridge carries at most 64,000 bytes a second per pair, at most eight pairs for one player, and 16 pairs in all (`maxPairs`): a player who finds it full gets no link, and its pair moves to another bridge. Players choose the least loaded bridges, so a full one is rarely picked.

**What the hub does.** Introduces. Not one message of a match goes through it, except in step 4.

## Healing on its own

1. **They appear**: a computer offering to bridge waits in its room, and the hub lists it.
2. **They work**: each bridged pair uses one bridge and keeps another one connected on standby.
3. **They go**: when the bridge carrying a pair closes, the standby carries at once, with no new handshake.
4. **They are replaced**: while a pair has no live way, the lower id asks the hub for bridges again, at most every 15 s. With none online, the pair uses the hub (and TURN, if there is one) and moves back to a bridge when one appears.

Direct links heal the same way. A link that gives up (a phone that changed networks or slept) closes its connection, so the other side sees it go too; and when one side starts over, the other drops the link it still had and answers the new one (`PeerLinks`).

Even if every bridge disappears at once, matches carry on one step lower and bridges come back as soon as computers are playing again. Nobody has to restart anything: the hub keeps no list of bridges of its own, only the rooms they wait in, which lapse like any room.

## Lessons from earlier peer-to-peer networks

Early Skype ran on "supernodes", users' computers that kept the network working. In December 2010 a bug in one client version made many of them crash together, the remaining ones took their load and fell too, and the service was down for about a day until the company started thousands of supernodes of its own. Later most users moved to phones, which cannot be supernodes, and in 2012 the supernodes moved to the company's servers. libp2p, the network stack of IPFS, keeps its relays on a short leash for a different reason: a relay carries other people's traffic, so its connections are limited and meant only as a step towards a direct one.

| Risk | How Weave Relays avoid it |
|---|---|
| A buggy version takes the nodes down together | A bridge only forwards sealed bytes between two players who asked for each other, so nothing inside a message can crash it. The protocol has a version in its rooms' names (`w1`): a new one starts with new rooms, never mixed with the old ones |
| Overload spreads from node to node | A bridge takes a fixed number of pairs and links nobody beyond it, each pair has a byte budget, and what goes over it is dropped instead of piling up. Pairs that find no room move one step down. Worse service, never a collapse |
| Everyone reconnects at once after a failure | Polls back off with jitter after errors; a pair asks for new bridges at most every 15 s |
| The network cannot work without them | Bridges are an extra layer: direct connections, the hub and TURN work without them |
| Recovering needs people to intervene | Running matches go on without the hub (tested), bridges in a room work between its players alone, and the hub's only trace of bridges is their rooms, which fill again with the computers still online |
| Phones cannot be nodes | They are not bridges. With few computers online, steps 4 and 5 cover the gap |
| A node used as a free proxy | A bridge carries only between two players who both asked for it, only this protocol, within a byte budget |
| A node that reads, forges or delays | Sealed end to end, so it can neither read nor forge; one that goes away is replaced by the standby. A bridge that only delays is not measured yet |

## The record and the switches

`onRoute` reports every change of the way to each player: send it to your logs to see how links are made (direct, bridge, network, hub, failed). A `WeaveBridge` counts the pairs it joined and the bytes it carried (`bridge.stats`), and the hub's request log shows who joined which bridge's room (`pub:w1:…`) and when. A game can show a player how much it has bridged; rewarding it is up to the game. To see every player's ways from the hub, send `describeConnections` with `HubSignaler.setInfo`: see [Who is online](/guide/operations#who-is-online).

To turn network bridges off, without publishing anything, on the hub (or edge) where their rooms are, limit their rooms to one player: `roomLimits: { 'pub:w1:': 1 }` in Node, `'room_limits' => ['pub:w1:' => 1]` in PHP. A bridge alone in its room carries nobody, and pairs fall back to the other steps. `WEAVE_QUEUE` is the queue these rooms belong to.
