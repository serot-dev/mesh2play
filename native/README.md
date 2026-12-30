**English** · [Español](README.es.md)

# Mesh2Play native core (Rust)

`mesh2play-core` brings the parts of Mesh2Play that **must be identical on every machine** to native engines — Unity, Unreal, Godot, custom C/C++ engines and servers — so a native game can join the same Proof-of-Play network, hub and mesh as web clients.

| What | Rust | C ABI | C# (Unity, Godot .NET) |
|---|---|---|---|
| Deterministic RNG (SFC32), `seedFrom`, state save/restore | `Rng`, `seed_from` | `m2p_rng_*`, `m2p_seed_from` | `Rng` |
| Canonical JSON, `hashValue`, `hashState` | `canonical_json`, `hash_value`, `hash_state` | `m2p_canonical_json`, … | `Core.*` |
| Ed25519 keys, `signValue` / `verifyValue` (strict) | `sign_value`, `verify_value` | `m2p_sign_value`, … | `Core.SignValue`, … |
| Receipts, Merkle roots, batch signatures | `receipt_id`, `merkle_root`, `sign_batch` | `m2p_receipt_id`, … | `Core.ReceiptId`, … |
| Sealed loot, attempt chains | `sealed_rng`, `AttemptChain` | `m2p_sealed_rng`, `m2p_attempt_*` | `Rng.Sealed`, `AttemptChain` |

**Compatibility is tested, not assumed**: `vectors.ts` generates test vectors from the TypeScript packages and the Rust tests must reproduce every value bit for bit (random sequences, UTF-16 key ordering, JavaScript number formatting, signatures, Merkle roots, chain heads). The C and C# bindings are tested against the same values.

## Build

```bash
cd native/core
cargo build --release          # target/release/: libmesh2play_core.so / .dylib / mesh2play_core.dll + static .a/.lib
cargo test --release           # compatibility with the TypeScript reference
../test.sh                     # Rust + C + C# (needs gcc; .NET 8 optional)
```

Cross-compile for each platform you ship (`rustup target add aarch64-linux-android aarch64-apple-ios x86_64-pc-windows-msvc …`). On iOS link the static library.

## Use it

**C / C++ (Unreal):** add `core/include/mesh2play.h` and the library to a ThirdParty module.

```c
M2pRng *rng = m2p_rng_new(m2p_seed_from("[\"boss\", 7]"));
int64_t dmg = m2p_rng_int(rng, 10, 20);
char *sig = m2p_sign_value(secret_hex, "{\"gold\":10}");
m2p_string_free(sig);
m2p_rng_free(rng);
```

**C# (Unity, Godot 4 .NET):** copy `bindings/csharp/Mesh2Play.cs` and the native library (Unity: `Assets/Plugins/<platform>/`).

```csharp
using var rng = Mesh2Play.Rng.Sealed(seedFromHub, "[\"chest\", 17]");   // same drop as the web client
var sig = Mesh2Play.Core.SignBatch(secretKey, publicKey, receiptsJson);   // POST /v1/receipts/batch
```

Talk to the hub with your engine's HTTP client (`UnityWebRequest`, `FHttpModule`, `HTTPRequest`): the API is plain JSON, documented in [the HTTP API of the hub](https://serot-dev.github.io/mesh2play/packages/hub-api).

## Not in the native core yet (roadmap)

The native core covers determinism and trust. These are planned for future versions; contributions are welcome:

1. **WebAssembly build** of the same crate, so browsers could share it with native clients (today browsers use the TypeScript packages, which are tested to be identical).
2. **Godot GDExtension** for GDScript users (Godot .NET can already use the C# bindings).
3. **Unreal plugin** packaging (`.uplugin` with prebuilt libraries per platform) and a Unity package (UPM) with prebuilt binaries.
4. **Simulation layer**: ports of the game kit (`examples/game-kit`): its `World`, fixed-point physics and combat formulas, so a native engine can judge what happens in a web game (or the reverse). Today a native game must implement its simulation with the deterministic primitives above.
5. **Mesh runtime**: the network of the players (links, carriers, trees) over native WebRTC (e.g. `webrtc-rs`), and the hub client.
6. **VRF and drand verification** in Rust (sortition tickets made by native nodes).
7. Prebuilt binaries published with each release (GitHub Releases, crates.io, NuGet).

A Rust **hub** is not planned: the PHP hub runs on any shared hosting and the TypeScript hub on Node/edge, both verified by the same conformance suite.

---

Mesh2Play 0.5.0 · developed by Serot.Dev · MIT License
