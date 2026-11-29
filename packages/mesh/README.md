# @mesh2play/mesh

The player mesh runtime. Read The player mesh and Few players, solo & offline for the concepts.

```bash
npm i @mesh2play/mesh
```

## MeshNode

Transport-agnostic overlay node: gossip, routing/relays, RTT, dead-peer detection.

```ts
const node = new MeshNode({ id, transport, now: () => performance.now(), maxPeers: 12 });
node.addPeer(other); node.publish('topic', data); node.sendTo(farId, data); node.tick();
```

## PeerLinks

All direct connections of one player in a room: the lower id starts each handshake, newcomers are accepted, dropped links reconnect.

```ts
const links = new PeerLinks({ signaler, me, rtc: { iceServers } });
links.connectAll(await signaler.start());
links.onMessage((from, msg) => {}); links.broadcast(msg, { reliable: false }); links.open;
```

## Netplay

Rollback netcode over `PeerLinks`: online play that feels local. See Online as easy as local.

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
e.update(positions); e.sectorAt(x, y); e.sectors(); ElasticSectors.numericId(path);
```

## Time dilation

```ts
const d = new TimeDilation({ budgetMs: 50, minBp: 1000 });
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

## License

MIT

Docs: [English](https://serot-dev.github.io/mesh2play/packages/mesh) · [Español](https://serot-dev.github.io/mesh2play/es/packages/mesh) · [GitHub](https://github.com/serot-dev/mesh2play)

---

Mesh2Play 0.3.0 · developed by Serot.Dev · MIT License
