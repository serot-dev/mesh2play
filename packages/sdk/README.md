# @mesh2play/sdk

One entry point with safe defaults on top of the modular packages, plus asset integrity. See SDK quick start.

```bash
npm i @mesh2play/sdk
```

| API | Purpose |
|---|---|
| `Mesh2Play.create({ hubUrl?, store?, fetch?, namespace? })` | Restores session, device key and offline log |
| `register` / `login` / `loginWithGoogle` / `logout` | Accounts (device key registered automatically) |
| `load()` / `save(version, data)` | Cloud save with optimistic versioning |
| `loot(boxId)` | Sealed `Rng` (hub) or chained `Rng` (offline) |
| `record(tick, action)` / `sync()` / `attempts()` | Attempt chain and replay detection |
| `observe(input, now)` / `mode` | Mode ladder |
| `edge(url)` | Client for a regional edge hub (auto-renewing ticket) |
| `worlds(edgeUrls?)` | Server picker data, online counts summed across edges |
| `rebuild(initial, reducer, after?)` | Valuable state from the ledger of final receipts |
| `buildManifest` / `verifyAsset` / `AssetLoader` | Content-addressed assets, integrity, mirrors |
| `MemoryStore` | In-memory `KeyValueStore` for tests and bots |

## License

MIT

Docs: [English](https://serot-dev.github.io/mesh2play/packages/sdk) · [Español](https://serot-dev.github.io/mesh2play/es/packages/sdk) · [GitHub](https://github.com/serot-dev/mesh2play)

---

Mesh2Play 0.3.0 · developed by Serot.Dev · MIT License
