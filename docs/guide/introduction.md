---
description: "What Mesh2Play is: a modular TypeScript library for developing online multiplayer games and real-time experiences."
---
# Introduction

**Mesh2Play** is a library for developing online games and experiences where many people interact in real time: action RPGs and MMOs, shooters, racing and sports games, competitive arenas, and also non-game apps such as collaborative boards or live simulations. It runs in the browser, on phones, on Node servers and on edge runtimes, and it is built on [Anchored Mesh](/guide/anchored-mesh): players play over Verified P2P, Proof-of-Play makes cheating pointless, [Weave](/guide/weave) lets the players carry those who cannot connect directly, and a minimal anchor hub keeps what must last.

Mesh2Play is **not a rendering engine**. It handles the hard, invisible parts — simulation, rules, networking, latency, security, accounts and verification — and leaves drawing to whatever you like (Phaser, PixiJS, Three.js, Canvas, a DOM UI…). [`mesh2play`](/packages/mesh2play#on-the-screen) brings the controls and smoothing any screen needs, whatever the engine.

[How it works](/guide/how-it-works) goes through every system, one by one: who links with whom, own and shared things, committees with their leader and substitute, the trees that carry a crowd, and what the hub does.

## Packages

**What you install.** Most games need only `mesh2play`, the hub, and `game` if they want its rules and items.

| Package | What it does |
|---|---|
| [`mesh2play`](/packages/mesh2play) | The one way in: `joinWorld`, rooms and the open world, things kept by a few, trees many follow; the player's session, saves and controls |
| [`@mesh2play/hub`](/packages/hub) | The minimal server: HTTP API, typed client, reference hub and conformance suite; accounts, economy, moderation, the staff page. On shared hosting, upload its PHP edition (`hub-php/`) instead |
| [`@mesh2play/game`](/packages/game) | Optional, with no network inside: rules (items, inventory, combat, loot, skills, quests), maps, paths, voxels, fixed-point physics, entities and systems |
| [`@mesh2play/anchor`](/packages/anchor) | Optional: a server of yours that is always there on the players' mesh, to introduce them sooner and to carry for those that cannot link |

**What is inside.** `mesh2play` is the library whole: it brings these four and puts them to work, so there is no need to know them to use it. Each one can also be used on its own, to build something else with it, and a game carries only what it imports.

| Package | What it does |
|---|---|
| [`@mesh2play/verified`](/packages/verified) | Verified P2P: each player runs what it controls (`own`, `presence`), committees for shared things, totals counted once; rollback for one-on-one games |
| [`@mesh2play/weave`](/packages/weave) | The network of the players: links and ways through others, who is near, trees, signalling, chat, voice, a simulated network; WebRTC, WebSocket and WebTransport |
| [`@mesh2play/proof`](/packages/proof) | Proof-of-Play: signatures, receipts, private draws, votes, audits, Merkle proofs, reputation |
| [`@mesh2play/core`](/packages/core) | Seeded random, deterministic math, fixed-step loop, typed events, state hashes |

## Principles

1. **Each one is in charge of its own, and nobody of what it earns.** A player runs what it controls and sees it at once; what is worth something is decided by several who check each other, and kept by the hub. With a server of your own, clients send *intents* ("I want to move north"), never results ("I have 1000 gold").
2. **Determinism.** Same state + same inputs = same result on every machine. That is what makes rollback, replays, audits and player-hosted simulation possible. See [Determinism](/guide/determinism).
3. **Data before code.** Items, monsters, loot tables and skills are validated data; adding content does not require programming.
4. **All or nothing.** Value-changing operations never stop halfway, so items cannot be duplicated or lost.
5. **Small, replaceable pieces.** Each module does one thing and talks through plain interfaces.

## How it compares

Against client-server and other P2P libraries, with costs and limits: [Why Mesh2Play](/guide/why).

- **Photon Quantum** popularised deterministic predict/rollback for Unity matches. `@mesh2play/verified` brings the same model to the web and TypeScript, and pairs it with an open world with no rooms.
- **Croquet/Multisynq** replicates deterministic computation through stateless reflectors. Mesh2Play has no reflector to keep running, and adds an economy, verification against cheats and game rules.
- **SpacetimeDB** merges database and server for MMOs like BitCraft. Mesh2Play is a library rather than a platform: the players run the game, on your own hosting and database.
- **Colyseus / Nakama** are classic authoritative servers. Mesh2Play covers that model too, and adds rollback, UDP transports and Proof-of-Play.

## Status

The API may still change before `1.0`; every breaking change is in the [changelog](https://github.com/serot-dev/mesh2play/blob/main/CHANGELOG.md).
