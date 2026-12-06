---
title: "Mesh2Play: online multiplayer game development library"
titleTemplate: false
layout: home
hero:
  name: Mesh2Play
  image:
    light: /logo.png
    dark: /logo-dark.png
    alt: Mesh2Play
  text: Online games and real-time apps, done right
  tagline: A modular TypeScript library for developing online multiplayer games and real-time experiences, built on Anchored Mesh. Players play together over Verified P2P, Proof-of-Play makes cheating pointless, Weave Relays let the players carry those who cannot connect directly, and a minimal anchor hub keeps what must last. The low cost and speed of P2P, without its classic problems.
  actions:
    - theme: brand
      text: Get started
      link: /guide/quick-start
    - theme: alt
      text: How Anchored Mesh works
      link: /guide/anchored-mesh
    - theme: alt
      text: Play the demo game
      link: /games/platform-race
    - theme: alt
      text: Play the rollback demo
      link: /examples/duel
    - theme: alt
      text: API reference
      link: /api/
features:
  - title: Anchored Mesh & Proof-of-Play
    details: Players host the game over Verified P2P; Proof-of-Play makes cheating pointless (random tribunals, signed receipts, Merkle checkpoints, audits); a minimal anchor hub keeps accounts and the economy, on any low-cost web hosting.
    link: /guide/anchored-mesh
  - title: Weave Relays (being built)
    details: Players who cannot connect directly are carried by other players, through bridges that replace themselves; the hub only introduces them, and TURN becomes optional.
    link: /guide/weave
  - title: Build any online game
    details: Action RPGs and MMOs, shooters and battle royales, racing, sports and fighting games, survival and crafting, card, board and quiz games, co-op adventures and collaborative apps.
    link: /guide/game-types
  - title: Zero-lag feel
    details: Predict/rollback sessions, an input relay, client reconciliation and delta replication with bandwidth budgets.
  - title: Secure by design
    details: Clients send intents only. Zod validation, rate limits, all-or-nothing inventory, HttpOnly sessions, Google sign-in, single-use tickets.
  - title: Deterministic core
    details: Seeded RNG, integer math, fixed-step loop and a snapshot-able ECS. Same inputs, same result, on every device.
  - title: UDP in the browser
    details: WebTransport (HTTP/3) and WebRTC data channels with reliable and unreliable lanes, plus automatic WebSocket fallback.
---
