# The player mesh

`@mesh2play/mesh` connects players to each other and keeps the world running when some of them leave. It is transport-agnostic: in browsers it runs over WebRTC data channels; in tests and benchmarks over `SimNetwork`, a deterministic simulated network.

```bash
npm i @mesh2play/mesh
```

## Joining

1. The player logs in to the [hub](/guide/hub) and registers a device key.
2. `HubSignaler` announces the player in a room (region, sector or match) and receives a sample of peers already there.
3. WebRTC handshakes go through the hub's HTTP API (polling fast while handshaking, every 25 s when idle, every 5 s for greeters).
4. Once connected, **new introductions travel through the mesh** (`MeshNode.sendTo`), not the hub.

```ts
import { HubSignaler, MeshNode } from '@mesh2play/mesh';
import { RtcPeer } from '@mesh2play/net';

const signaler = new HubSignaler({ hub, room: 'eu-sector-12', peer: device.publicKey });
const peers = await signaler.start();
const { iceServers } = await hub.iceServers(); // STUN/TURN, set up in the hub
const link = new RtcPeer({ signaler, remote: peers[0], initiator: device.publicKey < peers[0], iceServers });
```

## What a MeshNode does

```ts
const node = new MeshNode({ id: device.publicKey, transport, now: () => performance.now() });
node.addPeer(remoteKey);                       // after a data channel opens

node.subscribe('checkpoint', (data, { origin, hops }) => { /* … */ });
node.publish('checkpoint', { sector: 12, tick, root });  // reaches the whole mesh

node.onDirect((from, data) => { /* … */ });
node.sendTo(farKey, offer);                    // relayed through a neighbour if needed

setInterval(() => node.tick(), 250);           // pings, RTT, dead-peer detection
node.rtt(remoteKey);                           // smoothed ms → latencyWeight()
```

- **Gossip** with de-duplication and TTL: presence, checkpoints, beacon values, reports.
- **Relays**: when two players cannot connect directly (strict NAT), traffic goes through a common neighbour — a free alternative to TURN for low-bandwidth messages. Rooms do the same, and more, with [Weave](/guide/weave).
- **RTT** per neighbour, timed with the node's own clock against the ping it sent (a peer cannot look closer than it is). Feed tribunal weights with `measuredRtt()` of what the players measured, never with what a node says about itself.
- **Pause-aware**: a phone that slept does not drop all its neighbours on wake-up.
- **Penalties**: a neighbour that sends forged gossip, or messages your handler rejects (`subscribe(topic, (d) => isValid(d))` returning `false`), gets a strike. Rejected messages are not forwarded, and after 3 strikes the neighbour is disconnected and kept out for 10 minutes.
- **Eclipse resistance**: `PeerLinks` keeps a quarter of its slots for links you open yourself, so strangers who knock cannot take every link.

## Measured at scale

`npx tsx examples/bench/mesh-scale.ts 1000 5000 10000 20000` (8 neighbours per node, 6 regions, 10–135 ms links):

| Nodes | Reach | Max hops | Avg hops | Full spread | Copies per node | After 20% crash |
|---|---|---|---|---|---|---|
| 1,000 | 100% | 7 | 4.4 | 172 ms | 7 | 100% in 203 ms |
| 5,000 | 100% | 8 | 5.4 | 156 ms | 7 | 99.97% in 171 ms |
| 10,000 | 100% | 9 | 6.0 | 193 ms | 7 | 99.96% in 200 ms |
| 20,000 | 100% | 9 | 6.5 | 230 ms | 7 | 99.97% in 226 ms |
| 50,000 | 100% | 10 | 7.0 | 206 ms | 7 | 99.96% in 207 ms |

Hops grow with log N and per-node cost is constant: doubling the players adds about half a hop.

## Failover

`TribunalSession` keeps a sector's tribunal alive. Members and warm standbys come from one verifiable draw, so a replacement can be checked by anyone; it resumes from the last quorum-signed checkpoint.

```ts
const s = new TribunalSession({ sector, beacon, candidates, size: 3, standby: 2 });
s.heartbeat(node, now);         // any message counts
s.commit(tick, checkpointRoot); // after each co-signed checkpoint
for (const ev of s.check(now)) migrate(ev.failed, ev.replacement, ev.resumeFrom);
```

Detection speed is `timeoutMs`: with a heartbeat every tick, 500 ms means ten missed heartbeats, and players feel a freeze of about 0.5 s (0.65 s measured, 1 s for a player on another continent). Lower is faster but risks taking over from a host that is only slow.

What `migrate` must do, all three found while crashing the host of `examples/raid`:

1. **Everyone resumes at the new host's tick.** Followers that got further than the new host (they received frames it never got) restore their snapshot of that tick; otherwise they diverge from it.
2. **Every player starts a new session** (`rep.welcome` → `mirror.reset` → `rep.ready`, see [sync](/packages/sync)), or they keep entities that died meanwhile.
3. **Any message from the host counts as alive** on the client, not only state packets: a client waiting for its full resend would otherwise keep asking to reconnect.

## Elastic sectors

A siege with 500 players in one square should not overload one tribunal. `ElasticSectors` splits crowded areas (each part with its own tribunal) and merges empty ones. The region's authority computes the layout once per epoch and publishes it; everyone else loads it. Boss arenas and sieges are pinned so no border ever cuts a fight.

```ts
const sectors = new ElasticSectors({ width: 4096, height: 4096, maxLoad: 64 });
sectors.pin('boss:dragon', arena);                 // never cut this area
sectors.update(playerPositions);                   // authority only, once per epoch
publish('layout', sectors.toJSON());               // others: sectors.load(layout)
sectors.ownerOf(owner, x, y, 2);                   // sticky ownership on borders
```

Sizes, handoffs, sieges and their measured cost: [Sectors in practice](/guide/sectors).

## Time dilation

When even a small sector is too busy, `TimeDilation` slows that sector down for everyone (as some large space MMOs do) instead of lagging or desyncing. Ticks remain whole and deterministic; only the wall-clock gap grows, down to 10% speed, and recovers gently. It follows the median of the last 5 ticks, so a single GC pause does not slow a fight down. Neighbours that share a fight pass the slowest one's speed (`record(cost, neighbourBp)`) so the whole battlefield keeps the same pace.

```ts
const dilation = new TimeDilation({ budgetMs: 50 });
dilation.record(lastTickCostMs);
setTimeout(nextTick, dilation.intervalMs);
```

## Latency in practice: a raid fought to the end

`examples/raid` (`npx tsx examples/raid/run.ts`, and a test in CI) fights a boss with six players on different connections. The fight is kept by a committee of two players ([`Committee`](/packages/verified#committee)): it is led by the player the others measured closest (`rankHosts`, given as each candidate's `rank`), the other runs every tick too and confirms it, and three operator judges audit it from outside. The fight runs at 20 Hz, and the state travels from the leader with `Replicator` (acks) and `DeltaCodec` on the unreliable channel.

| Player | RTT to the leader | Press → seen (median) | Down |
|---|---|---|---|
| fibre (the leader) | 0 ms | 64 ms (a tick or two) | — |
| cable (the other member) | 28 ms | 50 ms | 3 kbit/s |
| Wi-Fi, 1.5% loss | 36 ms | 78 ms | 8 kbit/s |
| DSL | 52 ms | 84 ms | 8 kbit/s |
| 4G, 5% loss, 4.5 s outage | 78 ms | 155 ms | 10 kbit/s |
| another continent | 158 ms | 188 ms | 10 kbit/s |

Press → seen is the round trip to the leader, plus waiting for the next tick, plus the connection's jitter; the library adds nothing else (the other member confirms apart, without delaying anyone), and a slow, lossy or cheating player does not change anyone else's numbers (tested). The cable player's numbers are after the leader crashed: it led from then on. To go lower:

- **Your own actions:** predict them on the client (`Reconciler`), so the player sees them at once; the leader's answer only corrects.
- **The tick wait:** run the fight at 30 or 60 Hz (the wait averages half a tick).
- **The leader:** `rankHosts` puts the closest player first; the other member takes over when it crashes, so a crash costs a freeze of about 0.5–1 s, not the fight (`leaseMs: 500` with a tick every 50 ms; measured in `examples/raid`, no action lost).

## Thousands in one place: a world boss

`examples/worldboss` (`npx tsx examples/worldboss/run.ts 2000`; a 150-player version runs in CI) fights a world boss with 2,000 players who arrive from every side, dodge telegraphed attacks, die, come back and pick up chests. What one home connection cannot carry is spread out:

- **Sectors follow the crowd** (`ElasticSectors`): about 40 sectors, re-cut every 5 s, each hosted by the closest player with enough upload (`rankHosts`). Players cross borders all the time (12,000 handoffs with `SectorHandoff`), and no hero is ever owned by two hosts or by none.
- **The hot zone around the boss is hosted by operator nodes.** Hundreds of players stand within a few tiles of it, and no home upload can serve that.
- **The boss has one owner**, and the sector hosts are the only ones talking to it. They send it their players' damage once per tick, and relay its state (boss, area attacks, chests) to their players. The boss owner gets about 5 messages per tick with 2,000 players, not 2,000.
- **Each player listens to the few hosts around it** and splits its budget between them (`Replicator.build(…, maxUpdates)`). Every host it listens to uses the same vision radius, chosen by the player (smaller in a dense crowd), so a border never hides anyone. Its budget is split by where the heroes it sees stand, so a sector that has just split fills up at once, and a retired sector keeps showing the heroes it handed over for 1 s. Heroes within 6 tiles in view: 99.98% with 150 players, 99.4% with 400, on either side of a border and while sectors are re-cut.

Measured with 2,000 players: the same press → seen latency as a 6-player raid (fibre 64 ms, cable 70 ms, Wi-Fi 79 ms, 4G 155 ms, another continent 188 ms). Every hit is counted once, and every chest and award reaches the hub once. Each player downloads about 150–185 kbit/s (300–600 players; the 2,000-player run was measured before spawns shared the budget, at 624 kbit/s, and takes two hours to repeat).

What it costs, and what this does not show:

- **Crowds have a price.** The heroes far from you are updated less often (what you see is about 0.2 tiles off near you, more at the edge), and the busiest player host uploads about 7 Mbit/s.
- **It is a simulation.** Real players on real networks have not been measured yet.


### What players see, frame by frame

Each frame shows the truth on the left (every hero, the sectors, the area of interest of three players) and what those three players see. `examples/worldboss/run.ts` writes them, and the same tool can render any mechanic you build.

<Shot src="/frames/worldboss-2000.png" alt="2,000 players: each player's hero (white circle) is where it really is, and the crowd has the same shape">

**What you see:** 2,000 heroes fighting a boss, and what three of them (p3, p7, p11) see on their screens.

**Legend:** the left panel, *Truth*, is the real state of the world; each other panel is what that player's screen shows. Solid lines: sector borders (each sector is simulated by one player's device). Coloured dots: heroes (one colour per hero, only to tell them apart). Red disc with a bar: the boss and its health. Orange circle: the boss's area attack. Yellow squares: chests. White ring: the player being watched; on its screen, a dashed white ring is another watched player. Dashed square (Truth only): a watched player's area of interest, the part of the world its screen receives.

**Notice:** each white ring is in the same place in the truth and on its own screen, and the crowd has the same shape: every player sees the world correctly, even though each one only receives the part near it.

</Shot>

<Shot src="/frames/worldboss-chests.png" alt="Right after the kill: 16 chests on the ground, in the same places for everyone">

**What you see:** the moment after the kill: the boss has dropped 16 chests (yellow squares).

**Notice:** the chests are in exactly the same places in the truth and on all three screens: the drop is decided once and every player sees the same one.

</Shot>

<Shot src="/frames/worldboss-picked.png" alt="1.5 s later: picked up, and gone for everyone">

**What you see:** 1.5 s later, the same scene.

**Notice:** the chests are gone from the truth and from every screen at once: each was picked up by one player only, and nobody sees a chest that someone else already took.

</Shot>

<Shot src="/frames/worldboss-crossing.png" alt="Two players walking towards each other over a sector border, 1 s before, at the crossing and 1 s after: each sees the other (dashed ring) the whole time">

**What you see:** three rows, 1 s apart: before, at and after the moment player p130 walks over a sector border while p143 walks the other way nearby.

**Legend:** the left panel, *Truth*, is the real state of the world; each other panel is what that player's screen shows. Solid lines: sector borders (each sector is simulated by one player's device). Coloured dots: heroes (one colour per hero, only to tell them apart). Red disc with a bar: the boss and its health. Orange circle: the boss's area attack. Yellow squares: chests. White ring: the player being watched; on its screen, a dashed white ring is another watched player. Dashed square (Truth only): a watched player's area of interest, the part of the world its screen receives.

**Notice:** on each screen the other player (dashed ring) is there in all three rows: changing sector, which moves the hero to another device, is invisible to the players.

</Shot>

<Shot src="/frames/worldboss-respawn.png" alt="A death and the respawn 8 s later at the edge, where nobody is within sight: the player sees only the boss and its attacks until it walks back in">

**What you see:** player p227 dies (top), the scene a moment later (middle), and p227 respawned 8 s later at the edge of the map (bottom), next to what p228 sees.

**Legend:** the left panel, *Truth*, is the real state of the world; each other panel is what that player's screen shows. Solid lines: sector borders (each sector is simulated by one player's device). Coloured dots: heroes (one colour per hero, only to tell them apart). Red disc with a bar: the boss and its health. Orange circle: the boss's area attack. Yellow squares: chests. White ring: the player being watched; on its screen, a dashed white ring is another watched player. Dashed square (Truth only): a watched player's area of interest, the part of the world its screen receives.

**Notice:** in the bottom row p227's screen holds only 3 entities: itself, the boss and its attack. Far from everyone, it receives nothing else, and the crowd reappears when it walks back in.

</Shot>

`examples/worldboss/moments.ts` finds moments like these in one run and replays them with frames before, during and after (the simulation is deterministic).

**A host crash.** The CI test crashes the busiest operator node (126 heroes) and a player host at half health. Each host sends a snapshot to its warm standby every tick: heroes, handoffs in flight (`SectorHandoff.save()`/`load()`) and who is watching. After 500 ms of silence, the standby takes over and welcomes every watcher itself. Players keep seeing the frozen heroes in the meantime instead of losing them. The heroes of the crashed sector have no owner for 0.5 s, and their players feel a freeze of about 0.6–0.9 s. No hero is lost or doubled, and the damage still adds up exactly.

<Shot src="/frames/worldboss-crash.png" alt="Just after the crash: the truth has lost the crashed sector's heroes (left); players still see them, frozen">

**What you see:** the moment a host crashes: the device simulating one sector disconnects.

**Legend:** the left panel, *Truth*, is the real state of the world; each other panel is what that player's screen shows. Solid lines: sector borders (each sector is simulated by one player's device). Coloured dots: heroes (one colour per hero, only to tell them apart). Red disc with a bar: the boss and its health. Orange circle: the boss's area attack. Yellow squares: chests. White ring: the player being watched; on its screen, a dashed white ring is another watched player. Dashed square (Truth only): a watched player's area of interest, the part of the world its screen receives.

**Notice:** in the truth (left) the crashed sector's heroes are gone; the players still draw them, frozen in place, instead of seeing them vanish.

</Shot>

<Shot src="/frames/worldboss-takeover.png" alt="2 s later: the standby runs the sector and every view matches the truth again">

**What you see:** the same scene 2 s later.

**Notice:** the standby host has taken over the sector: the heroes are back in the truth and every screen matches it again. Players saw a short freeze, not a disconnection.

</Shot>

## How it compares

Mesh2Play borrows proven ideas instead of inventing new ones:

| Idea | Taken from | Where in Mesh2Play |
|---|---|---|
| Lazy repair of lost gossip (`ihave`/`iwant`) | Plumtree, libp2p gossipsub | `MeshNode` (`repairMs`) |
| Peer penalties, validation before forwarding, back-off after a ban | libp2p gossipsub v1.1 | `MeshNode` (`maxStrikes`, `banMs`, handlers returning `false`) |
| Reserved outbound links against eclipse attacks | gossipsub (outbound mesh quotas) | `PeerLinks({ reserveOutbound })` |
| Priority accumulator: far entities are sent less often but never starve | Unreal (Iris), Netcode for Entities (importance scaling) | `Replicator({ maxUpdates })` |
| Authority handoff with ghosts and hysteresis | SpatialOS-style worker boundaries | `ownerOf`, `ghostSectors` |
| Time dilation instead of lag | Large space MMOs | `TimeDilation` |
| Rollback with input delay | GGPO | `Netplay`, `RollbackSession` |

What Mesh2Play adds on top: verifiable tribunals (VRF sortition), receipts audited by a minimal hub, and a mode ladder that keeps working with one player or none online.
