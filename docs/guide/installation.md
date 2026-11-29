# Installation

Requirements: **Node.js 20+** (22+ recommended). Packages are ESM and ship TypeScript types.

::: tip New here?
Start with the [Quick start](/guide/quick-start): hub + SDK + two players connected in about 15 minutes.
:::

Install only what you use:

```bash
# Everything for a hub-based online game (accounts, worlds, P2P, anti-cheat)
npm i @mesh2play/sdk @mesh2play/mesh @mesh2play/net @mesh2play/core

# The hub on Node/edge (production on shared hosting: upload hub-php/ instead)
npm i @mesh2play/hub

# Simulation (server, nodes and rollback clients)
npm i @mesh2play/core @mesh2play/ecs @mesh2play/world @mesh2play/rules @mesh2play/sync

# Networking and accounts (server)
npm i @mesh2play/net @mesh2play/auth ws

# Mesh mode (optional)
npm i @mesh2play/trust

# Browser client
npm i @mesh2play/client @mesh2play/net @mesh2play/sync
```

`ws` is only needed on the server: browsers bring their own `WebSocket`, `WebTransport` and `RTCPeerConnection`.

### Optional native transports on Node

| Need | Package |
|---|---|
| WebTransport (HTTP/3, UDP) server | `@fails-components/webtransport` + `@fails-components/webtransport-transport-http3-quiche` |
| WebRTC peers on Node (nodes, bots, tests) | `node-datachannel` (use `node-datachannel/polyfill`) |

Mesh2Play's tests run against both of them for real.

## What gets installed

Each npm package contains only its compiled code, type definitions, source map and README. **Examples, docs, tests, benchmarks, the PHP hub and the Rust core are not installed** — they live in the repository and on this site.

| Package | Download (gzip) | Unpacked |
|---|---|---|
| `@mesh2play/core` | 8.5 KB | 31 KB |
| `@mesh2play/ecs` | 6.0 KB | 23 KB |
| `@mesh2play/world` | 17.9 KB | 67 KB |
| `@mesh2play/rules` | 22.0 KB | 79 KB |
| `@mesh2play/sync` | 11.8 KB | 50 KB |
| `@mesh2play/net` | 34.8 KB | 127 KB |
| `@mesh2play/trust` | 36.0 KB | 118 KB |
| `@mesh2play/auth` | 11.2 KB | 46 KB |
| `@mesh2play/hub` | 39.9 KB | 149 KB |
| `@mesh2play/mesh` | 28.2 KB | 98 KB |
| `@mesh2play/client` | 9.8 KB | 38 KB |
| `@mesh2play/sdk` | 9.5 KB | 37 KB |

Unpacked sizes include source maps (about half). Packages are ESM and side-effect free, so bundlers (Vite, esbuild, webpack) keep only the functions you import.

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

## Working on Mesh2Play itself

```bash
git clone <repo> mesh2play && cd mesh2play
npm install
npm run check       # types + lint + tests + build + examples
npm run examples    # rollback duel, dungeon, whiteboard, Mesh mode, recipes, quick start
npm run hub:dev     # local hub on :8080 (keeps its state in hub-state.json)
npm run native:test # Rust core + C + C# against the TypeScript vectors
npm run bench       # load benchmark (250 / 1000 / 2000 players)
npm run docs:dev    # this site, locally
```
