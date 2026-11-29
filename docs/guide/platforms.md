# Where it runs

Mesh2Play is plain TypeScript with no framework dependency.

## Runtimes

| Runtime | Status |
|---|---|
| Browsers (Chrome, Edge, Firefox, Safari — desktop and mobile) | ✅ All client packages |
| Node.js 20+ | ✅ Everything, including WebSocket / WebTransport / WebRTC servers |
| Bun, Deno | ✅ Pure-TS packages; transports depend on the runtime's APIs |
| Edge (Cloudflare Workers…) | ✅ `core`, `ecs`, `rules`, `sync`, `trust`, `auth` (uses Web Crypto and `jose`) |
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

`core`, `ecs`, `sync`, `net`, `trust` and `auth` are not game-specific:

- **Collaborative apps** — whiteboards, editors, design tools ([example](/examples/whiteboard)).
- **Live events and classrooms** — shared state for thousands of viewers with delta replication.
- **Simulations and digital twins** — deterministic, replayable, auditable runs.
- **Verifiable volunteer computing** — split work among untrusted devices and check it with Proof-of-Play.
- **Tournaments and e-sports** — verifiable replays and anti-cheat by re-simulation.
- **Tamper-evident logs** — checkpoint chains and Merkle proofs for audit trails.

For a plain CRUD website, Mesh2Play is overkill — use a normal web framework.
