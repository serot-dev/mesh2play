# @mesh2play/mesh

The player mesh runtime. Read [The player mesh](/guide/mesh-network) and [Few players, solo & offline](/guide/offline) for the concepts.

```bash
npm i @mesh2play/mesh
```

## MeshNode

Transport-agnostic overlay node: gossip, routing/relays, RTT, dead-peer detection.

Gossip is repaired: every ping period each node lists the messages it got recently (`ihave`) and neighbours ask for the ones they missed (`iwant`). Every node still gets each message with 30% packet loss (tested). Set the window with `repairMs`, or `0` to turn it off. Malformed messages from peers are dropped and count as a strike; `isMeshWire()` is the same check for your own adapters.

```ts
const node = new MeshNode({ id, transport, now: () => performance.now(), maxPeers: 12 });
node.addPeer(other); node.publish('topic', data); node.sendTo(farId, data); node.tick();
// signed gossip (recommended): every node publishes with its key and drops anything unsigned or forged
new MeshNode({ id: keys.publicKey, identity: keys, requireSigned: true, transport, now });
```

## PeerLinks

All direct connections of one player in a room: the lower id starts each handshake, newcomers are accepted, dropped links reconnect. `iceServers` (STUN, and TURN if any) come from the hub: [STUN and TURN](/guide/hub#connecting-players-over-the-internet-stun-and-turn).

```ts
const { iceServers } = await hub.iceServers();
const links = new PeerLinks({ signaler, me, rtc: { iceServers } });
links.connectAll(await signaler.start());
links.onMessage((from, msg) => {}); links.broadcast(msg, { reliable: false }); links.open;
await links.stats(peer); // { path: 'local' | 'public' | 'turn', rtt?: ms, relay?: 'udp' | 'tcp' | 'tls' }
```

Through TURN, `relay` says how this player reaches the server: `'tcp'` or `'tls'` (its network blocks UDP) makes every lost packet hold up the rest. A link that fails to open is tried again by `connectAll` after `retryBaseMs` (15 s), twice as long after each failure up to `retryMaxMs` (5 min), and at once on a knock, a network change or `retryNow(peer?)`; `retryAt(peer)` says when. Messages to the same player in the same turn go as one (`pack`, default on; a fast one up to about 1 KB, so it is not split on the way); a peer of 0.4 cannot read them.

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

- `Weave`: `member` says who is a player of the scene (the others linked are mesh neighbours: they carry and are carried, but never get the scene's messages); `pass` lets through, from anyone, the messages of a layer above (a newcomer asking for its place in the open world). `connect(peer)` and `release(peer)` keep one more player or stop keeping it (an area neighbour); `tidy()` forgets those no longer members after a change of scene and returns them. `nat` (`probeNat`) and `netmap` are told to the neighbours (`weave.nat`, `weave.reachesHard`). With `turn: 'last'` (default) a pair whose direct link goes through TURN is carried by a computer linked to both without it, not busy and at most 40 ms slower; `detours` (default on) takes a computer much faster than the direct path; after `meetAfterMs` (6 s) with no live way, a player introduces the other to up to two of its neighbours (nearest to both on the Netmap, proven carriers first), who carry the pair. `isMember(peer)`, `inUse(peer)` (a link the room needs), `computer` overrides `canCarry()`, `placeOf` gives a player's Netmap place from its presence note. With `sign` (the device key's signature; `verify` defaults to `verifyValue`) and `relay` (a `SignalRelay` around the hub's signaller, given to the `PeerLinks`), a link to a player that one of this player's links reaches opens through that player: each sealing key goes signed once per page, the signals sealed; the hub when nobody is linked to both or nothing came back in 1.5 s. `carrySignals: false` passes on no other player's signals (`bridge: false` alone still does).
- `GameMesh` keeps the neighbours: the nearest computers on the Netmap from the mesh room's public notes (four on a computer, two on a phone), one at random, a calm swap every 30 s, unused links to players outside the room closed after a minute, `maxLinks`.
- `Netmap` is this player's place (Vivaldi coordinates with heights): `observe(peer, rtt, theirPlace, theirError)`, `coord`, `error`; `estimate(a, b)` predicts a round trip; `coordText` and `parseCoord` write and read it in a note, `validCoord` checks one told by someone else.
- `SignalerSet` joins several signalling rooms into one signaller: each signal goes to the room where its addressee was seen (`saw`), else to the `fallback`; `remove(name)` stops using one.
- `publicNote(note)` is the part of a presence note other players get from the hub (`PUBLIC_NOTE_KEYS`: device, network, proven carrier, place).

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

A tree for something many players follow at once (a boss, a scoreboard, a document): what its root publishes goes down, signed by the root, each player passing it on to a few (8 on a computer; a phone takes fewer, and a computer takes a phone's place nearer the root); what the players add goes up merged, so the root hears a few messages whatever the crowd. A newcomer asks its neighbours in the tree for a place, else the root, which sends it down to where there is room (spread at random by how much); a player never takes an ancestor as its parent, and one whose parent goes finds a new place within seconds. See [Something many follow](/guide/open-world#something-many-follow-a-boss-a-scoreboard-a-document).

```ts
const boss = new Topic<BossState, number>({ me, name: 'boss:1', root: ownerId, links, near: () => neighbours, sign, verify: verifyValue });
boss.onData((state) => draw(state)); boss.add(25); boss.onTotal((damage) => hurt(damage));
// every message tagged TOPIC_TAG: boss.receive(from, msg); a closed link: boss.gone(peer); a few times a second: boss.tick()
```

`links` needs `send`, `connect` and `release`. `merge` says how what is added combines (default: numbers add up); `latest` sends each player's whole part instead (a count, a vote); `cell` gives this player's cell, and the root sends everyone the count per cell once a second (`census`). `depth`, `size`, `parent`, `children`, `latest`, `leave()`.

## SimNet: a simulated network, the same every time

Runs players in one process on a simulated network, the same way every time for the same seed, and injects the faults a real game meets: a player whose game closes (`crash`: its links close at once), one whose network goes without a word (`vanish`: the others notice after `detectMs`, as with WebRTC), a network split in two (`split`, `heal`), a slow player (`slow`), a burst of loss (`lossBurst`), a player that changes or drops what it sends (`tamper`). A fault found once is found again with the same seed, so it can be fixed where it starts.

```ts
const sim = new SimNet({ seed: 7, latency: { base: 30, jitter: 20 }, loss: 0.02, openMs: 300, detectMs: 5000 });
const links = sim.add('ana'); // send, connect, release, hold, unhold, onMessage, onStatus, peers
sim.at(2000, () => sim.vanish('ben'));
sim.run(10_000, (t) => tickEverything(t)); // every 10 ms of simulated time
```

The arena (`examples/arena/run.ts`) runs the same for the same `ARENA_SEED`: device keys from the seed, the hub on the simulated clock.

## WorldLinks

A player's connections in a world of sectors: the rooms of its sector and of those it is close to, so the next host is connected before it crosses; one `Weave` underneath all of them; joins spread over a short random wait for crowds. See [Connecting players to a world](/guide/sectors#connecting-players-to-a-world).

```ts
const world = new WorldLinks({ hub, me, rtc, targets: (room, present) => hostsOf(room, present) });
world.want(['eu-sector-12', 'eu-sector-13']); world.send(host, input, { reliable: false }); world.ping(host);
```

## Netplay

Rollback netcode over `PeerLinks`: online play that feels local. See [Online as easy as local](/recipes/netplay).

```ts
const play = new Netplay({ links, me, players, sim, emptyInput, inputDelay: 2 });
play.tick(localInput); play.stats; play.currentTick;
```

## HubSignaler

`Signaler` for `RtcPeer` over the hub's HTTP API, with adaptive polling.

```ts
const signaler = new HubSignaler({ hub, room: 'eu-12', peer: device.publicKey });
const peers = await signaler.start();
```

## Mode ladder

```ts
chooseMode({ players, eligibleHosts, hubReachable });   // → ModePolicy
new ModeController(initial, 5000).update(input, now);   // with hysteresis
```

## Failover

```ts
const s = new TribunalSession({ sector, beacon, candidates, size: 3, standby: 2 });
s.heartbeat(node, now); s.commit(tick, root); s.check(now); // → FailoverEvent[]
```

## Elastic sectors

```ts
const e = new ElasticSectors({ width, height, maxLoad: 64, minSize: 16 });
e.pin('boss:dragon', arena); e.unpin('boss:dragon');
e.update(positions); e.toJSON(); e.load(layout);       // authority updates and publishes; others load
e.ownerOf(owner, x, y, 2); e.sectorAt(x, y); e.sectors(); ElasticSectors.numericId(path);
```

## Crowd shards

Thousands in one spot (a world boss, a siege): one host per `perShard` players, growing and shrinking with the crowd; the boss on the anchor. See [Sectors](/guide/sectors#thousands-in-one-spot-crowd-shards).

```ts
const crowd = new CrowdShards({ perShard: 60, hysteresis: 0.25, maxShards: 64 });
crowd.update(players, candidates); crowd.toJSON(); crowd.load(layout);   // authority updates and publishes; others load
crowd.ownerOf(playerId); crowd.anchor(); crowd.peersOf(host); crowd.moves(previousLayout, ids);
```

## Time dilation

```ts
const d = new TimeDilation({ budgetMs: 50, minBp: 1000, window: 5 });
d.record(costMs); d.speedBp; d.intervalMs;
```

## SimNetwork and buildSimMesh

Deterministic discrete-event network (latency per region, loss, crashes, partitions) for tests and benchmarks with tens of thousands of nodes.

```ts
const mesh = buildSimMesh({ nodes: 10_000, regions: 6, seed: 'test' });
mesh.run(2000); mesh.net.setDown('n42'); mesh.heal();
```

## ReceiptBatcher

```ts
const batcher = new ReceiptBatcher({ members, maxSize: 200, maxWaitMs: 10_000 });
batcher.add(receipt, now);
const sealed = batcher.seal(now);                        // same root on every member
node.publish('batch-sig', { root: sealed.header.root, sig: signBatch(sk, pk, sealed.receipts) });
const ready = batcher.addSignature(root, sig);           // → quorum reached: hub.submitBatch(ready)
```

## Chat

Text between connected players: channels, whispers, mutes, and every receiver drops lines too long, floods, control characters, blocked senders and what your filter refuses. See [Chat](/recipes/chat).

```ts
const chat = new Chat({ links, blocked: (k) => blockedKeys.has(k) });
chat.onLine((l) => show(l.from, l.channel, l.text));
chat.say('party', 'ready');
```

For messages kept by the hub (friends, guild, party, public channels), `ChatInbox` reads only when there is news: nothing while closed (it follows the `mail` hint of a `HubSignaler` made with `mailHints: true`, see `onMail`), and 3–30 s with backoff while open. See [Keeping chat light](/recipes/chat#keeping-chat-light-chatinbox).

`Netplay` also drops a player who left (`dropAfter`, `onDrop`), asks again for inputs lost in an outage, and puts a drifted screen back in step (`onDesync`, `onResync`): see [Online as easy as local](/recipes/netplay).
