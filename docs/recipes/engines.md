# Native engines

The native core (`native/core`, Rust) gives Unity, Unreal, Godot and C/C++ engines the pieces that must match the web clients bit for bit: `Rng`, canonical JSON and hashes, Ed25519 signatures, receipts and batches, sealed loot and attempt chains. Compatibility is tested against vectors produced by the TypeScript packages.

## Unity (C#)

1. Build or download the native library for each platform (`cargo build --release` in `native/core`).
2. Copy it to `Assets/Plugins/<platform>/` and `native/bindings/csharp/Mesh2Play.cs` into your scripts.

```csharp
using Mesh2Play;

using var rng = new Rng(Rng.SeedFrom("[\"match-77\",\"tick\",120]"));
long damage = rng.Int(10, 20);                       // same value as the web client

var keys = Core.GenerateKeyPair();                   // {"publicKey":…,"secretKey":…}
var sig = Core.SignValue(secretKey, "{\"t\":\"mesh2play-key\",\"account\":\"" + accountId + "\"}");
// POST /v1/keys { publicKey, proof: sig } with UnityWebRequest
```

## Godot 4

Godot .NET uses the same C# file. GDScript support (GDExtension) is on the roadmap.

## Unreal (C++)

Add `native/core/include/mesh2play.h` and the library to a ThirdParty module:

```cpp
M2pRng* Rng = m2p_rng_new(m2p_seed_from("[\"boss\",7]"));
int64 Damage = m2p_rng_int(Rng, 10, 20);
m2p_rng_free(Rng);
```

## The hub from any engine

The hub API is plain HTTP + JSON ([reference](/guide/hub#api-v1)). Use `UnityWebRequest`, `FHttpModule` or `HTTPRequest`, and the native core to sign what the hub verifies.

## Replication packets and sectors

The native core writes the same `DeltaCodec` bytes as `@mesh2play/sync` and computes the same sticky sector ownership as `@mesh2play/world`, so an engine client and a browser client can share a sector.

```csharp
using var codec = new DeltaCodec("[[\"x\",{\"step\":0.25}],[\"y\",{\"step\":0.25}],[\"hp\",\"int\"]]"); // same order as in TypeScript
byte[] bytes = codec.Encode(packetJson);   // send unreliable
string packet = codec.Decode(received);    // throws on malformed input
var grid = new SectorGrid(4096, 4096, 64);
owner = grid.OwnerOf(owner, x, y, 2);      // no ping-pong handoffs on borders
```

## What is not native yet

The ECS, rules, mesh runtime and WebRTC overlay are TypeScript today. The plan for native versions is in `native/README.md` in the repository.
