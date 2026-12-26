**English** · [Español](ROADMAP.es.md)

# Roadmap

What comes after 0.5, what could go wrong in each part, and what was decided on the way, so nothing agreed is forgotten. What there is today is in [How it works](docs/guide/how-it-works.md); what each version changed, in the [CHANGELOG](CHANGELOG.md).

## 0.6: a network of hubs, documents and asynchronous games

New features, added without changing anything of 0.5.

| Part | What could go wrong, and how it is guarded |
|---|---|
| `doc` | Merges without conflicts (CRDT), offline too: counter, set, map, list, text, and an adapter for a proven library; roles signed by the hub; snapshots on the hub |
| `secret` | Commit, then reveal; nobody reads or changes it before its time |
| Asynchronous games and documents kept on the hub (both hubs) | For `turns` and `doc` |
| Crafts and upgrades the hub does by itself, from a catalogue of recipes (`hub.craft`) | Today what takes a player's items needs a machine of the game's owner to sign it; all or nothing, once, the same in both hubs |
| Telemetry, and its part of the panel | Opt-in, without personal data |
| Web Push; webhooks for verdicts, bans and appeals | |
| Mail from the staff to one player (an inbox on the hub) | Read by that account only; what it brings, claimed once |
| Anchors near the root of a crowd's trees, and links with them over WebTransport (UDP) | In one of the two trees only, so one that goes leaves the other whole; a liar cannot put it under a false root |

The network of hubs:

| Part | What could go wrong, and how it is guarded |
|---|---|
| Data spread by rendezvous hashing over the hubs | Adding a hub moves only its share |
| Heartbeat through the mesh | |
| Trades across hubs | None creates or loses value, even if a hub falls halfway |
| Merged rankings, federated panel, OpenMetrics | The panel shows the network's totals |
| A boss in parts that depend on each other | Each part its own committee (parts that do not depend on each other already are); what one part does to another agreed by both in the same tick, so neither acts on the other's old state |
| A crowd that re-checks ticks | Players following a thing check a sample of its ticks, so a leader and its committee together cannot lie to the crowd |
| Committees without a leader (optional) | Every member orders the actions the same way (by time, within the rewind limit), so no member waits for another's tick |

### Towards millions

Games do not go through the hub, so reaching millions depends on spreading the data and taking away the hub's work that grows with every connected player.

| Change | How |
|---|---|
| The heartbeat goes through the mesh | Revisions, bans and presence spread between neighbours; only a sample asks the hub. With a million players asking every 25 s that is 40,000 requests a second; with 1 % asking, about 400 |
| Data spread by rendezvous hashing | Accounts, rooms, guilds and unique names each go to a hub anyone can compute from the hub list; adding a hub only moves its share |
| Trades across hubs | Locked on the payer's hub, credited on the receiver's, confirmed with signed receipts |
| Global rankings | Each hub computes its top; merging the tops gives the exact global top |
| Already global | Publications and bans (signed documents players pass on), public randomness (drand), the hub's signature checked without asking it |

Rules from now on, so the door stays open: every identity and seat is signed with the hub's public key; no id says which hub it lives on; presence and revisions travel through the mesh from the start. A single global market with millions buying the same item needs to be split by item or a service of its own.

## Later

- Native core: WebAssembly build, Godot GDExtension, Unreal plugin and Unity package with prebuilt binaries, native ports of the ECS, rules and mesh runtime ([plan](native/README.md)).
- Database storage for the Node hub (PostgreSQL, SQLite, Cloudflare D1/Durable Objects); today it persists with snapshots, and large games use the PHP hub.
- Google Play refunds pulled automatically (voided purchases API), and Apple OCSP checks.
- Engine adapters for Phaser and PixiJS.
- Independent security audit of the Proof-of-Play protocol.

## Rules every piece meets

These hold for every role a player can have (tree root, relay or leaf; committee leader or member; carrier of others' messages; the hub itself), and every piece is tested against them on the simulated network before it is delivered.

| Rule | What it means | How it is checked |
|---|---|---|
| A slow player slows nobody else | Every wait has a deadline. A player that answers late in a role is treated as gone in that role and replaced; the others never wait for it. A queue to one player never holds back the messages to another | `SimNet.slow` on each role: the others' latency stays as without it |
| A player that goes stops nobody | Every role has a successor that takes over within a lease (about 2 s), from the last confirmed state | `crash`, `vanish` and `split` on each role, over several seeds |
| Nothing twice | One leader per term, one root per run, one owner per thing; every action, hit and message has an id and counts once; seats are given by the hub one at a time | Counts checked exactly after every fault |
| Nothing lost | What was confirmed is in two places; what was not is sent again by whoever still has it | Exact totals after crashes and splits |
| Nothing false | What matters is signed by whoever may say it and checked before it counts; a liar is found and let go | `SimNet.tamper`: a liar on every role |
| Everything bounded | Every map, queue and message has a limit; what comes from the network is checked before it is used | Fuzzing and size limits in the tests |
| The same every time | Simulated tests are seeded: a fault found once is found again | `ARENA_SEED`, `SimNet` seeds |
| Delivered whole | Both hubs identical (conformance), documentation in English and Spanish, CHANGELOG, a test that failed before each fix of released code and its AUDIT row, the full CI | Every delivery |

## Decided, and why

- **The packages stay as they are.** A game installs `mesh2play`, and what is new goes inside the package it belongs to. There is a new one only for something optional that most games would not want to carry, as `game` and `anchor` are.
- **TURN is optional, never needed**, and so are edge hubs, anchors and witnesses: a game works with the home hub alone, on any PHP hosting.
- **Nobody loses anything because somebody says so**: only a verdict takes, with a proof that can be run again.
- **No game cells on edge servers**: they solve connectivity, but need a server apart from the hosting and bring play back to it.
- **No host for the others, and no hosts by sectors**: committees, areas and budgets do that work with nobody to wait for.
- **No central hub for totals**: with several hubs, a panel that merges them.
- **No EigenTrust**: reputation comes from the game's own machines outward.
