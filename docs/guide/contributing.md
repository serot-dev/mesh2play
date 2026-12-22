# Contributing

## Workflow

```bash
npm install
npm run test:watch       # tests in watch mode
npm run check            # what CI runs: types, lint, tests, build, examples
```

## Code rules

- **Strict TypeScript**, no `any` without a reason.
- **Short comments in English**: what and why, not how.
- **TSDoc** on everything exported, with an `@example` when it helps. The API reference is generated from it.
- **Determinism** in `core`, `ecs`, `world`, `rules`, `sync` and `trust`: no `Math.random`, no `Date.now`, no floats in rules. Lint enforces `Math.random`.
- **No side effects on import** (`sideEffects: false`).
- **Errors**: return codes (`'req_level'`) for gameplay operations; throw only on programming errors.
- One file, one responsibility. Export everything public from `src/index.ts`.

## Tests

- Every public function: one test for the normal case and one for the edge.
- Determinism: two replicas with the same seed must produce the same `hash()`.
- No long fixed sleeps; inject clocks (`now`) like `TokenBucket` and `TicketIssuer`.
- Transport tests run against real WebTransport (HTTP/3) and WebRTC when the optional native dev dependencies are available.

## Fuzzers

Before a release, and after changing anything that reads data from other players, run the fuzzers in `examples/fuzz`:

| Script | What it tries |
|---|---|
| `library.ts` | Hostile values, and real messages with fields swapped for hostile ones, into everything that reads from peers: `DeltaCodec`, `ReplicaStore`, `Committee`, the trees (`DualTopic`), `MandateRoots`, `Chat`, `Netplay` |
| `edges.ts` | The smallest, largest and oddest settings of each piece (one player, no delay, huge ranges, NaN costs) |
| `query.ts`, `body.ts`, `auth.ts` | Odd requests to both hubs; any 5xx or difference between them is printed |

Every problem they found has its own test, so the normal test run keeps it fixed.

## Documentation

English is the source; Spanish lives under `docs/es/`. Update both when you change behaviour.

## Adding a concept example

A concept example shows one idea in a page with its code beside it. Each one is a folder in `examples/concepts/`:

1. `main.ts`: the example, in one short file (under 200 lines), built on `playground` from `kit.ts` (two players side by side, each a complete client, through a hub inside the page). Check everything that arrives from another player; no comma tricks or clever one-liners: readers copy this code.
2. `meta.json`: title, one-line intro and "how to try it", in English and Spanish.
3. A check in `examples/concepts/test.mjs` of what the example promises to show, played in Chrome. CI fails if an example has no check.
4. A page in `docs/examples/concepts/` and `docs/es/examples/concepts/` (what it shows, the code with `<<<`, things to try, how to use it in your game), plus its line in the examples index and the sidebar.

`node examples/browser/build.mjs` builds the pages; `npm run e2e:browser` builds and checks them.

## Releasing a version

The release number lives in the root `package.json` and must match every package (and its `@mesh2play/*` dependencies), `VERSION` (exported by `@mesh2play/core` and the SDK), `App::VERSION` in the PHP hub, the Rust crate, the C# bindings, the READMEs and the newest `CHANGELOG.md` entry: `npm run docs:check` lists any place that differs.

1. Change the number everywhere `npm run docs:check` asks, and move "Unreleased" to the new version in `CHANGELOG.md`.
2. `npm run check`, then push to `main`.
3. On GitHub, create a release with the tag `v<version>` (e.g. `v0.3.1`) and publish it.

`.github/workflows/release.yml` then checks that the tag matches the version, runs the checks, publishes the 12 packages on npm with provenance and attaches `mesh2play-hub-php-<version>.zip` (the PHP hub without its tests, ready to upload) to the release. It needs no stored token: on npmjs.com, each package trusts this repository and `release.yml` (package → Settings → Trusted Publisher → GitHub Actions). A new package must be published once by hand (`npm publish -w packages/<name> --access public`) before it can trust the workflow.

## Temporary dependency overrides

`package.json` → `overrides` holds fixes for dependencies that are behind. Each one is listed in `scripts/check-overrides.mjs` with why it is there and when it can go, and `npm run docs:check` fails, with the steps to remove it, as soon as one is no longer needed:

- **`typedoc` → `minimatch` 11**, through the adapter in `scripts/minimatch-for-typedoc/` (its README explains it): until `typedoc` depends on `minimatch` 11.
- **`vitepress` → `vite` 6**: until `vitepress` depends on `vite` 6 (vite 5's `esbuild` lets any website read the dev server).

## Roadmap

- Native core: WebAssembly build, Godot GDExtension, Unreal plugin and Unity package with prebuilt binaries, native ports of the ECS, rules and mesh runtime (plan in `native/README.md`).
- Database storage for the Node hub (PostgreSQL, SQLite, Cloudflare D1/Durable Objects); today it persists with snapshots, and large games use the PHP hub.
- Google Play refunds pulled automatically (voided purchases API), and Apple OCSP checks.
- Engine adapters for Phaser and PixiJS.
- Independent security audit of the Proof-of-Play protocol.
