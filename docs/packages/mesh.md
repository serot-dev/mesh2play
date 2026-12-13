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

Through TURN, `relay` says how this player reaches the server: `'tcp'` or `'tls'` (its network blocks UDP) makes every lost packet hold up the rest. A link that fails to open is tried again by `connectAll` after `retryBaseMs` (15 s), twice as long after each failure up to `retryMaxMs` (5 min), and at once on a knock, a network change or `retryNow(peer?)`; `retryAt(peer)` says when.

`probeNat({ iceServers })` finds out this player's network from the STUN servers alone (`{ mapping: 'easy' | 'hard' | 'unknown', udp, ipv6 }`, kept 10 minutes, asked again when the network changes; null without WebRTC); `classifyNat(candidates, servers)` is the rule it applies. `deviceKind()` tells a phone (`'m'`), a tablet (`'t'`) and a computer (`'p'`).

## Weave Relays

`Weave` wraps a room's `PeerLinks` with the same surface, so every player reaches every other one: directly, through a third player of the room, through a bridge elsewhere in the game (`WeaveNetwork`, with bridges run by `WeaveBridge` on computers that allow it, `weaveCanBridge()`), and through the hub for room messages. Messages through anyone else are sealed end to end (`SealKeys`). Bridges wait in public rooms of the queue `WEAVE_QUEUE`. See [Weave Relays](/guide/weave).

```ts
const weave = new Weave({ links: new PeerLinks({ signaler, me, rtc }), signaler, me, network: new WeaveNetwork({ hub, me, rtc }) });
weave.connectAll(await signaler.start());
weave.route(peer); weave.live; weave.onRoute((peer, route) => {});
```

Pass `nat: probeNat({ iceServers })` so the neighbours know this player's network (`weave.nat`, `weave.reachesHard`). With `turn: 'last'` (default), a pair whose direct link goes through TURN is carried by a computer of the room that reaches both without it, when one is not busy and at most 40 ms slower; `turn: 'direct'` turns that off. `computer` overrides `deviceKind() === 'p'`.

## WorldLinks

A player's connections in a world of sectors: the rooms of its sector and of those it is close to, so the next host is connected before it crosses; one Weave Relays underneath all of them; joins spread over a short random wait for crowds. See [Connecting players to a world](/guide/sectors#connecting-players-to-a-world).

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
