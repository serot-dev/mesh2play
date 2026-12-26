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
- **Determinism** in `core`, `game`, `verified` and `proof`: no `Math.random`, no `Date.now`, no floats in rules. Lint enforces `Math.random`.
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

## Roadmap

What comes next, what could go wrong in each part and what was decided, with the rules every piece meets: [ROADMAP.md](https://github.com/serot-dev/mesh2play/blob/main/ROADMAP.md).
