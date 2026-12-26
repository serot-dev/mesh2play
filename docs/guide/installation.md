# Installation

Requirements: **Node.js 20+** (22+ recommended). Packages are ESM and ship TypeScript types.

::: tip New here?
Start with the [Quick start](/guide/quick-start): the hub, the library and two players connected in about 15 minutes.
:::

Install only what you use:

```bash
# An online game or app: worlds, rooms, shared things, accounts, saves
npm i mesh2play

# Its hub on Node or an edge runtime (on shared hosting: upload hub-php/ instead)
npm i @mesh2play/hub

# Optional: rules, inventory, loot, maps, paths, physics, entities
npm i @mesh2play/game

# A game with a server of your own
npm i @mesh2play/weave @mesh2play/verified ws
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

**What the players download is far less**: the smallest online game (`joinWorld`, with a thing of its own) is 335 KiB, 111 KiB compressed. A game carries only what it uses: an inventory alone, 9 KiB. The hub's own code is in `@mesh2play/hub/server`, so no game carries it, and what is heavy is apart too (`@mesh2play/weave/msgpack`, `mesh2play/i18n`).

| Package | Download from npm | On disk |
|---|---|---|
| `mesh2play` | 190 KB | 674 KB |
| `@mesh2play/verified` | 215 KB | 800 KB |
| `@mesh2play/weave` | 243 KB | 908 KB |
| `@mesh2play/proof` | 47 KB | 149 KB |
| `@mesh2play/hub` | 438 KB | 1680 KB |
| `@mesh2play/core` | 28 KB | 88 KB |
| `@mesh2play/game` | 93 KB | 314 KB |

Two thirds of what is on disk are source maps. Packages are ESM and free of side effects, so any bundler (Vite, esbuild, webpack) leaves out what is not used.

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
npm run examples    # rollback duel, dungeon, whiteboard, judges, recipes, quick start
npm run hub:dev     # local hub on :8080 (keeps its state in hub-state.json)
npm run native:test # Rust core + C + C# against the TypeScript vectors
npm run bench       # load benchmark (250 / 1000 / 2000 players)
npm run docs:dev    # this site, locally
```
