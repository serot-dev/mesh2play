# @mesh2play/weave

The network of the players: direct links and ways through others, who is near in an open world, trees many follow, signalling, chat, voice, and a simulated network for tests. Underneath, transports with a reliable and an unreliable lane (WebRTC, WebSocket, WebTransport, memory), which also serve a game that has a server of its own.

[`joinWorld`](/packages/mesh2play) puts all of it together: use this package directly for a network of your own. The ideas are in [Weave](/guide/weave), [The player mesh](/guide/mesh-network), [The open world](/guide/open-world) and [Networking & UDP](/guide/networking).

```bash
npm i @mesh2play/weave ws   # ws only on a server of your own
```

| To | Use |
|---|---|
| Link the players of a room, directly or through others | [`PeerLinks`](#peerlinks), [`Weave`](#weave-and-the-game-s-mesh) |
| Signal those links | [`HubSignaler`](#hubsignaler), or [codes passed by hand](#signalling-with-no-server) |
| Know who is near, with no rooms | [`Areas`](#areas-who-is-near-in-an-open-world) |
| Send something to a crowd, and count what it sends | [`Topic`, `DualTopic`](#topic-something-many-follow) |
| Talk | [`Chat`](#chat), [`VoiceChat`](#voicechat) |
| Test on a network that fails, the same way every time | [`SimNet`](#simnet-a-simulated-network-the-same-every-time) |
| Keep a player that is always there | [`AnchorDoor`, `AnchorLink`](#anchors) |
| Reach a server of your own | [Transports](#transports) |

## PeerLinks

All direct connections of one player in a room: the lower id starts each handshake, newcomers are accepted, dropped links reconnect. `iceServers` (STUN, and TURN if any) come from the hub: [STUN and TURN](/guide/hub#connecting-players-over-the-internet-stun-and-turn).

```ts
const { iceServers } = await hub.iceServers();
const links = new PeerLinks({ signaler, me, rtc: { iceServers } });
links.connectAll(await signaler.start());
links.onMessage((from, msg) => {}); links.broadcast(msg, { reliable: false }); links.open;
await links.stats(peer); // { path: 'local' | 'public' | 'turn' | 'anchor', rtt?: ms, relay?: 'udp' | 'tcp' | 'tls' }
links.sameNetwork(peer); // seen at this player's public address: behind one router
```

Through TURN, `relay` says how this player reaches the server: `'tcp'` or `'tls'` (its network blocks UDP) makes every lost packet hold up the rest. A link that fails to open is tried again by `connectAll` after `retryBaseMs` (15 s), twice as long after each failure up to `retryMaxMs` (5 min), and at once on a knock, a network change or `retryNow(peer?)`; `retryAt(peer)` says when. Messages to the same player in the same turn go as one (`pack`, default on; a fast one up to about 1 KB, so it is not split on the way); a peer of 0.4 cannot read them. While this player's upload is full (`links.full`), an unreliable message waits and a newer one with the same `key` replaces it: [When a player's upload is full](/guide/weave#when-a-player-s-upload-is-full).

`probeNat({ iceServers })` finds out this player's network from the STUN servers alone (`{ mapping: 'easy' | 'hard' | 'unknown', udp, ipv6 }`, kept 10 minutes, asked again when the network changes; null without WebRTC); `classifyNat(candidates, servers)` is the rule it applies. `deviceKind()` tells a phone (`'m'`), a tablet (`'t'`) and a computer (`'p'`); `canCarry()` is true on computers (and servers), which carry for others and keep more neighbours. `PeerLinks.has(peer)` says whether a link is open or opening; `drop(peer)` closes one on purpose (not a failure: no wait after it).

## Weave and the game's mesh

`Weave` wraps the `PeerLinks` with the same surface, so every player of a room reaches every other one: directly, through another player linked to both (of the room, or a neighbour on the game's mesh), and through the hub for room messages. Messages through anyone else are sealed end to end (`SealKeys`). See [Weave](/guide/weave).

```ts
const signals = new SignalerSet({ fallback: 'mesh' });
signals.add('room', roomSignaler);
signals.add('mesh', meshSignaler); // the hub's room m:<game>
const relay = new SignalRelay(signals); // the links' signals: through the mesh when they can
const links = new PeerLinks({ signaler: relay, me, rtc });
const netmap = new Netmap();
const weave = new Weave({ links, signaler: signals, relay, sign, me, netmap, nat: probeNat({ iceServers }), member: (p) => inRoom.has(p) });
const mesh = new GameMesh({ lobby: meshSignaler, links, weave, netmap, me, onPresence: (p) => signals.saw('mesh', p) });
await mesh.start();
weave.route(peer); weave.live; weave.onRoute((peer, route) => {});
```

- `Weave`: `member` says who is a player of the scene (the others linked are mesh neighbours: they carry and are carried, but never get the scene's messages); `pass` lets through, from anyone, the messages of a layer above (a newcomer asking for its place in the open world). `connect(peer)` and `release(peer)` keep one more player or stop keeping it (an area neighbour); `tidy()` forgets those no longer members after a change of scene and returns them. `nat` (`probeNat`) and `netmap` are told to the neighbours (`weave.nat`, `weave.reachesHard`). With `turn: 'last'` (default) a pair whose direct link goes through TURN is carried by a computer linked to both without it, not busy and at most 40 ms slower; `detours` (default on) takes a computer much faster than the direct path; after `meetAfterMs` (6 s) with no live way, a player introduces the other to up to two of its neighbours (nearest to both on the Netmap, proven carriers first), who carry the pair. `isMember(peer)`, `inUse(peer)` (a link the room needs), `computer` overrides `canCarry()`, `placeOf` gives a player's Netmap place from its presence note (`weave.placeOf(peer)`: that, or what a neighbour told; `weave.rttOf(peer)`: the round trip last measured on its link; `weave.pathOf(peer)`: which way it went, `'local'` on this player's network; `weave.computer(peer)`: whether it is a computer, as it says once linked). With `sign` (the device key's signature; `verify` defaults to `verifyValue`) and `relay` (a `SignalRelay` around the hub's signaller, given to the `PeerLinks`), a link to a player that one of this player's links reaches opens through that player: each sealing key goes signed once per page, the signals sealed; the hub when nobody is linked to both or nothing came back in 1.5 s. `carrySignals: false` passes on no other player's signals (`bridge: false` alone still does).
- `GameMesh` keeps the neighbours: the nearest computers on the Netmap from the mesh room's public notes (four on a computer, two on a phone), one at random, a calm swap every 30 s, unused links to players outside the room closed after a minute, `maxLinks`. In a big mesh (more than 50 in its room) it reads the presence every two minutes while every neighbour is linked, at once when one is missing.
- `Netmap` is this player's place (Vivaldi coordinates with heights): `observe(peer, rtt, theirPlace, theirError)`, `coord`, `error`; `estimate(a, b)` predicts a round trip; `coordText` and `parseCoord` write and read it in a note, `validCoord` checks one told by someone else.
- `SignalerSet` joins several signalling rooms into one signaller: each signal goes to the room where its addressee was seen (`saw`), else to the `fallback`; `remove(name)` stops using one.
- `publicNote(note)` is the part of a presence note other players get from the hub (`PUBLIC_NOTE_KEYS`: device, network, proven carrier, place).

## HubSignaler

`Signaler` for `RtcPeer` over the hub's HTTP API, with adaptive polling.

```ts
const signaler = new HubSignaler({ hub, room: 'eu-12', peer: device.publicKey });
const peers = await signaler.start();
```

`size`: how many are in the room, as the hub said at the last `start()`. `greeter` may decide by it: `greets(me, room, size, computer)` is what `joinWorld` uses, everyone in a small room and about 16 of the computers in a big one (the same for an hour, never a phone), so a big world does not cost the hub a poll every few seconds from each player.

`carry(other)`: polls another room of this player on the same hub in this one's polls (`also`): one request instead of two. `joinWorld` has the game's mesh room carry its scene. While those polls cover it and it is idle, `other` does not poll by itself; it does during a handshake of its own and whenever the hub did not take both rooms (a hub from before 0.5).

## Signalling with no server

`ManualSignaler` exchanges the WebRTC handshake as short codes (copy/paste, QR, chat). See [Games without a server](/recipes/serverless).

```ts
const sig = new ManualSignaler('ana');
const peer = new RtcPeer({ signaler: sig, remote: 'ben', initiator: true });
await sig.settled(); show(sig.export()); sig.import(replyCode);
```

## Areas: who is near in an open world

`Areas` finds the players near this one with no rooms, sectors or servers: each player is a point, the map splits into cells around the players (Voronoi), and each one links only with those whose cells touch its own and those within sight. A neighbour that sees someone come near introduces it. A newcomer asks any player of the open world (`contacts`) for its place; the question is passed on to whoever is nearer to it until no one is, and that player welcomes it with the players around. Places go with their speed, so walking straight costs one message a second. See [The open world](/guide/open-world).

```ts
const areas = new Areas({ me, links, contacts: () => worldPlayers });
areas.onSight((peer, seen, why) => console.log(peer, seen, why)); // why: 'far' or 'left'
// every frame, and pass it every message tagged AREA_TAG:
areas.place({ x: hero.x, y: hero.y }, 300);
areas.tick();
for (const w of areas.audience()) links.send(w.id, myState); // w.full: it looks at this player
areas.focus([target]); areas.touch(attacker); areas.inSight; areas.neighbours; areas.where(peer);
```

`links` needs `send`, `connect` and `release` (any transport; `mesh2play` uses its own). In a crowd a player sees only its nearest `most` (16), plus whom it focuses and dealt with in the last 5 s (`touch`), and tells its neighbours whom it sees: `audience()` is who sees this player; `full` is set by those that look at it: their 6 nearest (`nearest`), their focus and those they dealt with. `leave()` tells the neighbours at once. A neighbour introduces the players nearest to the other first (its nearest again every 2 s), and `hear(peer, place, speed)` takes where a neighbour sees a player now (`mesh2play` feeds it the crowd's digests): in a crowd of hundreds, each one learns in time which are nearest. With `grain`, this player's place is told rounded to it and with no speed; `place(at, sight, eyes)` also tells what it sees with, and `where(peer)` gives the others' (for a game that hides players). `delaunayNeighbours(points)` gives the cells' neighbours by index.

## Topic: something many follow

A tree for something many players follow at once (a boss, a scoreboard, a document): what its root publishes goes down, signed by the root, each player passing it on to a few (8 on a computer; a phone takes fewer, and a computer takes a phone's place nearer the root); what the players send goes up, so the root hears a few messages whatever the crowd. A newcomer asks its neighbours in the tree for a place, else the root, which sends it down to where there is room (spread at random by how much); a player never takes an ancestor as its parent, and one whose parent goes asks its grandparent first. See [Something many follow](/guide/open-world#something-many-follow-a-boss-a-scoreboard-a-document).

```ts
const boss = new Topic<BossState>({ me, name: 'boss:1', root: ownerId, links, near: () => neighbours, sign, verify: verifyValue });
boss.onData((state) => draw(state));
boss.add(25); // this player's total grows
boss.onTotal((all, added) => hurt(added)); // at the root: each player's growth, each hit once
// every message tagged TOPIC_TAG: boss.receive(from, msg); a closed link: boss.gone(peer); a few times a second: boss.tick()
```

What goes up:

| | `add(n)`: totals | `set(v)`: values |
|---|---|---|
| For | Hits, points, votes cast: what must be exact | Where players are, a vote they may change, a level |
| How | Each player's running total, signed by it. Every player passes on the newest it got of each; the root keeps the highest of each | Each player's part combined on the way (`reduce`: `'sum'`, `'max'`, `'min'`; numbers, or numbers by key) |
| When one goes | Its children send again what they passed on in the last 10 s; each player sends its own again every 4 s while it changes. Nothing counts twice: exact | Right again a moment later; not exact meanwhile |
| A liar on the way | The root checks each total before counting it (at most `checks` a second; the rest wait their turn). The child it came from is told, and from then on checks every total it passes on (so does each honest one below, down to the forger); the one that forges again is let go and refused for 10 minutes | Can change what it passes on: never for what must be right |
| At the root | `onTotal(fn(all, added))`, `totalOf(player)` | `onValue(fn(value))` |

What goes down: the newest only (a state), or with `ordered` every message in order (a chat, a document's edits): each player keeps the last 256, and one missed is fetched from the parent (`onGap(from, to)` when it is too old). `cell` gives this player's cell, and the root sends everyone the count per cell once a second (`census`). `move()` leaves the parent for another (not asked again for a minute). `spare` lets a player take others beyond its `fanout` when the tree has no room left anywhere else. `depth`, `size`, `parent`, `children`, `peers` (the links it needs), `latest`, `run` and `seq`, `leave()`.

`links` needs `send`, `connect` and `release`. Totals and data are only as trusted as the keys: pass `sign` (this player's device key) and `verify`; with `verifyLater` (`verifyValueLater`) too, the root checks what comes up away from the page's thread, so a crowd's totals never hold a frame. `reduceValues(how, a, b)` is the combining `reduce` does.

**Messages to the root** (`tell(data)`, heard at the root with `onTell(fn(by, data, id, signature))`): an action on what the tree is about, signed by its sender, up the tree (both trees with `DualTopic`); the root hears it once. A relay passes on 20 a second from each player (bursts of 40), a player without a place keeps 64 for two seconds, and one bigger than 2 KB of JSON is refused. This is how a crowd acts on a shared thing.

**A root that changes** (`roots`, a `TopicRoots`: what `World.shared` with `crowd` gives, the committee's mandates). Whoever owns the tree checks every proof of who the root is now (`take(proofs)`: `root`, `kept`, `old`, `gap` or `bad`) and calls `rerooted()` when it changed. The proof goes down the tree, to every player that joins, and to a neighbour that asks with an older one; one that skips a change asks for those it missed (`since(run)`). The tree stays: the new root leaves its place and keeps those below it, those just below the old root ask its heirs first (`heirs()`, told by the root to its children), every player sends its own total again (the new root counts only what was not counted), and only what the new root signs is taken from then on. A player that has heard nothing from its root for 3 s asks its neighbours whether there is a newer one; each player tells its children its way to the root every second (one that heard it before it knew the new root would otherwise wait); one without a place asks its neighbours every second, and one it could not even reach is left alone for 5 s. `rootFanout`: how many it takes while it is the root. A player that becomes the root counts its own total too (what it added went up to the old root). With 400 players, the whole crowd followed a new root within a second of it being chosen, every total exact.

**Neighbours in another tree** (`probeMs`, with `roots` and `near`): every 3 s (every second in its first ten) each player tells one neighbour at random which root it follows. One that follows another (a change it missed, or a second committee for the same thing that started apart) is shown this player's proofs and shows its own back, so `roots` sees both; `MandateRoots` tells its leader of a better one (`onRival`), which gives way to it. 0 turns it off; `DualTopic` does it from one tree only.

**Trees by latency** (`distance(a, b)`: the round trip between two players in ms, as the Netmap tells it; `World` gives it). A player with no room sends a newcomer to its children nearest it. Every 15 s or so, a player that gets things later than it would straight from the root, by 20 ms and a fifth at least, sends a search up its own links to the root, which sends it down, each time to the child through which things would reach it soonest, until one with room offers it a place, back the way the search came (it links with it then: nobody links with anyone on another's word). It moves there only if things still come sooner by that much, once a minute at most, taking those below it along; after looking in vain it waits longer each time (up to five minutes). Each player passes on 10 searches a second at most. Players on two continents (10 ms one way within one, 60 ms across), 400 in the tree: the slowest twentieth got what the root publishes in 130 ms or more, and in 80 ms at most with `distance`; one in seven moved, one more in the minute after.

### DualTopic: through two trees

The same, through two trees at once: each player passes things on in one of them only and is a leaf in the other. A player that goes, stalls or lies sits on one way of each player at most, so what the root publishes still arrives by the other way at once, every player's total still reaches the root, and one tree that stays behind the other for under a second (a parent that lags or holds things back) is left for another place there. A tree that loses so many relays it has no room left is carried by its leaves too (`spare`: each takes as many as in its own tree) until it has. Twice the messages down; totals are signed and checked once. `mesh2play` uses it unless told otherwise.

```ts
const boss = new DualTopic<BossState>({ me, name: 'boss:1', root: ownerId, links, sign, verify: verifyValue });
```

With `roots`, the root (whoever it is) passes things on in both trees, and `rerooted()` moves both. With `treeRoots`, each tree has its own root (a committee's leader one, its substitute the other: `World.shared` with `crowd`): each publishes in its own (`rootOf(i)`, `messageOf(i)`: its last message as it signed it, for another to pass on), `onData` gives the root each thing came from, and the game takes the newest of the two. The root of one tree is a leaf in the other (`Topic.leafWhen`: it takes nobody new there and, 3 s after becoming the root, once the other has mended, lets those below it go one at a time), so one player going never takes both trees from those below it. A root that stays the root in a new run (a substitute that now leads) keeps everyone where they are. A proof of another root in the same run is shown to whoever asks with the root it knows.

With 200 players passing on to 3 each, a relay's network going without a word every half second: with one tree 11 % of the messages reach a player more than 0.4 s late (those below it wait until they notice); with two, 0.04 %.

## Probe: who is still there

Finds the way SWIM does whether the players this one is linked with are still there. Any message is a sign of life; a link silent for a second gets a ping every 200 ms; with no answer, two players linked with both are asked to ping it too. No answer at all: down. An answer only through them: the player is there, but this link is broken. A player whose network went is found within about two seconds (WebRTC takes from several to thirty), a link that loses a third of its messages is never taken down (it asks more pings the more a link loses), and a link that talks costs nothing. `Weave` runs one on its links (`probe: false` to turn it off) and drops a link it finds down. Its messages carry `PROBE_TAG`.

```ts
const probe = new Probe({ me, links, through: (peer) => linkedWithBoth(peer) });
links.onMessage((from, msg) => probe.receive(from, msg) || game(from, msg));
probe.onDown((peer, alive) => links.drop(peer)); // alive: reach it through another player
setInterval(() => probe.tick(), 200);
```

## Anchors

A player with an address of its own, always there: see [Anchors](/guide/anchors), and [`@mesh2play/anchor`](/packages/anchor) to run one. Its links need no signalling: a WebSocket on which each side proves its key.

```ts
// a player: PeerLinks opens this link in place of a WebRTC one
const links = new PeerLinks({ signaler, me, direct: (p) => (p === anchor.key ? new AnchorLink({ url: anchor.url, anchor: anchor.key, me, sign }) : undefined) });
const weave = new Weave({ links, signaler, me, sign, isAnchor: (p) => p === anchor.key });
// the anchor, over a `ws` server
const door = new AnchorDoor(wss, { me: anchor.key, sign, refuse: (player) => banned.has(player), maxLinks: 2000 });
door.onLink((player, channel) => anchorLinks.adopt(player, channel));
```

`Weave` asks an anchor which players it reaches (it is told again as that changes), tries it first to open a link, and has the pairs that cannot link meet on it. With `anchor: {}` it is the anchor's side.

## Chat

Text between connected players: channels, whispers, mutes, and every receiver drops lines too long, floods, control characters, blocked senders and what your filter refuses. See [Chat](/recipes/chat).

```ts
const chat = new Chat({ links, blocked: (k) => blockedKeys.has(k) });
chat.onLine((l) => show(l.from, l.channel, l.text));
chat.say('party', 'ready');
```

For messages kept by the hub (friends, guild, party, public channels), `ChatInbox` reads only when there is news: nothing while closed (it follows the `mail` hint of a `HubSignaler` made with `mailHints: true`, see `onMail`), and 3–30 s with backoff while open. See [Keeping chat light](/recipes/chat#keeping-chat-light-chatinbox).

## VoiceChat

Voice player to player over WebRTC audio, with the game's signaling: only players who joined each other talk, `mute()` for push-to-talk, `privacy: 'relay'` to hide addresses, `proximityVolume(distance)` to fade with distance. See [Voice](/recipes/voice).

## SimNet: a simulated network, the same every time

Runs players in one process on a simulated network, the same way every time for the same seed, and injects the faults a real game meets: a player whose game closes (`crash`: its links close at once), one whose network goes without a word (`vanish`: the others notice after `detectMs`, as with WebRTC), a network split in two (`split`, `heal`), a slow player (`slow`), a burst of loss (`lossBurst`), a player that changes or drops what it sends (`tamper`). A fault found once is found again with the same seed, so it can be fixed where it starts.

```ts
const sim = new SimNet({ seed: 7, latency: { base: 30, jitter: 20 }, loss: 0.02, openMs: 300, detectMs: 5000 });
const links = sim.add('ana'); // send, connect, release, hold, unhold, onMessage, onStatus, peers
sim.at(2000, () => sim.vanish('ben'));
sim.run(10_000, (t) => tickEverything(t)); // every 10 ms of simulated time
```

The arena (`examples/arena/run.ts`) runs the same for the same `ARENA_SEED`: device keys from the seed, the hub on the simulated clock.

## Transports

The same messages over any of them: reliable and in order, or fast and maybe lost.

### Common interfaces

- **`Connection`** (server side): `send(msg, { reliable? })`, `onMessage`, `onClose`, `close`, `meta`, `kind`.
- **`ClientChannel`** (client side): `send(msg, { reliable? })`, `onMessage`, `onStatus`, `close`, `status`, `kind`.

Your game code is the same for every transport.

### Codecs

```ts
import { jsonCodec } from '@mesh2play/weave';
import { msgpackCodec } from '@mesh2play/weave/msgpack'; // apart: only who uses it carries it

jsonCodec;        // readable, for debugging
msgpackCodec();   // binary, recommended in production
```

### WebSocket

```ts
// server
const wss = new WebSocketServer({ server: httpServer, path: '/ws', maxPayload: 4096 });
const transport = new WsServerTransport(wss, {
  codec: msgpackCodec(), allowedOrigins: ['https://mygame.com'], maxMessageBytes: 4096, heartbeatMs: 15000,
  authenticate: async (req) => (await auth.authenticate(readCookie(req.headers.cookie, 'sid'))) ?? null,
});
// client
const ws = new WebSocketClient(`wss://${location.host}/ws`, { codec: msgpackCodec() });
```

Rejects bad origins (4003) and unauthenticated clients (4001), drops oversized messages, closes dead connections, and the client reconnects with backoff (not after 4001/4003). The server's `ws` limit (`maxPayload`) is set to `maxMessageBytes`, so `ws` never buffers more. The types of this package (and of `mesh2play`, which re-uses them) name the browser's WebRTC types (`RTCPeerConnection`, `MediaStream`): a server project that imports them needs `"lib": ["ES2022", "DOM"]` or `skipLibCheck`. The server side of `ws` is typed by shape, so a browser build needs no `@types/node`. In Node before 22 (no global `WebSocket`), pass the client one: `new WebSocketClient(url, { WebSocketImpl: WebSocket })` with `import { WebSocket } from 'ws'`.

### WebTransport (HTTP/3, UDP)

```ts
// server (Node: @fails-components/webtransport)
const transport = new WebTransportServerTransport({ sessions: h3.sessionStream('/game'), codec, authenticate: (t) => tickets.redeem(t) });
// client
const wt = new WebTransportClient('https://game.example.com:4433/game', { codec, ticket: getTicket });
wt.send({ t: 'pos', x, y }, { reliable: false });   // datagram
```

Reliable messages use a length-prefixed stream; unreliable ones use datagrams (≤ 1100 bytes, larger ones go reliable automatically).

### WebRTC (P2P)

```ts
const relay = new SignalingRelay((from, to) => allowed(from, to));       // server
const peer = new RtcPeer({ signaler, remote: 'node-7', initiator, iceServers }); // peers
```

Two data channels: `reliable` (ordered) and `fast` (unordered, no retransmits). The relay stamps the real sender, so peers cannot spoof each other.

A message bigger than 16 KiB goes in numbered pieces on the reliable channel and is put together on the other side (browsers take 64 to 256 KiB in one message), up to 8 MiB; a bigger one is not sent. `send` never throws: a message the channel will not take (closing, its buffer full) is dropped, as on a link that went.

The status turns `open` only when **both** sides are: each says so on its reliable channel as soon as it opens and waits to hear the other, so a message sent the moment `open` fires is never lost because the other side was still opening. A peer of 0.3.0, which does not say so, is taken as open after 1.5 s.

`Negotiator` is the signalling half of a WebRTC connection (offer, answer, candidates, IP privacy), shared by `RtcPeer` and `VoiceChat`; `sameNetwork` says whether both sides were seen at one public address (behind one router; never with `privacy: 'relay'`); signals carry an optional `ch` so several connections to the same peer stay apart. An `RtcPeer` not open after 3 s, and again after 8 s, sends again what may have been lost on the way (`resend`: its offer or answer and its candidates; `knock`: "I am here" to the side that offers), and the same offer arriving twice gets its answer again.

### connectBest

```ts
const net = await connectBest({ codec, webTransport: { url, ticket }, webSocket: { url }, timeoutMs: 3000 });
```

Either way it reconnects by itself after a drop. While disconnected, reliable messages wait (up to 100) and unreliable ones are dropped: an old position sent late is only wrong.

### Memory transport

```ts
const server = new MemoryTransport<Meta>({ latencyMs: 40, unreliableLoss: 0.05 });
server.onConnection((c) => router.attach(c));
const bot = server.connect({ accountId: 'bot-1' });
```

For tests, bots and benchmarks, with simulated latency and packet loss on the unreliable lane.

### MessageRouter

```ts
import { z } from 'zod';

const router = new MessageRouter<Meta>({
  burst: 30, perSecond: 20, maxStrikes: 20,
  now: () => Date.now(),            // or the game clock for faster-than-real-time sims
  onReject: (conn, reason, detail) => log.warn({ who: conn.meta, reason }),
});
router.on('chat', z.object({ t: z.literal('chat'), text: z.string().max(200) }), (conn, msg) => chat.say(conn.meta, msg.text), 3); // costs 3 tokens
transport.onConnection((conn) => router.attach(conn));
```

Rejections: `malformed`, `unknown_type`, `invalid`, `rate_limited` (add a strike) and `handler_error` (no strike — it is your bug).

A schema is anything with `safeParse` (`MessageSchema`): a Zod one fits as it is, and the package does not depend on Zod.

### TicketIssuer

```ts
const tickets = new TicketIssuer(process.env.TICKET_SECRET!, 30_000);
const t = await tickets.issue(accountId);     // over HTTPS, cookie-authenticated
await tickets.redeem(t);                      // → accountId once; null if forged, expired or reused
```

### FloodWatch

Tells a player its line is being flooded (most peers losing half their packets for two seconds), to report it. See [Security](/guide/security#players-ip-addresses-at-no-cost).

### Framing and limits

`frame(bytes)` / `FrameReader` implement `[u32 length][payload]` framing with a maximum frame size, used by stream transports.

## Other helpers

| Export | What it is for |
|---|---|
| `BaseConnection`, `Listeners` | Building blocks for writing your own transport (listener lists with unsubscribe). |
| `encodeBytes(codec, msg)` | Encodes with any codec and always returns bytes, for binary transports. |
| `DEFAULT_MAX_FRAME`, `DEFAULT_MAX_DATAGRAM` | Default size limits of a stream frame and of a datagram (see [Framing and limits](#framing-and-limits)). |

[Full API →](/api/)
