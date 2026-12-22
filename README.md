<p align="center"><img src="docs/public/banner.jpg" alt="Mesh2Play — online game development library, by Serot.Dev" width="100%"></p>

# Mesh2Play

**Version 0.4.0** · developed by **Serot.Dev** · MIT License

A modular TypeScript library for **developing online multiplayer games and real-time experiences**: action RPGs and MMOs, shooters and battle royales, racing, sports and fighting games, survival and crafting, card, board and quiz games, co-op adventures, and collaborative apps. Built on **[Anchored Mesh](docs/guide/anchored-mesh.md)**: players play together over **Verified P2P**, **Proof-of-Play** makes cheating pointless, **[Weave](docs/guide/weave.md)** lets the players themselves carry the few who cannot connect directly, and a minimal **anchor hub** keeps what must last (accounts, progress, economy and the anti-cheat verdict). The low cost and speed of P2P, without its classic problems. Deterministic, secure by design, lag-free feel, and it runs on any low-cost web hosting.

**[Documentation](https://serot-dev.github.io/mesh2play/)** · [Español](README.es.md) · [Playable rollback demo](https://serot-dev.github.io/mesh2play/examples/duel) · [Demo game: Platform Race](https://serot-dev.github.io/mesh2play/games/platform-race) · [Report a bug](https://github.com/serot-dev/mesh2play/issues)

**Why Mesh2Play, in 30 seconds:** an online game on any low-cost web hosting (players run the game, a small PHP or Node anchor hub keeps what matters) · cheating on value caught without your own servers · accounts, characters, guilds, chat, voice, matchmaking, inventory, trading, auction house and real-money store in the box · any genre, from Kahoot-style quizzes, racing and shooters to building, crafting and MMOs with rooms and thousands around one boss · modular: you write the rules, it does the online · MIT, your hosting, nobody can switch it off. [Compared with classic client-server, Nakama, Colyseus, Photon, PlayFab, SpacetimeDB and Trystero →](docs/guide/why.md)

| Package | What it does |
|---|---|
| [`mesh2play`](packages/mesh2play) | The one entry point: `joinWorld`, rooms and the open world, shared things kept by committees, trees many follow |
| [`@mesh2play/verified`](packages/verified) | Verified P2P: each player runs what it controls (`own`, `presence`), committees for shared things, totals counted once, mandates |
| [`@mesh2play/core`](packages/core) | Seeded RNG, integer math, fixed-step loop, typed events, state hashing |
| [`@mesh2play/ecs`](packages/ecs) | Deterministic, serializable entities–components–systems |
| [`@mesh2play/world`](packages/world) | Tile maps, terrain, area of interest, pathfinding, voxels, fixed-point physics |
| [`@mesh2play/rules`](packages/rules) | Stats, validated content, inventory, equipment (rings, two-handed), status effects, crafting, combat and damage types, loot, active and passive skills, effects, levels, quests, world events, PvP rules |
| [`@mesh2play/sync`](packages/sync) | Predict/rollback, input relay, reconciliation, delta replication, lag compensation |
| [`@mesh2play/net`](packages/net) | WebSocket, WebTransport (HTTP/3, UDP), WebRTC (P2P), memory; validated routing; tickets |
| [`@mesh2play/trust`](packages/trust) | Proof-of-Play: VRF sortition, beacon, Merkle checkpoints, tribunals, audits, bisection disputes, bonds |
| [`@mesh2play/auth`](packages/auth) | Email/password and Google sign-in, revocable sessions, throttling, cookies/CSRF |
| [`@mesh2play/hub`](packages/hub) | The optional server: HTTP API, client, reference hub, conformance suite (+ PHP edition in `hub-php/`); staff roles, maintenance, notices, moderation |
| [`@mesh2play/mesh`](packages/mesh) | Player mesh: links and relays (Weave), areas of interest, trees many follow, netplay, chat, network simulator |
| [`@mesh2play/sdk`](packages/sdk) | One entry point with safe defaults, asset integrity |
| [`@mesh2play/client`](packages/client) | Isometric projection, touch joystick, keyboard, interpolation, i18n |

## Quick start

**Using the library?** Follow the [Quick start guide](docs/guide/quick-start.md) (hub + SDK + two players connected over WebRTC, ~15 minutes), then the [Recipes](docs/recipes/index.md), [Good practices](docs/guide/best-practices.md) and [Security & DDoS](docs/guide/security.md). The npm packages contain only compiled code (6–40 KB each, gzip); examples and docs stay in this repository.

**Working on the library itself:**

```bash
npm install
npm run check       # types + lint + 500+ tests + build + examples
npm run examples    # rollback duel, dungeon MMO slice, whiteboard, Mesh mode, recipes
npm run bench       # load benchmark: 250 / 1000 / 2000 players in one process
npm run native:test # Rust core vs TypeScript vectors, C ABI, C# bindings
npm run e2e:browser # two real Chrome pages: login, signalling, WebRTC data and voice, a hub outage (needs Chrome)
npm run docs:dev    # bilingual documentation site (EN/ES) with API reference
```

The hub for shared hosting is in [`hub-php/`](hub-php/README.md): upload it, open `install.php`, done.

## Demo games

Complete games built with Mesh2Play, to play, read and change. Each one has its own README with how to run it on your computer, and a page in the documentation to play it online.

| Game | What it is | Play online | Code and how to run it |
|---|---|---|---|
| **Platform Race** | Platform racing for 1 to 8 players per room: rollback, bots, items, five circuits, a colour shop, any screen | [Play](https://serot-dev.github.io/mesh2play/games/platform-race#play) | [README](projects/platformer/README.md) ([español](projects/platformer/README.es.md)) |

To try one on your computer (Node.js 20+; on Windows write `npm.cmd`):

```bash
npm install                                   # once, at the repository root
cd projects/platformer && npm run hub         # terminal 1: the game's hub
cd projects/platformer && npm run dev         # terminal 2: the game, on http://localhost:5173
```

## A taste

```ts
import { World, defineComponent } from '@mesh2play/ecs';
import { attack } from '@mesh2play/rules';

const Health = defineComponent('health', { hp: 45 });
const world = new World({ seed: 1 });
const wolf = world.spawn();
world.add(wolf, Health);

const r = attack(world.rng, { dcMin: 3, dcMax: 8, acc: 8 }, { acMin: 0, acMax: 2, agi: 5 });
if (r.hit) world.require(wolf, Health).hp -= r.damage;   // same result on every machine
```

## Highlights

How it compares with client-server and other P2P libraries, with costs and limits: [Why Mesh2Play](docs/guide/why.md) ([español](docs/es/guide/why.md)).

- **Zero-lag feel**: predict/rollback sessions verified to converge bit-identically under 150–300 ms latency.
- **UDP in the browser**: WebTransport datagrams and WebRTC unreliable channels, tested against real HTTP/3 and WebRTC stacks, with automatic WebSocket fallback.
- **Proof-of-Play**: VRF sortition checked against the RFC 9381 test vectors, Merkle checkpoints, O(log n) bisection disputes with one-tick arbitration, receipts with value-based finality, canary audits, bonds and reputation.
- **Weave**: every player of a game keeps a few neighbours, the nearest on the Netmap; players who cannot connect well are carried by another player linked to both (of the room, or a neighbour introduced for the pair), sealed end to end, and a detour through a neighbour beats a slow direct route; room messages always get through, by the hub if nothing else. A paid TURN goes last.
- **The open world**: no rooms and no sectors. Each player links only with the players near it (Voronoi areas), gets those it looks at at full rate and the rest less often, and a shot is checked by its target against where it was when the shooter saw it: a player's work depends on what it sees, not on how many play.
- **Measured**: ~2000 players per process within a 50 ms tick budget; 1,000 players packed in one square, each sending about 200 messages a second whatever the crowd; aggregated receipts at ~9,000/s on a small PHP server.
- **Minimal hub**: one HTTP API, two implementations (PHP for any cPanel hosting, TypeScript for Node/edge), one conformance suite run on MariaDB, PostgreSQL and SQLite.
- **Never stuck**: the game runs at full speed with any number of players; with few, what has value stays provisional, with sealed loot and replay detection, also offline.
- **Economy built in**: inventories, in-game shop, player trades with escrow, auction house, generic composition (houses, bases, vehicle parts, upgrades) — atomic and race-safe on any SQL database, with an append-only ledger for audits.
- **Sell your own products**: real-money store with Stripe or any signed provider, memberships and unlocks (entitlements), purchase limits, refunds and admin grants.
- **Thousands in one spot**: a world boss is kept by a committee of the players near it and followed by the crowd through two trees; with 1,000 packed round it, its leader received about 115 messages a second, and when it crashed the whole crowd followed the next one 2.8 s later, every hit counted once (simulated; [details](docs/guide/open-world.md#followed-by-a-crowd-a-world-boss)).
- **Online as easy as local**: `Netplay` gives action games rollback netcode in a dozen lines.
- **Social, for any online game**: matchmaking (skill, parties, blocks respected), parties, rooms and invites, friends, guilds, chat between players and messages to friends and guilds, voice player to player.
- **A world that stays**: shared data with versions for towns, properties and block worlds (`VoxelWorld`), with player plots only their owner can write.
- **No server at all** when you want it: copy/paste WebRTC signalling for two players.

## Native core (Rust) — status and plan

**Available now** (`native/`): `mesh2play-core`, a Rust crate with a C ABI (`native/core/include/mesh2play.h`) and C# bindings (Unity, Godot .NET). It implements everything that must be identical across platforms — deterministic RNG and `seedFrom`, canonical JSON and hashes, Ed25519 (strict), receipts, Merkle roots and batch signatures, sealed loot and attempt chains, binary replication packets (`DeltaCodec`) — and is tested bit for bit against vectors generated from the TypeScript packages (Rust, C and C# all checked in CI).

**Planned for future versions** (implementation plan, contributions welcome):

1. **WebAssembly target** of the same crate (`wasm-bindgen`), published as an optional backend for the TypeScript packages.
2. **Engine packages**: Unity UPM package and Unreal `.uplugin` with prebuilt binaries for Windows, macOS, Linux, Android and iOS; a Godot **GDExtension** for GDScript.
3. **Simulation layer in Rust**: ports of `@mesh2play/ecs` (snapshot/restore/hash), fixed-point physics and the `rules` formulas, verified with the same vector approach, so native and web clients can share tribunals.
4. **Mesh runtime in Rust**: overlay (gossip, relays, failover) on native WebRTC (`webrtc-rs`/libdatachannel) and a typed hub client.
5. **VRF sortition and drand verification** in Rust.
6. **Release pipeline**: crates.io, NuGet and GitHub Releases artifacts built by CI for every tag.

There is no Rust hub, and none is planned: the two hubs are Node (TypeScript) and PHP. They share one API, one conformance suite and a differential test that sends the same random operations to both and requires identical answers. The Rust crate is the native core for engines, not a server.

## Audit

See [AUDIT.md](AUDIT.md) for the latest internal audit: what was found and fixed, and the open gaps.

## Roadmap

**0.5 is being designed in [design/](design/README.md):** the [architecture](design/architecture.md) rebuilt around five pieces and one entry point, `joinWorld`, so nobody waits for anybody and no TURN server is needed; its API is checked on every build. See also [Contributing → Roadmap](docs/guide/contributing.md#roadmap). Not done yet and worth knowing: an independent security audit (the material is ready: [threat model](docs/guide/threat-model.md), [AUDIT-SCOPE.md](AUDIT-SCOPE.md)) and a load test across many real machines and devices (the multi-process test `npm run load` already uses real HTTP and WebRTC).

## Layout

```
packages/<name>/src     source
packages/<name>/test    tests (Vitest)
examples/               runnable examples, recipes, benchmarks and the browser demo
projects/<game>/        complete demo games, each with its README (Platform Race: projects/platformer)
hub-php/                the hub for shared hosting (PHP ≥ 8.3, no Composer)
native/                 Rust core, C header, C# bindings, cross-language vectors
docs/                   VitePress site (EN at /, ES at /es/) + TypeDoc API
design/                 the 0.5 design contract: architecture (EN/ES) and API declarations
```

## License

MIT — see [LICENSE](LICENSE). Mesh2Play is developed by Serot.Dev.
