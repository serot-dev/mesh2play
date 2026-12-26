---
description: "Where each piece of Mesh2Play runs: the hub on PHP hosting, a Node server or Cloudflare Workers; the game in any browser engine, mobile and desktop apps, and what Unity, Godot and Unreal can use today."
---

# Where each piece runs

A Mesh2Play game has two pieces: **the game client**, which runs on every player's device and plays directly with the others, and **the hub**, a small service that keeps accounts, the economy and saves. This page says where each one can run, so you can choose before you start.

<svg width="100%" viewBox="0 0 680 430" role="img" aria-labelledby="wr-title wr-desc" style="max-width:680px;display:block;margin:1.5rem auto">
  <title id="wr-title">Where each piece of Mesh2Play runs</title>
  <desc id="wr-desc">Above, the game clients: browsers (any web engine), mobile and desktop apps, and Unity, Godot or Unreal with the native core. They play together directly, peer to peer. Below, one hub chosen among PHP hosting, a Node server or Cloudflare Workers, or no hub at all.</desc>
  <defs><marker id="wr-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M2 1L8 5L2 9" fill="none" stroke="var(--vp-c-text-2)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>
  <rect x="20" y="20" width="640" height="200" rx="18" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="1"/>
  <text x="340" y="46" text-anchor="middle" dominant-baseline="central" font-size="16" font-weight="600" fill="var(--vp-c-brand-1)">The game client · on each player's device</text>
  <rect x="40" y="70" width="190" height="110" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1"/>
  <text x="135" y="94" text-anchor="middle" dominant-baseline="central" font-size="14.5" font-weight="600" fill="var(--vp-c-text-1)">Browser</text>
  <text x="135" y="118" text-anchor="middle" dominant-baseline="central" font-size="12" fill="var(--vp-c-text-2)">TypeScript / JavaScript</text>
  <text x="135" y="138" text-anchor="middle" dominant-baseline="central" font-size="12" fill="var(--vp-c-text-2)">Phaser, Three.js, Babylon…</text>
  <text x="135" y="160" text-anchor="middle" dominant-baseline="central" font-size="12" font-weight="600" fill="var(--vp-c-brand-1)">everything</text>
  <rect x="245" y="70" width="190" height="110" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-brand-1)" stroke-width="1"/>
  <text x="340" y="94" text-anchor="middle" dominant-baseline="central" font-size="14.5" font-weight="600" fill="var(--vp-c-text-1)">Mobile and desktop apps</text>
  <text x="340" y="118" text-anchor="middle" dominant-baseline="central" font-size="12" fill="var(--vp-c-text-2)">PWA, Capacitor, WebView</text>
  <text x="340" y="138" text-anchor="middle" dominant-baseline="central" font-size="12" fill="var(--vp-c-text-2)">Electron</text>
  <text x="340" y="160" text-anchor="middle" dominant-baseline="central" font-size="12" font-weight="600" fill="var(--vp-c-brand-1)">everything (same web build)</text>
  <rect x="450" y="70" width="190" height="110" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-text-3)" stroke-width="1" stroke-dasharray="5 4"/>
  <text x="545" y="94" text-anchor="middle" dominant-baseline="central" font-size="14.5" font-weight="600" fill="var(--vp-c-text-1)">Unity · Godot · Unreal</text>
  <text x="545" y="118" text-anchor="middle" dominant-baseline="central" font-size="12" fill="var(--vp-c-text-2)">C#, C++ with the native core</text>
  <text x="545" y="138" text-anchor="middle" dominant-baseline="central" font-size="12" fill="var(--vp-c-text-2)">hub, signatures, RNG, packets</text>
  <text x="545" y="160" text-anchor="middle" dominant-baseline="central" font-size="12" font-weight="600" fill="var(--vp-c-text-2)">partial: no P2P mesh yet</text>
  <text x="340" y="202" text-anchor="middle" dominant-baseline="central" font-size="12.5" fill="var(--vp-c-text-2)">Players play together directly (Verified P2P): no game server</text>
  <line x1="250" y1="222" x2="250" y2="262" stroke="var(--vp-c-text-2)" stroke-width="1.5" marker-end="url(#wr-arrow)"/>
  <text x="240" y="242" text-anchor="end" dominant-baseline="central" font-size="12" fill="var(--vp-c-text-2)">accounts, receipts, saves</text>
  <line x1="430" y1="262" x2="430" y2="222" stroke="var(--vp-c-text-2)" stroke-width="1.5" marker-end="url(#wr-arrow)"/>
  <text x="440" y="242" text-anchor="start" dominant-baseline="central" font-size="12" fill="var(--vp-c-text-2)">who to meet, bans</text>
  <rect x="20" y="266" width="640" height="144" rx="18" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)" stroke-width="1"/>
  <text x="340" y="290" text-anchor="middle" dominant-baseline="central" font-size="16" font-weight="600" fill="var(--vp-c-text-1)">The hub · choose one (or none)</text>
  <rect x="40" y="310" width="140" height="80" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)"/>
  <text x="110" y="336" text-anchor="middle" dominant-baseline="central" font-size="14" font-weight="600" fill="var(--vp-c-text-1)">PHP hub</text>
  <text x="110" y="358" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">low-cost web hosting</text>
  <text x="110" y="376" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">cPanel, Plesk</text>
  <rect x="195" y="310" width="140" height="80" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)"/>
  <text x="265" y="336" text-anchor="middle" dominant-baseline="central" font-size="14" font-weight="600" fill="var(--vp-c-text-1)">Node hub</text>
  <text x="265" y="358" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">VPS, Raspberry Pi</text>
  <text x="265" y="376" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">Node, Bun, Deno</text>
  <rect x="350" y="310" width="140" height="80" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)"/>
  <text x="420" y="336" text-anchor="middle" dominant-baseline="central" font-size="14" font-weight="600" fill="var(--vp-c-text-1)">Cloudflare</text>
  <text x="420" y="358" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">Workers</text>
  <text x="420" y="376" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">free plan</text>
  <rect x="505" y="310" width="135" height="80" rx="10" fill="var(--vp-c-bg)" stroke="var(--vp-c-divider)" stroke-dasharray="5 4"/>
  <text x="572" y="336" text-anchor="middle" dominant-baseline="central" font-size="14" font-weight="600" fill="var(--vp-c-text-1)">No hub</text>
  <text x="572" y="358" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">offline, or two</text>
  <text x="572" y="376" text-anchor="middle" dominant-baseline="central" font-size="11.5" fill="var(--vp-c-text-2)">players by link</text>
</svg>

## The hub: where to host it

Both hubs speak the same API and pass the same conformance suite, so the game does not change when you move from one to the other.

| Option | Good for | What you need | Cost |
|---|---|---|---|
| [PHP hub](/guide/hub) | Most games: the cheapest hosting there is, no server to run | Any web hosting with PHP 8.3+ (cPanel, Plesk, DirectAdmin) and MySQL/MariaDB, PostgreSQL or SQLite | A few euros a month |
| [Node hub](/guide/hub#options-in-both-hubs) | Your own server, local development, tests | A VPS, a Raspberry Pi or your computer with Node 20+, Bun or Deno | A small VPS, or nothing at home |
| [Cloudflare Workers](/packages/hub#reference-hub) | Demos and small games with nothing to maintain | A Cloudflare account; the hub runs in one Durable Object (`examples/server/cloudflare-worker.ts`) | Free plan with daily limits; paid above them |
| [No hub](/recipes/serverless) | Offline games, or two players joined by a link | Nothing | Free |

Whichever hub you choose, the players' game goes player to player; to find each other across different networks they use STUN servers, which the hub hands out (free public ones by default, nothing to install), and optionally a TURN relay for the few networks that allow no direct connection: see [STUN and TURN](/guide/hub#connecting-players-over-the-internet-stun-and-turn).

As a game grows: one PHP hub holds thousands of players online, then a VPS, then **edge hubs** per region for signalling near the players ([deployment and scaling](/recipes/deployment)).

## The game client: what you can build it with

| Client | What works | How |
|---|---|---|
| **Browser** (desktop and mobile; Chrome, Edge, Firefox, Safari) | **Everything**: P2P mesh, rollback, Proof-of-Play, hub, voice | TypeScript or JavaScript with any web engine: Phaser, PixiJS, Three.js, Babylon.js, PlayCanvas, or your own canvas |
| **Mobile and desktop apps** | **Everything**, because it is the same web build | PWA (installed from the browser), Capacitor or a WebView (Android Studio, Xcode), Electron |
| **React Native** | The pure TypeScript packages; you add a WebSocket or WebRTC module for the network | See [mobile apps](#mobile-apps) |
| **Unity** (C#), **Godot** (.NET), **Unreal** (C++) | **Partial**: the hub API, and through the native core the pieces that must match the web clients bit for bit (random numbers, signatures, receipts, replication packets) | [Native engines](/recipes/engines). The P2P mesh, rollback, ECS and rules are TypeScript only today: an engine client can talk to the hub and to a Mesh2Play server, but cannot yet join the player mesh as a peer |

If your game must ship as a native engine build with full P2P today, the browser route (a web build of your game wrapped as an app) is the one that has everything.

## Runtimes

| Runtime | Status |
|---|---|
| Browsers (Chrome, Edge, Firefox, Safari — desktop and mobile) | ✅ All client packages |
| Node.js 20+ | ✅ Everything, including WebSocket / WebTransport / WebRTC servers |
| Bun, Deno | ✅ Pure-TS packages; transports depend on the runtime's APIs |
| Edge (Cloudflare Workers…) | ✅ `core`, `game`, `verified`, `proof`, and the whole Node hub (`@mesh2play/hub/server`) in one Durable Object |
| Web Workers | ✅ Ideal for auditors and rollback simulation off the main thread |

## Frameworks

Use it **raw** or with any UI framework: Angular, React, Vue, Svelte, Solid… Keep the simulation outside your component tree and subscribe the UI to it.

```ts
// Angular / React / Vue: same idea
const net = await connectBest({ ... });
net.onMessage((m) => store.apply(m));     // your state store (signals, Redux, Pinia…)
```

## Mobile apps

- **PWA**: install the web game on the home screen.
- **Capacitor / Cordova / a WebView** (Android Studio, Xcode): ship the same web build as a store app.
- **React Native**: the pure-TS packages work; use a WebSocket or WebRTC module for transport.

## Game engines (Unity, Unreal, Godot)

Engines do not run TypeScript natively, so today there are two routes:

1. **Engine as a client of a Mesh2Play server.** Connect over WebSocket/WebTransport with MessagePack — the message protocol is plain data. A small engine-side SDK (C#, C++, GDScript) only needs to encode/decode messages and send intents.
2. **Native core (Rust, available).** `native/core` provides the deterministic RNG, canonical JSON, hashes, Ed25519 signatures, receipts, sealed loot and attempt chains with a C ABI and C# bindings, tested bit for bit against the TypeScript packages. See [Native engines](/recipes/engines). Native ports of the ECS, rules and mesh runtime are planned (see `native/README.md`).

## Beyond games

`joinWorld` and what it stands on (`core`, `proof`, `hub`, `weave`, `verified`) are not game-specific; only `@mesh2play/game` is:

- **Collaborative apps** — whiteboards, editors, design tools ([example](/examples/whiteboard)).
- **Live events and classrooms** — shared state for thousands of viewers with delta replication.
- **Simulations and digital twins** — deterministic, replayable, auditable runs.
- **Verifiable volunteer computing** — split work among untrusted devices and check it with Proof-of-Play.
- **Tournaments and e-sports** — verifiable replays and anti-cheat by re-simulation.
- **Tamper-evident logs** — checkpoint chains and Merkle proofs for audit trails.

For a plain CRUD website, Mesh2Play is overkill — use a normal web framework.

