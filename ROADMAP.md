**English** · [Español](ROADMAP.es.md)

# Roadmap

What comes after 0.5, what could go wrong in each part, and what was decided on the way, so nothing agreed is forgotten. What there is today is in [ARCHITECTURE.md](ARCHITECTURE.md); what each version changed, in the [CHANGELOG](CHANGELOG.md).

## 0.6: in three stages

In this order: what will be moved is tidied first, and what teaches how to start comes last, when nothing moves any more. Each stage ends whole, with every check passing, and goes to npm as a preview (`0.6.0-alpha.1`, `-alpha.2`…) under the tag `next`: who installs `mesh2play` stays on 0.5, and faults of 0.5 are fixed in 0.5.x.

### Stage 1: tidy, with nothing new

| Part | What could go wrong, and how it is guarded |
|---|---|
| Both hubs and their conformance suite split into smaller files, the same way in each | They do the same as before: the suite that compares them passes unchanged |
| One edge hub, that carries players and answers for the hub | Its load measured first with both jobs at once; tried with one that goes, a stolen key, a room spread over several and a big open world |
| The staff page: search accounts, staff and roles, a calendar, the state of the edge hubs | The list of accounts shows emails: it has a permission of its own |
| What one hub holds, and 2,000 to 3,000 players in one place, measured | It says whether 0.7 is needed |
| Demo: a 3D shooter, a whole project as the race is | It needs one thing new, a match that starts without everybody; it tries fair shots, 3D and big rooms for real |

### Stage 2: features

| Part | What could go wrong, and how it is guarded |
|---|---|
| `doc` | Merges without conflicts (CRDT), offline too: counter, set, map, list, text, and an adapter for a proven library; roles signed by the hub; snapshots on the hub |
| Demo: an app to work together, a document many write at once with a whiteboard inside | Right after `doc`; it starts from `examples/whiteboard` |
| `secret` | Commit, then reveal; nobody reads or changes it before its time |
| Asynchronous games and documents kept on the hub (both hubs) | For `turns` and `doc` |
| Crafts and upgrades the hub does by itself, from a catalogue of recipes (`hub.craft`) | Today what takes a player's items needs a machine of the game's owner to sign it; all or nothing, once, the same in both hubs |
| Mail from the staff to one player (an inbox on the hub) | Read by that account only; what it brings, claimed once |
| Web Push; webhooks for verdicts, bans and appeals | |
| Telemetry, and its part of the panel | Opt-in, without personal data |
| Edge hubs near the root of a crowd's trees, and links with them over WebTransport (UDP) | In one of the two trees only, so one that goes leaves the other whole; a liar cannot put it under a false root |
| A crowd that re-checks ticks | Players following a thing check a sample of its ticks, so a leader and its committee together cannot lie to the crowd |
| A boss in parts that depend on each other | Each part its own committee (parts that do not depend on each other already are); what one part does to another agreed by both in the same tick, so neither acts on the other's old state |
| Committees without a leader (optional) | Every member orders the actions the same way (by time, within the rewind limit), so no member waits for another's tick |
| Demo: an open-world online RPG | Last of this stage, as it uses nearly everything: characters, loot, crafting, trade, guilds, world bosses and crowds. Made in pieces, each one playable |

Committees without a leader and a boss in parts are done only if somebody needs them.

The demos are played from the website, on a computer or a phone, in English and Spanish, with art and names of their own or free. Each is also a test of the library and of its documentation: made with the published packages and the guides alone, as anybody else would. What gets in the way is put right in the library, with its test, or in the guide, never with a patch in the demo.

### Stage 3: easy to start

| Part | What it gives |
|---|---|
| `npm create mesh2play` | Three templates: a game, a virtual room and a board |
| Examples that open in an online editor | Try it with nothing installed |
| Drawings you can touch, moved by the real library | Send the leader away, cut a tree, raise the latency, take the direct link away |
| Documentation of what is new | Each feature is documented when it is made; here the whole is read again |

## 0.7: a network of anchor hubs, optional

It touches accounts and the economy, so it has a version of its own, made only if what is measured in 0.6 shows that one hub falls short. With one hub, everything stays as simple as it is.

| Part | What could go wrong, and how it is guarded |
|---|---|
| Data spread by rendezvous hashing over the hubs | Adding a hub moves only its share |
| Heartbeat through the mesh | |
| Trades across hubs | None creates or loses value, even if a hub falls halfway |
| Merged rankings, federated panel, OpenMetrics | The panel shows the network's totals |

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

- Native core: WebAssembly build, Godot GDExtension, Unreal plugin and Unity package with prebuilt binaries, native ports of the game kit and of the network ([plan](native/README.md)).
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

- **Six packages.** An app installs `mesh2play`, and what is new goes inside the package it belongs to.
- **TURN is optional, never needed**, and so are edge hubs and witnesses: a game works with the anchor hub alone, on any PHP hosting.
- **Nobody loses anything because somebody says so**: only a verdict takes, with a proof that can be run again.
- **No game cells on edge servers**: they solve connectivity, but need a server apart from the hosting and bring play back to it.
- **No host for the others, and no hosts by sectors**: committees, areas and budgets do that work with nobody to wait for.
- **No central hub for totals**: with several hubs, a panel that merges them.
- **No EigenTrust**: reputation comes from the game's own machines outward.
