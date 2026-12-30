**English** · [Español](CONTRIBUTING.es.md)

# Contributing to Mesh2Play

Thanks for helping! The parts of the library, and where to touch to add something: [ARCHITECTURE](ARCHITECTURE.md). What comes next: [ROADMAP](ROADMAP.md).

1. `npm install`, and a branch: `git checkout -b feat/my-improvement`.
2. Write the code, with tests in `packages/<package>/test`.
3. `npm run check` must pass.
4. Add your change to `CHANGELOG.md`, under "Unreleased".
5. Open a pull request that says what and why.

Commits follow [Conventional Commits](https://www.conventionalcommits.org/): `feat(hub): …`, `fix(weave): …`, `docs: …`. Publishing a version is the maintainers' part: [RELEASING](RELEASING.md).

## Workflow

```bash
npm install
npm run test:watch       # tests in watch mode
npm run check            # what CI runs: types, lint, unused code, tests, build, examples
```

## Code rules

- **Strict TypeScript**, no `any` without a reason.
- **Short comments in English**: what and why, not how.
- **TSDoc** on everything exported, with an `@example` when it helps. The API reference is generated from it.
- **Determinism** in `core`, `verified` and `proof`: no `Math.random`, no `Date.now`, no floats in rules. Lint enforces `Math.random`.
- **No side effects on import** (`sideEffects: false`).
- **Errors**: return codes (`'req_level'`) for gameplay operations; throw only on programming errors.
- One file, one responsibility. Export everything public from `src/index.ts`.

## Tests

- Every public function: one test for the normal case and one for the edge.
- Determinism: two replicas with the same seed must produce the same `hash()`.
- No long fixed sleeps; inject clocks (`now`) like `TicketIssuer`.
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

## Questions we test against

Every release is checked against these questions, each from a different angle (nine angles, 30 questions). Each one has an automated check (test, script or CI step) or a note saying why it does not apply. When a question finds a bug, the bug is fixed and the check stays.

### 1. Using the library as a developer would

1. Can a new project install the published packages (`npm pack`) and use them with no repository paths, with both ESM imports and types?
2. Does a browser bundle (Vite) build with the client packages and no Node built-ins?
3. Do the quick start and every recipe run as written?
4. Does each public option do what its docs say (defaults included)?

### 2. Hostile input

5. Can JSON keys like `__proto__`, `constructor` or `prototype` in receipts, attributes, saves or packets change objects in the Node hub (prototype pollution)?
6. Do `-0`, `1e21`, `1e-7`, very long strings, deep nesting and Unicode (emoji, RTL, combining marks) hash and sign the same in TypeScript, PHP and Rust?
7. Do malformed bodies (wrong types, extra fields, empty, huge, invalid UTF-8) get the same error from both hubs?
8. Do path parameters with `../`, `%2F`, null bytes or SQL fragments do anything but fail cleanly?

### 3. Concurrency

9. With 20 simultaneous requests, can a listing be bought twice, a trade accepted twice, loot claimed twice, a purchase redeemed twice, or a balance overspent?
10. Can two devices or two tabs of one player corrupt each other (saves, sessions, long-polls)?

### 4. Time

11. Do trades, entitlements, sessions, edge tickets and revocations expire exactly when documented, in both hubs?
12. What happens when a player's clock is wrong, or a device sleeps and wakes up?

### 5. State and lifecycle

13. Does a restart (Node snapshot, PHP process) lose or duplicate anything?
14. Does a PHP install created with an older schema migrate cleanly?
15. Do logout, account switch, GDPR erasure and bans leave nothing usable behind (tokens, tickets, keys, cached data)?

### 6. Coherence

16. Do the Node and PHP hubs give identical answers to identical operations (differential test)?
17. Do the Rust core and the TypeScript packages produce identical bytes (vectors)?
18. Do docs, types and behaviour agree (doc snippets compiled; error codes in docs exist)?

### 7. Real time

19. Does any library call block a frame (synchronous crypto in hot paths, unbounded loops)?
20. Under packet loss, duplication and reordering, do rollback, committees, trees and replication converge?

### 8. Limits and resources

21. Can a hostile peer or client make memory or tables grow without limit (rooms, inboxes, rate-limit entries, flags, offline branches, rollback frames)?
22. Do the decoders (DeltaCodec in TypeScript and Rust, framing, ReplicaStore) refuse garbage identically, without crashing, in linear time?
23. Do both hubs apply the same limits to bodies, passwords, emails, query and path parameters?

### 9. A real game, end to end

24. Can a boss be fought to the end by players on very different connections, with loss, an outage, the leader crashing and a player rejoining, and do the committee and the judges agree on every tick? (`examples/raid`)
25. Is each player's latency only their round trip to its leader plus one tick, whatever the others' connections?
26. Can a game give personal, shared or mixed loot with the assignment it wants, and does each award reach the hub exactly once, even if its leader goes?
27. Can thousands of players fight one boss in the same place, with one owner per hero, every hit counted once, and the same latency as a small group? (`examples/worldboss`)
28. Does what each player sees match the truth (positions, the boss, the chests on the ground)? Checked with frames: the truth next to what chosen players see.
29. What can one player learn about another through the hub, the replication stream or the network (email, balances, ledger, IP address, far-away positions)?
30. When a leader crashes, how long does the game freeze, and is any hero or confirmed action lost?
