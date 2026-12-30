---
description: "Install Mesh2Play: what goes in your app, what you host, and where each piece runs."
---
# Install

**You will have** the library in your app, and know where each of the two pieces runs: your app, on each person's device, and the hub, which is what you host.

<Drawing name="where" />

You need **Node.js 20 or later** (22 or later recommended) to develop. The packages are ESM and bring their TypeScript types.

```bash
npm i mesh2play            # in your app
npm i -D @mesh2play/hub    # a hub on your computer, to develop
```

To publish it you need a hub on the internet: [install the hub](/guide/hub) on ordinary PHP hosting, or run the Node one.

## The six packages

<Drawing name="packages" />

`mesh2play` brings the rest: you do not need to know them to use it.

## What gets installed

Each npm package contains only its compiled code, type definitions, source map and README. **Examples, docs, tests, benchmarks, the PHP hub and the Rust core are not installed** — they live in the repository and on this site.

**What the players download is far less**: the smallest online game (`joinWorld`, with a thing of its own) is 335 KiB, 111 KiB compressed. A game carries only what it uses: an inventory alone, 9 KiB. The hub's own code is in `@mesh2play/hub/server`, so no game carries it, and what is heavy is apart too (`@mesh2play/weave/msgpack`, `mesh2play/i18n`).

| Package | Download from npm | On disk |
|---|---|---|
| `mesh2play` | 222 KB | 792 KB |
| `@mesh2play/verified` | 226 KB | 840 KB |
| `@mesh2play/weave` | 262 KB | 981 KB |
| `@mesh2play/proof` | 46 KB | 147 KB |
| `@mesh2play/hub` | 443 KB | 1716 KB |
| `@mesh2play/core` | 29 KB | 92 KB |

Two thirds of what is on disk are source maps. Packages are ESM and free of side effects, so any bundler (Vite, esbuild, webpack) leaves out what is not used.

## The hub: where to host it

Both hubs speak the same API and pass the same conformance suite, so the game does not change when you move from one to the other.

| Option | Good for | What you need | Cost |
|---|---|---|---|
| [PHP hub](/guide/hub) | Most games: the cheapest hosting there is, no server to run | Any web hosting with PHP 8.3+ (cPanel, Plesk, DirectAdmin) and MySQL/MariaDB, PostgreSQL or SQLite | A few euros a month |
| [Node hub](/guide/hub-settings#options-in-both-hubs) | Your own server, local development, tests | A VPS, a Raspberry Pi or your computer with Node 20+, Bun or Deno | A small VPS, or nothing at home |
| [Cloudflare Workers](/packages/hub#reference-hub) | Demos and small games with nothing to maintain | A Cloudflare account; the hub runs in one Durable Object (`examples/server/cloudflare-worker.ts`) | Free plan with daily limits; paid above them |
| [No hub](/guide/offline) | Offline games, or two players joined by a link | Nothing | Free |

Whichever hub you choose, the players' game goes player to player; to find each other across different networks they use STUN servers, which the hub hands out (free public ones by default, nothing to install), and optionally a TURN relay for the few networks that allow no direct connection: see [STUN and TURN](/guide/turn#what-each-one-does-and-how-to-set-it).

As a game grows: one PHP hub holds thousands of players online, then a VPS, then **edge hubs** per region for signalling near the players ([deployment and scaling](/guide/scaling)).

## The game client: what you can build it with

| Client | What works | How |
|---|---|---|
| **Browser** (desktop and mobile; Chrome, Edge, Firefox, Safari) | **Everything**: P2P mesh, rollback, Proof-of-Play, hub, voice | TypeScript or JavaScript with any web engine: Phaser, PixiJS, Three.js, Babylon.js, PlayCanvas, or your own canvas |
| **Mobile and desktop apps** | **Everything**, because it is the same web build | PWA (installed from the browser), Capacitor or a WebView (Android Studio, Xcode), Electron |
| **React Native** | The pure TypeScript packages; you add a WebSocket or WebRTC module for the network | See [mobile apps](/guide/3d#mobile-apps) |
| **Unity** (C#), **Godot** (.NET), **Unreal** (C++) | **Partial**: the hub API, and through the native core the pieces that must match the web clients bit for bit (random numbers, signatures, receipts, replication packets) | [3D and engines](/guide/3d). The P2P mesh, rollback, ECS and rules are TypeScript only today: an engine client can talk to the hub and to a Mesh2Play server, but cannot yet join the player mesh as a peer |

If your game must ship as a native engine build with full P2P today, the browser route (a web build of your game wrapped as an app) is the one that has everything.

## Runtimes

| Runtime | Status |
|---|---|
| Browsers (Chrome, Edge, Firefox, Safari — desktop and mobile) | ✅ All client packages |
| Node.js 20+ | ✅ Everything, including WebSocket / WebTransport / WebRTC servers |
| Bun, Deno | ✅ Pure-TS packages; transports depend on the runtime's APIs |
| Edge (Cloudflare Workers…) | ✅ `core`, `weave`, `verified`, `proof`, and the whole Node hub (`@mesh2play/hub/server`) in one Durable Object |
| Web Workers | ✅ Ideal for auditors and rollback simulation off the main thread |

## TypeScript

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true
  }
}
```

## If something fails, and what next

- `Cannot find module`, or an error about `require`: your project is not ESM. Put `"type": "module"` in `package.json`, and the settings above in `tsconfig.json`.
- Next: [your first game](/guide/quick-start), [your first online experience](/guide/virtual-room) or [your first collaborative app](/guide/board).
