# Sectors in practice

::: tip 0.5
In 0.5, [the open world](/guide/open-world) replaces sectors: each player links with the players near it and nobody hosts an area.
:::

A **sector** is the area of the world simulated by one host (or one tribunal). It is how a world grows: a quiet forest and a busy city do not cost the same host anything. This page covers what can go wrong with sectors and how Mesh2Play handles it. Every number here comes from `npx tsx examples/bench/stress-sectors.ts`.

## How big is a sector?

A sector should be **at least twice the longest interaction range** (spell range, view radius, arrow range) plus the ownership margin. Then something that happens near a border only ever touches the neighbouring sector, never one further away.

| Game | Interaction range | Fixed grid (`SectorGrid`) | Elastic (`ElasticSectors`) |
|---|---|---|---|
| Top-down RPG, tiles | 8–12 tiles | `sectorSize: 64` | `minSize: 32` |
| Action MMO, metres | 40 m | 128 m | `minSize: 96` |
| Survival / building | 20 m | 64 m | `minSize: 48` |

Use `SectorGrid` when the world is small or load is even. Use `ElasticSectors` when crowds move around (cities, events, sieges).

## Crossing a border: sticky ownership plus ghosts

Two things make a border crossing invisible to players:

1. **Ghosts.** Entities within `margin` tiles of a border are replicated read-only to the neighbour (`grid.ghostSectors(x, y, margin)`), so the neighbour already sees them.
2. **Sticky ownership.** `ownerOf(current, x, y, margin)` keeps an entity with its owner until it is `margin` tiles inside another sector. Strafing on a border no longer hands the player back and forth: in the stress test the handoffs went from **603 per minute to 0**.

Keep the ghost margin ≥ the ownership margin. When ownership changes, the new owner already has the entity as a ghost, and `SectorHandoff` flips the authority:

```ts
import { SectorHandoff } from '@mesh2play/world';

const handoff = new SectorHandoff<UnitState, Input>({
  send: (to, msg) => links.send(to, msg),
  accept: (id, from, state) => isNeighbour(from) && nearBorder(state),   // never take entities from strangers
});

// old owner, every tick, per entity it simulates:
const next = grid.ownerOf(mySector, unit.x, unit.y, 2);
if (next !== mySector) handoff.release(unit.id, hostOf(next), tick, snapshot(unit), pendingInputs(unit));

// both hosts, on every handoff message:
for (const e of handoff.receive(from, msg)) {
  if (e.type === 'adopt') adopt(e.id, e.state, e.inputs);  // simulate from your next tick
  else makeGhost(e.id);                                    // 'released': keep it read-only
}
handoff.tick(tick);   // re-sends unacknowledged handoffs (lost packets)
```

How it stays safe:
- The old owner stops simulating at `release()`, so damage or loot is never applied twice.
- Every handoff of an entity has a higher sequence number, so duplicates and late packets are ignored.
- If the neighbour dies, `abandon(neighbour)` gives the entities back to resume.

The protocol is tested on a network that loses 30% of packets and duplicates 20%: two hosts never simulate the same entity at once, and its state survives every hop.

The player's client keeps predicting the whole time. It only switches which host it sends inputs to, so the player sees nothing.

## Acting across a border

A player in one sector hits a monster that the next sector's host owns (it sees it as a ghost). The hit must reach that owner, land exactly once, and not get lost if the monster changes hands on the way. `RemoteActions` does that:

```ts
import { RemoteActions } from '@mesh2play/world';

const actions = new RemoteActions<Hit>({
  me: myHost, send: (to, m) => links.send(to, m),
  ownerOf: (id) => (owned.has(id) && !handoff.isLeaving(id) ? 'me' : handedTo.get(id) ?? (ghosts.has(id) ? ghosts.get(id)!.host : undefined)),
});

// your player attacks a ghost: ask its owner
actions.send(ghost.host, ghost.id, { dmg, from: player.id }, tick);

// on every action message
for (const e of actions.receive(from, msg)) {
  if (e.type === 'apply' && inRange(e.action.from, e.target)) applyHit(e.target, e.action); // the owner decides
}
actions.tick(tick);

// the memory of applied actions travels with the entity
handoff.release(mob.id, next, tick, { ...snapshot(mob), applied: actions.carry(mob.id) });
// on 'adopt': actions.adopt(e.id, e.state.applied)
```

- **Lost packets:** unanswered actions are sent again.
- **The target moved:** a host that handed it over forwards the action to the new owner.
- **Duplicates:** the owner remembers what it applied to each entity, and that memory travels with it, so a retry that follows the entity never lands twice.
- **Impersonation:** the first hop must come from the host that sent it, so nobody can act in another host's name.

Tested with a monster that walks through three sectors while being hit every 2 ticks, on a network that loses 30% of packets and duplicates 20%: every hit lands once, within 3 s.

## Changing the layout without breaking anything

`ElasticSectors` splits crowded sectors and merges empty ones. Three rules make that safe:

- **One layout for everyone.** Nodes never see exactly the same positions at the same instant. When each node computed its own layout, the stress test showed them **disagreeing**. So only the region's authority (its tribunal, or the hub) calls `update()`, once per epoch (for example every 10 s), and publishes `toJSON()`. Every other node calls `load(layout)`, which rebuilds exactly the same sectors.
- **Encounters are never cut.** A boss fought on a quadrant line was cut into **4 sectors**. With `pin()` it stays in **1**. Cut lines move around pinned areas, so the rest of the world still splits.
- **Hysteresis.** Sectors split above `maxLoad` and merge below `maxLoad / 4`, so a crowd hovering at the threshold does not flap: 1 change in 600 epochs.

```ts
sectors.pin(`boss:${bossId}`, { x: arena.x, y: arena.y, w: arena.w, h: arena.h }); // on pull
// ... fight ...
sectors.unpin(`boss:${bossId}`);                                                     // on kill or wipe

// authority, every epoch:
sectors.update(playerPositions);
publish('layout', sectors.toJSON());
// everyone else:
on('layout', (l) => sectors.load(l));
```

## A boss fight or a siege must never stutter

What keeps a big fight smooth, in order:

| Risk | What happens | Result in the stress test |
|---|---|---|
| Fight cut by a sector border | `pin()` the arena | 4 sectors → 1 |
| One GC pause or disk hiccup | `TimeDilation` uses the median of the last 5 ticks | a 400 ms pause no longer slows anyone (100% speed) |
| Sustained overload | `TimeDilation` slows that sector, and neighbours sharing the fight follow it (`record(cost, slowestNeighbourBp)`) | the battlefield stays in sync, then recovers |
| Too many entities for each client | `Replicator({ maxUpdates })`: closest first, far ones wait but never starve | 600 entities, every one delivered |
| Upload of the host | `DeltaCodec` with a schema: varints, quantized positions, no field names | 3.5× smaller than JSON |
| Loot at the moment of the kill | `game.loot(box)` at the pull; at the kill it answers from memory | no network round trip in the fight |
| A tribunal member drops | the other 2 of 3 keep signing; a warm standby takes the seat | the fight does not pause |
| Validation | checkpoints are co-signed **behind** the game, every N ticks | players never wait for a vote |

### What a siege costs a host

600 players in 64×64 tiles, everyone moving, 20 Hz, 48 updates per client per tick:

- Elastic sectors spread them over **15 sectors**. The busiest has **55 players**.
- That host needs **~8–10 ms per tick** of replication CPU, because change detection is shared by all clients.
- Its upload is about **1.7 MB/s** in JSON and **0.5 MB/s** with `DeltaCodec`. At 10 Hz with 24 updates and `DeltaCodec` it is about **0.13 MB/s**, which a home connection can handle.

If one pinned area holds more than ~150 players, one host is not enough: give the spot several hosts with crowd shards (next section).

## Thousands in one spot: crowd shards

A world boss or a city siege cannot be cut by area: everyone is within reach of everyone. `CrowdShards` splits the spot by **who simulates whom** instead, and gives it as many hosts as its crowd needs:

1. **Hosts grow and shrink with the crowd.** One host per `perShard` players (60 by default). The area's authority calls `update(players, candidates)` once per epoch and publishes the layout, as with elastic sectors. Hysteresis keeps the count from flapping.
2. **Each player has one host, and its client talks only to that host.** Players go to slots by rendezvous hashing. A host that leaves is replaced in its own slot, so only its players move; a new slot takes about 1 in K players from the others.
3. **Hosts share their players with each other.** Each host sends the deltas of its own players to the other hosts (5 times a second is enough: remote players are interpolated), and serves its clients their view, closest first. A host's work stays its own 60 players and their clients, whatever the size of the crowd.
4. **Shared things have one owner.** The boss belongs to the **anchor** (`anchor()`, the oldest slot). Hits from players on other hosts reach it with `RemoteActions`, and the boss's area attacks reach each player's host the same way, exactly once, even while players change hosts.

```ts
import { CrowdShards } from '@mesh2play/mesh';

const crowd = new CrowdShards({ perShard: 60 });
// The area's authority, once per epoch:
const { added, removed, overloaded } = crowd.update(playersInArena.length, rankedCandidates);
publish(crowd.toJSON());
// Every node, after load(layout):
const myHost = crowd.ownerOf(player.id);   // the host this player's client connects to
const bossHost = crowd.anchor();           // the host that owns the boss
for (const [id, from, to] of crowd.moves(previousLayout, playerIds)) handOver(id, from, to);
```

The crowd example (`examples/crowd`) runs **3,150 players around one boss**. Hosts grow from 3 to 53 as they arrive, four hosts log off mid-fight, and the hosts go away with the crowd:

<Shot src="/frames/crowd-moments.png" alt="Before, during and after: players coloured by the host that simulates them, and the upload of each host">

**What you see:** the same event at three moments: 5 s (150 players, 3 hosts), 50 s (3,150 players, 53 hosts) and 85 s (270 players, 6 hosts).

**Legend:** on the left, each dot is a player, coloured by the host (a player's device) that simulates it; the red disc is the boss. On the right, one bar per host: how much it uploads. The dashed line is a home upload (4 Mbit/s).

**Notice:** as the crowd grows, more hosts join and the work is shared; every bar stays under the dashed line. When the crowd leaves, the hosts go away too.

</Shot>

<Shot src="/frames/crowd-chart.png" alt="Upload of the busiest host over time, against one host serving the whole crowd">

**What you see:** the same event over time. Blue area: players in the spot; red: one host for everyone; green: the busiest host with crowd shards; dashed: a home upload.

**Notice:** green stays under the dashed line the whole time.

</Shot>

| Players in the spot | Hosts | Busiest host uploads | Busiest host downloads | One host for everyone would upload |
|---|---|---|---|---|
| 150 | 3 | 175 KB/s | 6 KB/s | 383 KB/s |
| 1,250 | 21 | 292 KB/s | 66 KB/s | 3.4 MB/s |
| 3,150 | 53 | **411 KB/s** | 177 KB/s | **8.5 MB/s** |

Packet sizes are real `DeltaCodec` packets (clients at 10 Hz with their 24 closest players, hosts to each other at 5 Hz); the network is simulated, with 3% of the messages between hosts lost. 25,066 actions crossed hosts (hits on the boss, the boss's area attacks): **all applied, none twice, none lost**, while 4,923 players changed host.

What it costs, honestly: every host knows the whole crowd, so what a host sends to the other hosts grows with the crowd. At 10 Hz for clients and 5 Hz between hosts, the busiest host stays under a 4 Mbit/s home upload up to about 4,000 players in one spot (measured: 4,050 players, 507 KB/s; 4,950 players, 614 KB/s, with the default cap of 64 hosts); past that, lower the rate between hosts, keep `TimeDilation`, or put the anchor on a dedicated host. Players are spread by hashing, so a host can get ~25% more than `perShard`: plan with that margin.

## Connecting players to a world

A player is connected to the host of its sector **and to the hosts of the sectors it is close to**: the sectors whose ghosts it already sees. When it crosses, the next host is already connected, so switching host is just sending its inputs elsewhere. Connecting only when crossing costs a handshake of 1–3 s right at the border, and the corrections that come with it. `WorldLinks` does this for you:

```ts
import { WorldLinks } from '@mesh2play/mesh';
import { rankHosts } from '@mesh2play/trust';

const world = new WorldLinks({
  hub: game.hub!, me, rtc: { iceServers },
  roomOf: (sector) => `eu-sector-${sector}`,
  targets: (room, present) => (iAmHost(room) ? present : hostsOf(room, present)), // players talk to hosts
  greeter: (room) => iAmHost(room),                                               // hosts answer newcomers fast
});
// whenever the player moves: its sector, and those within the ghost margin
world.want([grid.sectorOf(x, y), ...grid.ghostSectors(x, y, 2)].map(String));
world.send(hostOf(sector), input, { reliable: false });

// choosing hosts: what the players measure to each candidate, never what it says about itself
const samples = { [candidate]: [await world.ping(candidate) ?? Infinity] };
const [host, standby] = rankHosts(samples);
```

- **One connection per player**, whatever the rooms: a host in two of them is greeted once, and all rooms share one [Weave](/guide/weave) underneath (one set of keys and carriers), so a player who cannot connect directly to a host reaches it through another player linked to both.
- **Crowds**: a room is joined after a random wait of up to 2 s (`staggerMs`), so hundreds of players arriving at once (a spawn point, a teleport, an event) spread their handshakes instead of hitting the hub together. Rooms are left 10 s after they stop being wanted (`lingerMs`), so walking along a border does not join and leave over and over.
- **Hosts**: rank candidates with `rankHosts` over what the sector's players measure with `world.ping`: a candidate reached only through bridges measures slower, and one that someone cannot reach gives no sample.
- **Spawn points and teleport destinations** gather everyone in one spot: `pin()` them, give them several hosts with [crowd shards](#thousands-in-one-spot-crowd-shards), and expect a burst of handshakes on the hub. A Node edge hub takes it; on shared PHP hosting, keep spawn crowds to a few hundred.

Tested with a player walking between sectors over real WebRTC (inputs reach the next host over a link already open), a host present in two rooms (one handshake), a room left behind (kept, then left; its links move to another room) and 50 players teleported at once (joins spread over the window).

## Should validators be the closest players?

**Closer, yes. Strictly closest, no.**

Weights use `latencyWeight(base, rtt)`. A node at 60 ms or less keeps its full weight, and farther ones lose it gradually. The draw stays random, so an attacker cannot simply choose to sit next to a sector.

The RTT must be **measured by others**: `measuredRtt(samplesFromPlayers)` takes the median of at least 3 measurements. In the stress test, a far node that reported a 1 ms RTT about itself won **23%** of seats. Measured by others, it won **5.5%**, its fair share for 300 ms.

The mesh measures RTT with its own clock against the ping it sent, so a peer cannot answer early or fake a timestamp.

Players inside a sector are never its validators (`excludeAccounts`), however close they are.

## Do sectors pay off?

- **For the world as a whole: yes, massively.** Cost per host depends on the players in its sector, not on the total. An empty region costs nothing, and 10,000 players spread over a continent are ~150 cheap sectors.
- **For a single hot spot: sectors alone, only up to a point.** Sectors cannot split a fight smaller than its interaction range. Crowd shards take over there: the spot gets one host per 60 players, and 3,150 players around one boss stay under a home upload per host. Past a few thousand in one spot, budgeted replication, a lower rate between hosts and time dilation still help.
