---
description: "What Mesh2Play is: a modular TypeScript library for developing online multiplayer games and real-time experiences."
---
# Introduction

**Mesh2Play** is a library for developing online games and experiences where many people interact in real time: action RPGs and MMOs, shooters, racing and sports games, competitive arenas, and also non-game apps such as collaborative boards or live simulations. It runs in the browser, on phones, on Node servers and on edge runtimes, and it is built on [Anchored Mesh](/guide/anchored-mesh): players play over Verified P2P, Proof-of-Play makes cheating pointless, [Weave](/guide/weave) let the players carry those who cannot connect directly, and a minimal anchor hub keeps what must last.

Mesh2Play is **not a rendering engine**. It handles the hard, invisible parts — simulation, rules, networking, latency, security, accounts and verification — and leaves drawing to whatever you like (Phaser, PixiJS, Three.js, Canvas, a DOM UI…). `@mesh2play/client` gives you the engine-agnostic bits every client needs.

[How it works](/guide/how-it-works) goes through every system, one by one: who links with whom, own and shared things, committees with their leader and substitute, the trees that carry a crowd, and what the hub does.

## Packages

| Package | What it does |
|---|---|
| [`@mesh2play/core`](/packages/core) | Seeded RNG, integer math, fixed-step loop, typed events, state hashing |
| [`@mesh2play/ecs`](/packages/ecs) | Deterministic, serializable entities–components–systems |
| [`@mesh2play/world`](/packages/world) | Tile maps, terrain generation, area of interest, pathfinding, voxels, fixed-point physics |
| [`@mesh2play/rules`](/packages/rules) | Stats, validated content, inventory, equipment, combat, loot, skills, effects, levels |
| [`@mesh2play/sync`](/packages/sync) | Predict/rollback, input relay, reconciliation, delta replication |
| [`@mesh2play/net`](/packages/net) | WebSocket, WebTransport (UDP), WebRTC (P2P), memory; validated routing; tickets |
| [`@mesh2play/trust`](/packages/trust) | Proof-of-Play: signatures, VRF sortition, checkpoints, Merkle proofs, tribunals, audits, disputes, bonds |
| [`@mesh2play/auth`](/packages/auth) | Email/password and Google sign-in, sessions, throttling, cookies/CSRF |
| [`@mesh2play/client`](/packages/client) | Isometric projection, touch joystick, keyboard, interpolation, i18n |

Every package is published on its own and only depends on `@mesh2play/core` when it needs to. Use one, use all.

## Principles

1. **The authority decides.** Clients send *intents* ("I want to move north"), never results ("I have 1000 gold"). The authority is your server — or, in Mesh mode, a tribunal of nodes that check each other.
2. **Determinism.** Same state + same inputs = same result on every machine. That is what makes rollback, replays, audits and player-hosted simulation possible. See [Determinism](/guide/determinism).
3. **Data before code.** Items, monsters, loot tables and skills are validated data; adding content does not require programming.
4. **All or nothing.** Value-changing operations never stop halfway, so items cannot be duplicated or lost.
5. **Small, replaceable pieces.** Each module does one thing and talks through plain interfaces.

## How it compares

Against client-server and other P2P libraries, with costs and limits: [Why Mesh2Play](/guide/why).


- **Photon Quantum** popularised deterministic predict/rollback for Unity matches. `@mesh2play/sync` brings the same model to the web and TypeScript, and pairs it with MMO-style sectors.
- **Croquet/Multisynq** replicates deterministic computation through stateless reflectors. Mesh2Play adds sharded worlds, authority, anti-cheat verification and RPG rules.
- **SpacetimeDB** merges database and server for MMOs like BitCraft. Mesh2Play is a library rather than a platform: bring your own database and hosting, or run Mesh mode.
- **Colyseus / Nakama** are classic authoritative servers. Mesh2Play covers that model too, and adds rollback, UDP transports and Proof-of-Play.

## Status

Version `0.3`. The API may still change before `1.0`; every breaking change is listed in the `CHANGELOG`.
