# Mesh2Play 0.5: architecture

> **Design contract, not released.** The code today is 0.4. This page and the API in [`api/`](api) describe 0.5; every TypeScript block here compiles against that API (`npm run docs:check`). When 0.5 ships, it moves into the documentation site. Spanish: [architecture.es.md](architecture.es.md).

Mesh2Play 0.5 rebuilds the network side of the library around five pieces and one entry point, `joinWorld`, so that any online game or collaborative app runs without a game server, nobody waits for anybody, and no TURN server is needed.

**Why.** Races played side by side stuttered, and every screen froze for seconds when someone left or lost signal. The root cause was the "everyone waits for everyone" model (rollback) and depending on one player as host. The library also asked developers to choose among too many pieces per genre (`Netplay`, `Replicator`, `WorldLinks`, sectors, tribunals, Weave Relays, TURN).

**Principles:**

1. One entry point and six kinds of data: the developer says what each thing is, not which algorithm to use.
2. Nobody waits for anybody: every player is in charge of what it controls; a drop only affects whoever drops.
3. No node is essential and none carries everyone.
4. One way to work per piece and, at most, one fallback.
5. Everything identifiable: players, things, actions, links and publications have an id.
6. Nobody loses anything without a reproducible proof.
7. Modular: each piece is a package with a small interface that can be replaced.
8. Clean: no deprecated or duplicate code, documentation in English and Spanish with diagrams, and the PHP hub still runs on any web hosting.

## Anchored Mesh: five pieces

The architecture keeps its name, Anchored Mesh: players play with each other in a mesh, and a minimal hub anchors what has to last. Two configurable layers sit on top of the pieces and serve every game: rooms and running the game.

```mermaid
flowchart TB
  game["Your game or app: rules and drawing"] --> entry["joinWorld(): one entry point"]
  entry --> layers["Configurable layers: rooms, running the game"]
  layers --> p1
  subgraph pieces[" "]
    p1["1 · Identity: Anchor hub"]
    p2["2 · Connection: Weave"]
    p3["3 · Mesh: Weave + Netmap"]
    p4["4 · State: Verified P2P"]
    p5["5 · Trust: Proof-of-Play"]
  end
  p1 -.-> f1["Guest, nothing kept"]
  p2 -.-> f2["A neighbour relays; else the hub"]
  p3 -.-> f3["Closeness in the game"]
  p4 -.-> f4["Echoes when someone drops"]
  p5 -.-> f5["The hub decides without witnesses"]
```

| Piece | Name | What it does | Fallback |
|---|---|---|---|
| 1 · Identity | Anchor hub | Accounts, signing keys, room seats, saves, publications, ban lists | Guest, nothing kept |
| 2 · Connection | Weave | Direct links between players, with free STUN from the hub | A neighbour relays; with none, the hub |
| 3 · Mesh | Weave + Netmap | Neighbours by latency and interest; a broadcast tree that repairs itself | Closeness in the game until latency is measured |
| 4 · State | Verified P2P | Six kinds of data; everyone in charge of their own, nobody waits | Echoes: stand-ins that keep moving whoever drops |
| 5 · Trust | Proof-of-Play | Provisional actions, witnesses, outside audits, undo in a chain | The hub decides when there are no witnesses |

TURN stops being a piece. It stays available for whoever wants it, but no game needs it: players without a direct link reach each other through a neighbour, and as a last resort through the hub.

## Glossary

| Name | What it is |
|---|---|
| Anchored Mesh | The whole architecture: a mesh of players plus a hub that anchors what lasts |
| Anchor hub | The minimal server (PHP or Node, identical): identity, seats, saves, publications, verdicts |
| Weave | The mesh: direct links, neighbours, broadcast and relaying. Replaces Weave Relays |
| Netmap | Latency map (Vivaldi coordinates): estimates the round trip between two players without measuring it |
| Verified P2P | State without waiting: everyone in charge of their own, everything signed |
| Echo | A stand-in that keeps moving whoever drops. It only moves; it never attacks, picks up or trades |
| Proof-of-Play | Trust: provisional actions, witnesses, outside audits and undo in a chain |
| Committee | A dynamic group of players that computes a shared thing and compares the result every tick |
| Aggregator | A player that adds up the actions of many and passes the state down, so nobody talks to everyone |
| Seat | Permission signed by the hub to be in a room; the others only accept players who bring one |
| Publication | News, event, configuration or notice signed by the hub, with an id, a version and a schedule |
| Provisional action | An action with consequences: seen at once, kept only once confirmed |
| Reproducible proof | Signed inputs, the rules version and the tick where something does not add up; anyone can replay it |
| Rules version | The code and configuration a match was played with; audits replay with it |
| Importance | What the developer declares per kind of shared thing; the size of its committee follows |
| Budget | What a device can carry (upload, CPU, battery); it is never given more |

## For developers: `joinWorld` and six kinds

The developer writes the rules and declares what each thing is. Nothing else to choose.

```ts
import { joinWorld, own, presence } from 'mesh2play';

type Runner = { x: number; vx: number };
type Pad = { left: boolean; right: boolean };

const world = await joinWorld({
  hub: 'https://my-hub.example',
  game: { id: 'race', version: '1.4.0' },
  things: {
    runner: own<Runner, Pad>({
      idle: { left: false, right: false },
      spawn: () => ({ x: 0, vx: 0 }),
      step: (r, pad, ctx) => ({ vx: pad.right ? 4 : pad.left ? -4 : 0, x: r.x + r.vx * ctx.dt }),
    }),
    cursor: presence<{ x: number; y: number }>(),
  },
});

const boss = world.shared<{ hp: number }, { damage: number }>('boss-1', {
  importance: 'high', // a committee of three keeps it
  spawn: () => ({ hp: 5000 }),
  step: (b, hits) => ({ hp: Math.max(0, b.hp - hits.reduce((s, h) => s + h.data.damage, 0)) }),
});
world.move({ left: false, right: true });                 // mine: at once, nobody waits
const hit = world.act('hit', { target: 'boss-1', damage: 12 }); // provisional until confirmed
console.log(await hit.settled);                           // 'confirmed', 'conflict' or 'undone'
```

| Kind | What it is | Examples | How it is checked |
|---|---|---|---|
| `own` | What a player controls | Character, car, ship | Replaying its signed inputs with the rules |
| `shared` | What is simulated for everyone | Boss, ball, NPC, physics objects | A committee compares every tick; replay |
| `turns` | Actions in order, live or asynchronous | Chess, cards, board games | Each move checked with the rules |
| `doc` | Something several people edit at once | Whiteboard, editor, kanban, block terrain | Signed changes; changes without permission refused |
| `presence` | What only matters now | Cursors, who is typing, emotes | Not checked: worth nothing |
| `secret` | Hidden until revealed | Cards in hand, fog of war, quiz answers | Commit, then reveal; checked at the reveal |

**Lockstep mode.** When every screen must agree tick by tick: fighting games for 2 to 4 (with rollback) and real-time strategy with thousands of units (only orders travel). It is a way to run a room's match, `lockstep(world, { match, players, start, sim })`, not another kind of thing.

```ts
import { joinWorld, turns, secret, doc, presence } from 'mesh2play';

type Table = { pile: number[]; played: number };
type Move = { card: number };

const cards = await joinWorld({
  hub: 'https://my-hub.example',
  game: { id: 'cards', version: '2.0.0' },
  things: {
    table: turns<Table, Move>({
      start: () => ({ pile: [], played: 0 }),
      valid: (_t, m) => m.card >= 0,
      apply: (t, m) => ({ pile: [...t.pile, m.card], played: t.played + 1 }),
      mode: 'async', // players need not be online together
    }),
    hand: secret<number[]>(),
  },
});
await cards.secret<number[]>('hand').commit([3, 7, 9]);
cards.turns<Table, Move>('table').play({ card: 7 });

const board = await joinWorld({
  hub: 'https://my-hub.example',
  game: { id: 'whiteboard', version: '1.0.0' },
  things: { notes: doc({ schema: 'map', defaultRole: 'editor' }), cursor: presence<{ x: number; y: number }>({ rate: 20 }) },
});
const notes = await board.doc('notes', 'team-42');
await notes.share('a-player-key', 'reader');
board.presence<{ x: number; y: number }>('cursor').set({ x: 120, y: 80 });
```

| Game or app | What it declares |
|---|---|
| Shooter, battle royale | `own` + `shared` (vehicles, crates); rewind for shots included |
| Racing | `own` + `shared` (track items) |
| Sports | `own` + `shared` (the ball: control passes to whoever touches it) |
| Fighting | `own` + lockstep |
| Real-time strategy | lockstep + `secret` (fog of war) |
| MMO, ARPG | `own` + `shared` (bosses, NPCs) |
| Survival, block worlds | `own` + `shared` + `doc` (terrain) |
| Cards, board games | `turns` + `secret`, live or asynchronous |
| Quiz, party games | `turns` + `secret` + `presence` |
| Idle, asynchronous PvP | `turns` asynchronous, kept on the hub |
| Whiteboards, editors, kanban | `doc` + `presence` |
| Social spaces, live events | `own` + `presence` + publications |

The library never draws: it handles data and `step`, so it works with any engine (Phaser, Three.js, Babylon…). With `dev: true`, every action is replayed locally at once and the library warns when the game is not deterministic, before it ships. The pieces underneath stay usable on their own.

## Weave: connection, mesh and relaying

Weave links each player directly to a few neighbours chosen by latency and interest, broadcasts through a tree and relays for players without a direct link.

```mermaid
flowchart LR
  hub["Anchor hub: sign in, save, last resort"] -.-> mesh
  subgraph mesh["Weave: neighbours chosen by latency (Netmap)"]
    ana["Ana: her character"] --- ben["Ben: boss committee"]
    ben --- cris["Cris: witness"]
    cris --- dani["Dani: Echo, dropped"]
    ana -. "relayed by Ben" .-> cris
  end
```

| Mechanism | What for | Basis |
|---|---|---|
| Direct link | WebRTC with free STUN from the hub; a fast lane without resends and a reliable one | Exists (`PeerLinks`, `RtcPeer`) |
| Netmap | Estimate the round trip between two players without measuring; fed by existing traffic | `Netmap` (Vivaldi coordinates with height) |
| The game's mesh | Every player of a game keeps a few neighbours, the nearest on the Netmap from the mesh room's public notes, computers first, one at random; rooms are a layer on top | `GameMesh` (the reserve view of HyParView in 3c) |
| Broadcast tree | Every message reaches everyone at O(n) cost; the tree repairs itself and is built with the Netmap | Plumtree |
| Who is near in the game | Knowing your cell's neighbours is enough to learn who enters your area; a newcomer's question goes to whoever is nearer its place; places go with their speed | `Areas` (a Voronoi overlay, VON) |
| Interest sets | Full rate for those a player looks at (its nearest, its focus, whoever it dealt with), every 200 ms for the rest | `Areas` (as in Donnybrook) |
| Relay by neighbour | A player without a good direct link is reached through a neighbour who sees both, sealed end to end: introduced for the pair when there is none, or a detour faster than the direct route | `Weave` (introductions, detours), `SealKeys` |
| Each player's network | Two STUN answers tell an easy NAT (one public port) from a hard one (a port per destination), and whether UDP is blocked or IPv6 is there | `probeNat` |
| Proven carriers | A carrier is chosen by results, not by its NAT type: a computer that already links without TURN to players on hard networks | `reachesHard` |
| Last resort | With no neighbour to relay, the hub: polling in PHP, WebSocket in Node; a Node edge next to a PHP hub gives the fast lane | Exists (the edge as the fast lane next to PHP in phase 3c) |

The ways, best first. A pair goes as high up the list as it can, and a pair that fails tries again less and less often, and at once when the network changes:

```mermaid
flowchart TB
  d["1 · Direct: IPv4 or IPv6, no server"] --> n["2 · A neighbour that reaches both without TURN"]
  n --> h["3 · The hub: Node fast, PHP slow"]
  h --> t["4 · TURN, only if the game configured one"]
```

TURN goes last even when it works: while a computer of the room carries the pair without TURN and not much slower (40 ms at most), it does, and the TURN link waits as a standby. Browsers cannot open ports of their own, so the tricks of native tools (several ports at once, port guessing) are out of reach; two players alone on hard networks, or a network that blocks UDP, still need the hub or a TURN.

- **Scale.** Each device's work depends on its interest set, not on how many play: a phone in a quiet area does the same with 100 players in the world as with 100,000.
- **Same local network.** Browsers hide local addresses (mDNS) and many routers do not let two devices on the same Wi-Fi meet through the public address; they then reach each other through a neighbour. If the game has voice chat and the player allows the microphone, the browser shows local addresses and the link becomes direct. Optional, and never asked for this alone.
- **Optional TURN, used last.** Whoever wants it can use one (the hub already hands out provider credentials), close to the players: through TURN every message goes to the server and back, so it only carries what no player can.
- **No-hub mode.** For games with nothing to keep: players enter with a link or a QR code (`ManualSignaler` exists) and the mesh introduces newcomers. A Morton curve turns world areas into keys that keep closeness, to find players of an area without a central point.
- **Visible.** The `?net` readout and the staff panel show each link's route (local, internet, neighbour, hub) and round trip, and each player's network (easy or hard NAT, UDP blocked, IPv6).

## Verified P2P: state without waiting

Every player is in charge of what it controls and sees it at once; it sees the others interpolated, and nobody waits for anybody.

### `own`

- **Adaptive buffer:** each neighbour gets the smallest interpolation buffer its network needs (mean plus four deviations of the jitter, as TCP does); on the same Wi-Fi it is almost zero.
- **Hermite interpolation** with velocity: others move along smooth curves.
- **Dead reckoning with a threshold:** the sender runs the same Echo the others will run and only sends when the prediction drifts past a threshold. The Echo and the data saving are one mechanism.
- **Echoes:** by default they keep doing the last thing and slow down, with the game's rules. With a guide, each player sends its intent (where it heads, whom it chases) a few times a second. A custom `echo()` is optional. An Echo never attacks, picks up or trades.
- **Priority accumulator:** with a byte budget, what matters and is near goes first, and nothing waits forever.
- **Visibility:** a player only sends its position to whoever can see it (`visibleTo`). Saves data and holds back wallhacks.
- **Rewind:** a hit is checked against what the attacker saw, within a limit: the action carries the tick the attacker saw, and the owner keeps its last `rewind` ms (`AffectContext.at`).

### `shared`

| Class | Example | Who runs it |
|---|---|---|
| Ambient (`ambient`) | Birds, fixed patrols, weather | Nobody: every screen computes it from the seed and the time |
| Reactive (`low`) | A chasing enemy, a door | One owner |
| Valuable (`normal` and up) | A boss, a chest with loot | A committee sized by importance; audit of what is kept |

- **Committee size.** With a share *p* of cheaters, every member is a cheater with probability *p*^k. For an accepted risk the size is k = ⌈log(risk) / log(p)⌉, at least 2 (a drop pauses nothing) and at most the candidates. One member broadcasts the state; the others compute and compare a hash.

| Importance | Accepted risk | Members with *p* = 10 % |
|---|---|---|
| `ambient` | — | none |
| `low` | — | 1 owner |
| `normal` | 1 in 100 | 2 |
| `high` | 1 in 1,000 | 3 |
| `critical` | 1 in 100,000 | 5 |

```ts
import { committeeSize } from '@mesh2play/verified';

committeeSize({ importance: 'high', cheaters: 0.1, candidates: 12 }); // 3
```

- **Who joins.** Candidates: the players with the thing in their area (Voronoi). Order: rendezvous hashing weighted by capacity (network, computer or phone, battery, visible tab, time present). Every screen reaches the same answer without voting.
- **Effects on others** (a hit, a spell): the owner of what is affected applies it. Damage to a boss, its committee; to a player, that player's screen on its own character; an area spell reaches each one affected and each applies it to itself.
- **Deterministic AI:** a boss or NPC depends only on its rules, its seed and the players' positions, so committee members and witnesses replay it alike.
- **Fair order:** every action carries a hybrid logical clock and is ordered by when it happened (within the rewind limit), not by when it arrived. Being on the committee gives no edge.
- **Handover without pauses:** the next ones on the list already receive the state as witnesses; when a member drops, another carries on from the last state. A shared thing never becomes an Echo.
- **Control follows contact:** the ball passes to whoever touches it.
- **What nobody sees, sleeps.** On waking it catches up with a formula from the time passed. Reactive things of one area are assigned together, by map chunk.
- **Few candidates:** when a thing asks for 3 members and only 2 players are near, it uses those, and what it gives of value stays provisional until an outside audit. A lone player computes everything on its device, as in a single-player game; only what will be kept is audited.

### The other kinds

- **`turns`:** moves ordered by logical clock and checked with the rules; asynchronous games are kept on the hub.
- **`doc`:** merges without conflicts (CRDT), offline too. An adapter for a proven CRDT library and a few simple built-in types (counter, set, map, list, text). Roles (owner, editor, reader) signed by the hub.
- **`presence`:** last write wins, low priority, not checked.
- **`secret`:** commit, then reveal; nobody reads or changes what is hidden before its time.
- **Lockstep:** rollback for fighting games (on `RollbackSession`), and lockstep of orders for real-time strategy.

## Proof-of-Play: trust without a game server

Nobody loses anything without a reproducible proof. Killing someone, picking up loot, crossing the line or trading is seen at once but stays provisional; the hub only keeps what is confirmed, and what is under review waits, it is not removed.

```mermaid
flowchart TB
  a["Provisional action: seen at once, signed"] --> c["Witnesses and auditors replay it with the rules"]
  c --> v["Valid: counts, the hub keeps it"]
  c --> k["Conflict: the rules decide, nobody punished"]
  c --> t["Proven cheat: undone with all it caused"]
```

| Outcome | When | What happens |
|---|---|---|
| Valid | The replay gives the same result, or differs less than the network tolerance | It counts and is kept |
| Conflict | Lag, two actions at once, missing data, different versions, a determinism bug | The rules decide (logical clock order); never punishes anyone |
| Cheat | Only with proof of the impossible: forged signature, an input that cannot give that result, more speed or damage than the rules allow, acting without input, contradicting what others signed | That action and everything it caused are undone |

**Who checks:**

- **Witnesses inside the match**, drawn with the beacon (exists) and weighted by reputation, so nobody picks their friends.
- **Outside auditors for what leaves the match** (experience, items, currency, rankings): players outside that match, drawn at random. With none online, what was earned waits. A small game can run its own auditor in Node.
- **Audits hold later too:** signed logs are kept, and a cheat found days later is undone the same way.

**Mechanisms:**

- **Tamper-evident log:** every action carries the hash of the previous one, and a Merkle root is signed now and then (`merkle.ts` exists). An auditor asks for one piece with its proof.
- **Sampled audits:** someone cheating in a share *f* of their actions is caught by *k* random checks with probability 1 − (1 − *f*)^*k*.
- **Undo in a chain:** every action points by hash to what caused it; undoing removes the action and its descendants, on the hub too (items, currency, ranking, what was traded with them).
- **Native Ed25519** in browsers (Firefox 129, Safari 17, Chrome 137); the current JavaScript implementation stays as the fallback.

```ts
import { detection, checksFor } from '@mesh2play/proof';

detection(0.05, 60);   // ≈ 0.954: cheating in 5 % of actions, 60 checks
checksFor(0.05, 0.99); // 90 checks for 99 %
```

**Guarantees against mistakes:**

1. A cheat verdict carries its proof, and anyone can replay it. Whoever accuses with a proof that does not replay is exposed: they signed something false.
2. One auditor alone condemns nobody: a quorum is needed. The Node hub can replay the proof itself; the PHP hub relies on the quorum and on appeals.
3. Only what is needed is undone: the impossible action and what depended on it.
4. A ban only follows forged signatures or repeated impossible actions, never one isolated mismatch.
5. The player can appeal and ask for an audit with more auditors.

**Determinism.** When one player does not add up, it is investigated. When nobody does, it is a bug in the game: marked as a conflict, nobody punished, and the developer is told.

**Reputation.** The hub keeps, per account, the actions confirmed and refuted; new accounts weigh little when witnesses are drawn. EigenTrust is discarded: it has been shown to be gameable with fake accounts.

**Colluders.** What stays in the match does not matter. What leaves it goes through an auditor they do not choose. Letting someone win within the rules cannot be caught by replaying: patterns are flagged (always the same group, always the same winner) and what can be won against the same rivals is capped; the game decides.

## Robustness: load and cascades

No node is essential and none carries everyone. This is the lesson of Skype's outage in December 2010: a few supernodes carried many users, a client bug took many down at once, and their load piled onto the rest, which fell too.

| Risk | Protection |
|---|---|
| A shared thing with hundreds of players (a boss with 500) | A committee instead of one owner, and an aggregation tree: actions that add up are summed on the way, and the state goes down the broadcast tree |
| A good computer turned into a supernode | Two random choices: to relay, aggregate or join a committee, two candidates are drawn and the less loaded wins (maximum load around log log n) |
| A cascade when someone drops | Rendezvous hashing weighted by capacity: only what the dropped node had moves, spread over many (already used by `pickEdge`) |
| Saturated devices | A budget per device: never given more; when full, the least important updates slow down instead of hanging |
| Everyone reconnecting at once | Waits that grow on each attempt, with a random part; the hub admits entries at a controlled pace |
| A game release with a bug (what set Skype off) | Releases in stages (a share first); a minimum version from the hub (exists); every message validated and fuzzed; a neighbour causing errors is isolated |
| The hub goes down | Matches go on between players; identities have a grace period; the ban list is cached on every device; only new entries and saves wait |

```mermaid
flowchart TB
  subgraph committee["Boss committee: same simulation, results compared every tick"]
    ben["Ben"] -.- cris["Cris"] -.- eva["Eva"]
  end
  a1["Aggregator: adds up hits"] <--> ben
  a2["Aggregator"] <--> cris
  a3["Aggregator"] <--> eva
  p1["Players 1 to 170"] <--> a1
  p2["Players 171 to 340"] <--> a2
  p3["Players 341 to 500"] <--> a3
```

A crowd of phones with little upload slows down (fewer updates of distant players) instead of falling; how much it holds is measured in the load test, with three scenarios: a boss with 500 players, 30 % of the nodes dropping at once, and a mass entry after the hub goes down.

### Towards millions: a network of hubs (0.6)

Games do not go through the hub, so reaching millions depends on spreading the data and taking away the hub's work that grows with every connected player.

| Change | How |
|---|---|
| The heartbeat goes through the mesh | Revisions, bans and presence spread between neighbours; only a sample asks the hub. With a million players asking every 25 s that is 40,000 requests a second; with 1 % asking, about 400 |
| Data spread by rendezvous hashing | Accounts, rooms, guilds and unique names each go to a hub anyone can compute from the hub list; adding a hub only moves its share |
| Trades across hubs | Locked on the payer's hub, credited on the receiver's, confirmed with signed receipts |
| Global rankings | Each hub computes its top; merging the tops gives the exact global top |
| Already global | Publications and bans (signed documents players pass on), public randomness (drand), the hub's signature checked without asking it |

Rules from now on, so the door stays open: every identity and seat is signed with the hub's public key; no id says which hub it lives on; presence and revisions travel through the mesh from the start. A single global market with millions buying the same item needs to be split by item or a service of its own.

## Rooms

A room is a configurable layer on the mesh: a named group plus seats, visibility, a room owner and settings. Without a room, a player is in the game's open world: each one links with the players near it (`Areas`). The same room serves 2 or 2,000: past 16 seats it plays by areas by itself.

| Visibility | Who enters |
|---|---|
| `public` | Anyone; listed and in quick play |
| `private` | Whoever has the code or the link; the link is signed, expires and can have a number of uses |
| `friends` / `guild` | The creator's friends or guild members |
| `invite` | Only those invited by name |

The game owner sets room types in the hub configuration (same options in PHP and Node); each room's creator chooses within them.

```php
'room_types' => [
  'race'  => ['max' => 8, 'spectators' => 20, 'visibility' => ['public', 'private'], 'guests' => true, 'hold_seconds' => 60],
  'guild' => ['max' => 200, 'visibility' => ['guild'], 'persistent' => true],
],
```

**Seats keep the limit.** The hub hands out seats one at a time: when two take the last one at once, one gets in and the other joins the waiting list. Players inside only accept whoever brings a valid seat, even when a neighbour introduces them. In no-hub mode the room is a `shared` thing and its committee hands out seats in logical clock order.

- **Limits:** `max` players, spectators apart (they watch, do not act, take no player seat), reserved seats (staff and players invited by name) and a waiting list.
- **Drops:** the seat is kept for a while (configurable) while the Echo stays in the match; then the first one waiting gets in.
- **No host to depend on:** the room lives while anyone is in it. Its owner can kick, ban from the room, lock it, change settings and hand it over; when the owner leaves, ownership passes to the player there longest, without a vote (a persistent room keeps its owner).
- **Kicking is revoking the seat:** the hub revokes it and the others stop accepting that player at once.
- **Settings** (mode, map, language, rules): a small signed document only its owner edits.
- **Lifetime:** created with the first player, closed when empty; a persistent room (a guild hall, a player's world) is kept on the hub.
- **Quick play and matchmaking** by skill, language and latency (Netmap), filling gaps.
- **The public room list** is published as a summary with a revision, so thousands looking do not load the hub.

```ts
import type { World } from 'mesh2play';

async function openRace(world: World): Promise<string> {
  const room = await world.rooms.create({ type: 'race', visibility: 'private', max: 6 });
  room.on('change', (r) => console.log(`${r.players.length} in the room`));
  return room.link({ uses: 5, expiresIn: 3600 }); // signed, expires, limited uses
}
```

## Running the game

The game owner manages and sees everything that happens, even though matches do not go through the hub: the hub signs and schedules, the mesh spreads.

**Ban lists kept by the mesh.** The hub signs a list of who may not play (a mark of each device key, the newest 1,000) that players pass on: a banned player stops being accepted within seconds, and a ban lifted goes round the same way. For a time or until lifted. Mutes and kicks stay.

**Panel.** `/admin` on every hub, the same page on both: who is online and how, reports, verdicts (with what they would undo, before doing it) and appeals, a player, publications, rooms (list, close), maintenance, what the hub noticed and all the staff did. Staff roles with permissions: each sees its part. For 0.6: telemetry, and webhooks for verdicts, bans and appeals.

**Telemetry without loading the hub.** Every minute each player sends fixed-size summaries that add up: HyperLogLog (unique players), Count-Min (who gathers most reports, which errors repeat) and histograms (latency percentiles). The hub's work does not grow with what happens in matches.

**Publications.** Everything the staff publishes and has not ended goes in one document signed by the hub, each with an id, a version and a schedule. The polls players make anyway say there is a newer one; the first to hear asks the hub for it and passes it on. Each screen turns each thing on at its time with the shared clock, with no scheduled task on the server. An event or a setting starts, changes and ends a minute after it is said at the earliest, so every screen turns it on at the same tick and no committee runs a tick by two different ones.

```mermaid
flowchart TB
  panel["Owner's panel: write and schedule"] --> hub["Anchor hub: signs one document, raises the revision"]
  hub --> first["The first player to hear asks for it"]
  first --> mesh["Weave: neighbours pass it on, room to room"]
  mesh --> screen["Every screen turns it on at its time"]
```

| What | How it works |
|---|---|
| News and notices | Several at once, text per language, start and end |
| Live events | Schedule, settings and content |
| Remote configuration | `ctx.config` in the rules: the value of the tick, the same on every screen |
| Gifts, to everybody or to some | Stored once with a rule for whom they are for: one player or a million cost the same; claimed once per account, given by the hub |
| Urgent notice during a match | Reaches everyone in seconds: the hub answers a few of the polls waiting at once, the mesh does the rest |
| Maintenance and newest version | In the hub's status |
| Notices outside the game | Today's webhooks; Web Push (0.6) |
| Mail to one player (0.6) | On the hub, per account |

Audiences go by language, device, version, role, world, percentage, or tags only the game knows (country, level). The percentage comes from a hash of account and publication: no lists, the same player always falls on the same side, and going from 10 % to 50 % only adds players.

```ts
import type { World } from 'mesh2play';
import type { AdminAdded } from '@mesh2play/hub';

async function weekend(admin: AdminAdded): Promise<void> {
  await admin.publish({
    id: 'double-xp', type: 'event',
    from: Date.UTC(2027, 0, 8, 17), until: Date.UTC(2027, 0, 10, 23),
    title: { en: 'Double XP', es: 'Doble XP' }, content: { xp: 2 },
  });
  await admin.publish({ id: 'thanks', type: 'news', title: 'Thank you for playing', gift: { add: { gold: 100 } } });
}

async function inGame(world: World): Promise<void> {
  const rate = world.published.config('dropRate', 0.05);
  for (const e of world.published.events) console.log(e.title, rate);
  for (const n of world.published.news) if (n.gift) await world.published.claim(n.id);
}
```

**A view of all hubs.** There is no central hub: it would be one more thing that can fall and a bottleneck. Instead, a federated panel: the panel of any hub can show the totals of the whole network.

- Every hub publishes a signed summary each minute: counters (players, rooms, matches, economy), the fixed-size summaries that add up, and its health.
- The panel downloads every hub's summary and adds them up. Unique players come out within about 1 % (HyperLogLog); the rest is exact.
- A click on a hub opens its own panel. Staff roles hold across the network because they are signed.
- A ban goes to the hub that owns that account (rendezvous) and spreads to the whole network with the ban list.
- Optionally, an observer (Node, or a scheduled task in PHP) keeps the summaries to show trends and alerts by webhook. If it falls, nothing else is affected.
- Every hub exposes its metrics in OpenMetrics format, for owners who already use Prometheus or Grafana.

## Packages

Six packages for the network (one per piece, plus the core and the entry point) and an optional one of game helpers, where 0.4 had twelve. Each is named after its concept. What only a server uses, or is heavy, has a way in of its own (`@mesh2play/hub/server`, `@mesh2play/weave/msgpack`, `mesh2play/i18n`), so a game carries only what it uses: the release checks it.

| Package | Holds | Comes from |
|---|---|---|
| `mesh2play` | `joinWorld`, the six kinds, rooms, publications, `?net` readout; the player's session, controls and smoothing | `sdk`, `client` |
| `@mesh2play/core` | Hashing, seeded random, deterministic math, fixed-step loop, versions, mergeable summaries | `core` |
| `@mesh2play/weave` | Transports, signalling, Netmap, neighbours, areas, trees, relaying, chat, voice, simulated network | `net`, `mesh` |
| `@mesh2play/verified` | Verified P2P: the six kinds inside, Echoes, committees, aggregation, rollback and lockstep, replication by changes | `sync`, `mesh` netplay |
| `@mesh2play/proof` | Proof-of-Play: signatures, draws, checkpoints, receipts, votes, audits, disputes, reputation | `trust` |
| `@mesh2play/hub` (+ `hub-php`) | Anchor hub: accounts, seats, saves, economy, publications, panel, conformance | `hub`, `auth` |
| `@mesh2play/game` (optional) | Game rules, world, physics, paths, maps, voxels, ECS | `rules`, `world`, `ecs` |

Dependencies go one way: `core` ← `proof` ← `hub` ← `weave` ← `verified` ← `mesh2play`. Proof-of-Play is under the network, as links and trees sign what they carry; `weave` signals through the hub's client. `@mesh2play/game` does not depend on the network, so single-player games can use it too.

## Phases

| Phase | What | Done when |
|---|---|---|
| 1 · Contract | This page in English and Spanish, the API in `api/`, glossary, packages | It reads clearly; the API and every block here compile |
| 2 · State without waiting, rooms | `joinWorld`, `own`, `presence`, Echoes, adaptive buffer, Hermite, dead reckoning, lockstep on `RollbackSession`, seats in both hubs, native Ed25519; Platform Race moved over | With 4 players (2 phones, 2 computers) a drop or a leave stops nobody (0 waits in `?net`); simulated networks with 10 % loss, 100 ms jitter and 5 s cuts; seat conformance in both hubs |
| 3 · Weave and shared things | 3a: each player's network, TURN last, proven carriers, fewer retries of pairs that cannot link. 3b: the game's mesh by latency (Netmap, neighbours, carriers introduced from the mesh, detours), rooms as a layer on top, network bridges and old public rooms removed. 3c-1: the game's links opened once by `joinWorld`, rooms as one scene, the open world (Voronoi areas, interest sets, shots checked against what the shooter saw). 3c-2: crowds (each player sees and links with its nearest few, and says whom it sees), big rooms switching to areas. 3c-3: the crowd seen through the neighbours (first hand, about twice a second), actions on far players and on areas, signed and carried by others. 3c-4: what each player may see decided by the game (`visibleTo`, `eyes`, rough places), links signalled through the mesh (keys signed once, signals sealed), crowds of hundreds that keep their nearest. 3c-5: a signed broadcast tree and an aggregation tree (what everyone sees or does to one thing: a boss, a document), a far summary of a crowd beyond what each sees one by one, messages to a neighbour packed per tick, phones as leaves, a Node edge as the fast lane next to a PHP hub, reserve neighbours, an upload budget; checked with 1000 and 2000 in one place (a boss, a war, a parade). 3d: committees, sleep and wake; `turns`, `doc`, `secret`; the `@mesh2play/weave` package | Every pair reaches each other without direct links; TURN carries only what no player can; a committee member dropping pauses nothing; a whiteboard and a card game work |
| 4 · Proof-of-Play | Provisional actions, three outcomes, witnesses, outside auditors, hash chain and Merkle, sampling, undo in a chain on the hub, reputation, appeals, verdicts and reports in the panel, signed ban lists in the mesh | Simulated cheats are undone with everything they caused; 1,000 honest matches with lag give 0 convictions; colluders' winnings are not kept without an outside audit |
| 5 · Running the game, cleanup, load | Publications, the full panel; old code removed; full documentation; migration guide; new examples; 0.5.0 | No unused code or undocumented exports; the load test passes the three scenarios without a cascade |
| 6 · Network of hubs, documents, asynchronous games (0.6) | `doc`, `secret`, asynchronous games kept on the hub, telemetry, Web Push; data spread by rendezvous, heartbeat through the mesh, trades across hubs, merged rankings, federated panel, OpenMetrics | Adding a hub only moves its share; no cross-hub trade creates or loses value, even if a hub falls halfway; the panel shows network totals |

Every phase ends the same way: the full CI (both hubs included), the changed files, and a test on real devices.

## Risks, limits and decisions

| Risk or limit | How it is measured or mitigated |
|---|---|
| A game that is not deterministic | Deterministic math and seeded random; dev mode warns; when nobody adds up, a conflict without punishment |
| Crowds of phones with little upload | Slows down instead of falling; measured in the load test |
| Wallhacks in competitive shooters | Sending positions only to who can see them reduces them; whoever is near needs to know where you are |
| Shared physics in lockstep | Needs a deterministic physics engine; documented |
| Two players alone without a direct link | The hub as last resort (slow with PHP on shared hosting); optional TURN |
| The PHP hub cannot run the game's code | Quorum of auditors and appeals; an optional Node auditor |
| Algorithms validated in papers with simulations | Each is measured in our tests before it is trusted |
| A third-party CRDT library | Licence, size and fit confirmed before phase 3 |
| Web Push on iPhone | Only with the game added to the home screen; documented |

**Decided:** rebuild on the five pieces moving over what is proven (neither patching nor starting over); keep the Anchored Mesh name, Weave replaces Weave Relays, new names Netmap and Echo; rollback stays as the lockstep mode, not a piece; six network packages plus one optional; all together as 0.5.0 with a migration guide from 0.4; TURN optional, never needed; nobody loses anything without a reproducible proof; the PHP hub keeps running on any hosting, the Node hub adds replaying proofs and WebSocket.

**Discarded:** real-time cells on edge servers (they solve connectivity but need a server apart from the hosting and centralise play); match hosts per sector (`WorldLinks`, elastic sectors), replaced by committees, interest areas and budgets; EigenTrust for reputation; a central hub for totals (a federated panel instead).
