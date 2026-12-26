# Good practices

The habits that keep a Mesh2Play game fast, fair and maintainable. Most are enforced by lint or tests; the rest are design rules.

## Determinism (the one rule you cannot break)

Everything that runs inside the simulation must give the same result on every device.

- **Randomness** only from `Rng` (seeded with `seedFrom`). `Math.random` is a lint error in simulation code.
- **No `Date.now()` / `performance.now()`** inside rules: use the tick number.
- **Integers only** for game values: damage, HP, gold, positions (`FixedPhysics` uses 1/256 of a tile). Percentages in basis points (`applyBp`, `chance(2500)` = 25%).
- **Stable iteration order**: iterate entities by id, never over object keys of unknown origin or `Set`s filled in network order.
- **Everything in the snapshot**: if it affects the next tick (including `Rng` state), it must be in `world.snapshot()`.
- Check it: run the same inputs twice and compare `world.hash()`; the [duel example](/examples/duel) does it.

## Trust nothing from a client

- Clients send **intents** ("move north", "cast fireball at 42"), never results ("I have 900 gold").
- Validate every message with a Zod schema in `MessageRouter`; limit sizes and rates.
- Value comes from **receipts** and is rebuilt from the **ledger** ([Economy you can trust](/recipes/economy)). The cloud save is for settings.
- Loot uses **sealed seeds** (`game.loot`), offline play uses **attempt chains**.

## Structure your code

```
src/
  sim/        deterministic: components, systems, rules (no DOM, no network, no clock)
  net/        messages + schemas, PeerLinks / transports
  client/     rendering, input, UI, i18n
  hub/        only configuration — the hub never contains game logic
```

- Keep `sim/` importable from Node: tribunals, bots, tests and replays run the same code.
- One schema file for all messages; version them (`{ v: 2, t: 'move', … }`).
- Content (items, monsters, skills) as data validated by `Registry` + Zod, not code.

## Test like the network is hostile

- Unit-test rules with fixed seeds.
- Run matches through `MemoryTransport` with latency and packet loss.
- Run your game's things on `SimNet` with hundreds of players, and crash, cut off, slow down and split them.
- Run the hub conformance suite against your deployed hub after every upgrade.

## Performance

- Simulate at 20–30 Hz, network at 10–20 Hz; render interpolated (`InterpolationBuffer`).
- Use the fast lane for positions, the reliable lane for events.
- Cap what each client receives (`AOIGrid`, `Replicator({ maxUpdates })`).
- Put idle monsters to sleep; in a crowd, let each player see its nearest closely and the rest as a crowd (`world.crowd()`, a tree's `map`) instead of sending everyone to everyone.

## Operations

- Secrets in environment/config files outside the web root; never in the repository.
- Backups of the hub database (and keep the `secret`: old tokens and loot seeds depend on it).
- Watch `GET /v1/admin/flags` (disputes, offline replays) and `GET /v1/admin/reports` (whom the players point at), look before you decide, and decide with a [verdict](/guide/hub#reports-verdicts-and-appeals): the player reads why and may appeal.
- Upgrade PHP and the hub regularly; the hub migrates its schema automatically.
