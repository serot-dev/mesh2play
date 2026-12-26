# @mesh2play/sdk

One entry point with safe defaults on top of the modular packages, plus asset integrity. See [SDK quick start](/guide/sdk).

```bash
npm i @mesh2play/sdk
```

| API | Purpose |
|---|---|
| `Mesh2Play.create({ hubUrl?, store?, fetch?, namespace? })` | Restores session, device key and offline log |
| `register` / `login` / `loginWithGoogle` / `logout` | Accounts (device key registered automatically) |
| `load()` / `save(version, data)` | Cloud save with optimistic versioning |
| `loot(boxId)` / `claimLoot(boxId)` | Sealed `Rng` (hub, same until claimed) or chained `Rng` (offline); `claimLoot` throws `conflict` if another device of the account already took it |
| `record(tick, action)` / `sync()` / `attempts()` | Attempt chain and replay detection |
| `close()` | Lets go of the offline log so the game opened again can record at once (done for you when the page closes or reloads) |
| `banned` / `verdicts(appeal?)` | The account this device last signed in to, or tried to, if the hub's staff banned it; what was decided about it and why, and its appeal ([Reports, verdicts and appeals](/guide/hub#reports-verdicts-and-appeals)) |
| `edge(url)` | Client for a regional edge hub (auto-renewing ticket) |
| `worlds(edgeUrls?)` | Server picker data, online counts summed across edges |
| `rebuild(initial, reducer, after?)` | Valuable state from the ledger of final receipts |
| `buildManifest` / `verifyAsset` / `AssetLoader` | Content-addressed assets, integrity, mirrors |
| `MemoryStore` | In-memory `KeyValueStore` for tests and bots |
