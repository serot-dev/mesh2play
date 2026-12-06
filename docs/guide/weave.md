# Weave Relays: the players carry the game

> **Status: design, being built in stages** (see [Stages](#stages)). This page is the plan the code is written against; each part is marked done as it ships.

Two players who cannot reach each other directly are the hardest case of any peer-to-peer game. A home router that blocks incoming connections, a phone on mobile data behind its operator's shared address: the direct connection fails, and the usual answer is a TURN server that relays the traffic, paid for by whoever runs the game.

**Weave Relays** is Mesh2Play's answer: the players themselves carry the traffic for the few who cannot connect, through small, short-lived **bridges** that appear, disappear and replace themselves while people play. The hub only introduces them. TURN stays available as a last resort, but a game does not need it to work.

## How a connection is made

Every link between two players tries these in order, and moves to the next only when the one before failed:

| | Way | What it costs | Used when |
|---|---|---|---|
| 1 | **Direct** (WebRTC, with free public STUN servers to learn each player's public address) | Nothing | Almost always |
| 2 | **Bridge in the room**: a third player already connected to both passes their messages | Nothing; the third player sends a few KB/s more | Rooms of three or more |
| 3 | **Bridge from the network**: a player elsewhere in the game, picked by the hub | Nothing; the bridge sends a few KB/s more | Enough players online on computers |
| 4 | **The hub as an emergency relay** (Node hub only, capped) | The hub's bandwidth, for a few pairs | Few players online, nothing else worked |
| 5 | **TURN** (optional, a provider or your own) | The provider's price, only for these pairs | You configured one |
| 6 | **A clear message** | — | Nothing above was possible |

Some things to keep in mind about the order:

- **Each step is used only when the one before failed**, so most players never go past step 1 or 2.
- **Step 3 needs a Node hub, and one is enough**: the same Node hub signs players in and relays. With a PHP hub (shared hosting) step 3 is skipped, unless you add a small Node service next to it that only relays.
- **Steps 3 and 4 do the same job**: to connect every player on every network, one of the two is enough. A game on a Node hub can do without TURN; a game on a PHP hub keeps a TURN over TLS on port 443.
- **Nothing comes after TURN** but the message: the hub does not come back in.

STUN is not a relay: it only tells a player its public address, costs nothing and stays part of step 1. What Weave Relays make optional is TURN.

**To connect everyone.** Steps 1 to 3 connect the great majority. For the rest, step 4 **or** step 5 is enough, not both. Step 4 needs a Node hub: one hub does both jobs, so no second hub is needed; with a PHP hub, step 4 takes a small Node service of its own beside it, or it is skipped. A TURN for step 5 should also listen with TLS on port 443 (`turns:…:443`): some networks (some offices, schools and public Wi-Fi) let out only web traffic, and there no player can be a bridge. Nothing comes after TURN but the message.

The **room's state** (who is in it, ready, runner, votes, chat) always also travels through the hub, so two players who cannot connect still see each other in the room and are told why they cannot race, instead of each one seeming to be in a room of its own.

A race sends about 15 KB/s per pair of players (inputs, not video), so a bridge carries dozens of pairs without its player noticing.

## The bridges

**Who can be one.** Nobody declares itself a bridge; it has to show it. A browser becomes eligible when it has opened direct connections with enough different players and has been online steadily for a while. Only computers (phones sleep, move between networks and pay for data), and only if the player allows it.

**How one is chosen.** The hub keeps a short list of eligible bridges, which lapses on its own like room presence. A pair that cannot connect asks the hub; the hub offers three bridges with spare capacity and a compatible version; the pair measures the round trip through each and keeps the fastest, plus a second one on standby. In a room, a player who is not racing is preferred to one who is, since a rival could slow the others' messages down.

**What a bridge does.** It forwards bytes. It does not read them or interpret them: messages are encrypted and signed end to end between the two players, with keys derived from the ones they already have. Each bridged session carries a permit signed by the hub (which two players, until when, how much traffic); a bridge refuses anything else, and anything beyond its declared capacity.

**What the hub does.** Introduces. Not one message of a match goes through it (except in step 4).

## Healing on its own

Bridges are small and replaceable on purpose. The cycle:

1. **They appear**: a computer that has been connecting well tells the hub it can carry traffic.
2. **They work**: each bridged pair has an active bridge and a standby one, and keeps measuring both.
3. **They go**: a bridge that closes or gets slow is replaced by the standby at once, and the pair asks for a new standby.
4. **They are replaced**: the hub picks the new one among those still there. If there are none, the pair moves down a step (the hub, TURN, the message) and back up as soon as bridges appear again.
5. **They are watched**: when many bridges fail at once, the hub suspects a version or an area, stops handing those out and writes it down.

Even if every bridge disappears at once, matches carry on one step lower and bridges come back as soon as computers are playing again. Nobody has to restart anything.

## Lessons from earlier peer-to-peer networks

Early Skype ran on "supernodes", users' computers that kept the network working. In December 2010 a bug in one client version made many of them crash together, the remaining ones took their load and fell too, and the service was down for about a day until the company started thousands of supernodes of its own. Later most users moved to phones, which cannot be supernodes, and in 2012 the supernodes moved to the company's servers. libp2p, the network stack of IPFS, keeps its relays on a short leash for a different reason: a relay carries other people's traffic, so its connections are limited and meant only as a step towards a direct one.

| Risk | How Weave Relays avoid it |
|---|---|
| A buggy version takes the nodes down together | A bridge only forwards bytes, so nothing inside a message can crash it. A new version starts as a bridge for a small share of players; if its failures go up, the hub stops using it, with no new release needed |
| Overload spreads from node to node | Every bridge declares its capacity and **refuses** beyond it instead of falling over; the hub never assigns beyond it; pairs that find no room move one step down. Worse service, never a collapse |
| Everyone reconnects at once after a failure | Retries wait longer each time, with jitter; the hub hands out bridges at a capped rate |
| The network cannot work without them | Bridges are an extra layer: direct connections, the hub and TURN work without them |
| Recovering needs people to intervene | Running matches go on without the hub (tested), bridges in a room are arranged between its players, and the hub's list of bridges lapses on its own, so a restarted hub fills it again from the players still online |
| Phones cannot be nodes | They are not bridges. With few computers online, steps 4 and 5 cover the gap, and the record shows how many bridges there are before it becomes a problem |
| A node used as a free proxy | Only sessions with a permit signed by the hub, only this protocol, with a speed cap |
| A node that reads, forges or delays | End-to-end encryption and signatures; a bridge that delays is noticed in the round trip, the pair moves to the standby, and the record keeps it |

## The record

The hub keeps, for a few days, how every link was made (direct, bridge in the room, bridge from the network, hub, TURN, failed) and every bridged session (who helped whom, how long, how much traffic, why it ended). It is there to investigate problems, to spot bridges that fail or cheat, and to know how much TURN a game really needs. A game can also show a player how much it has bridged; rewarding it is up to the game.

## Switches

The hub's configuration can turn bridges off, turn the hub's emergency relay off or cap it, and require a minimum client version for bridges, all without publishing a new version of the game.

## Stages

1. **Measure, record, and the room through the hub**: how each link was made, the record, and the room's state over the hub with a "could not connect to X" message.
2. **Bridges in a room.**
3. **Bridges from the network**, picked by the hub, with permits, standby bridges and self-healing.
4. **The hub as an emergency relay** (Node hub).

Until a stage ships, the step it adds is skipped.
