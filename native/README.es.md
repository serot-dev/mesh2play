[English](README.md) · **Español**

# Núcleo nativo de Mesh2Play (Rust)

`mesh2play-core` lleva a los motores nativos (Unity, Unreal, Godot, motores propios en C o C++ y servidores) las partes de Mesh2Play que **deben ser idénticas en todas las máquinas**, para que un juego nativo pueda usar los mismos recibos, el mismo hub y la misma red que los clientes web.

| Qué | Rust | ABI de C | C# (Unity, Godot .NET) |
|---|---|---|---|
| Azar determinista (SFC32), `seedFrom`, guardar y recuperar su estado | `Rng`, `seed_from` | `m2p_rng_*`, `m2p_seed_from` | `Rng` |
| JSON canónico, `hashValue`, `hashState` | `canonical_json`, `hash_value`, `hash_state` | `m2p_canonical_json`, … | `Core.*` |
| Claves Ed25519, `signValue` / `verifyValue` (estricto) | `sign_value`, `verify_value` | `m2p_sign_value`, … | `Core.SignValue`, … |
| Recibos, raíces de Merkle, firmas por lotes | `receipt_id`, `merkle_root`, `sign_batch` | `m2p_receipt_id`, … | `Core.ReceiptId`, … |
| Botín sellado, cadenas de intentos | `sealed_rng`, `AttemptChain` | `m2p_sealed_rng`, `m2p_attempt_*` | `Rng.Sealed`, `AttemptChain` |

**La compatibilidad se prueba, no se supone**: `vectors.ts` genera valores de prueba con los paquetes de TypeScript, y las pruebas de Rust deben repetirlos bit a bit (secuencias al azar, orden de claves en UTF-16, formato de números de JavaScript, firmas, raíces de Merkle, finales de cadena). Las versiones de C y C# se prueban con los mismos valores.

## Compilar

```bash
cd native/core
cargo build --release          # target/release/: libmesh2play_core.so / .dylib / mesh2play_core.dll y .a/.lib estáticas
cargo test --release           # compatibilidad con la referencia en TypeScript
../test.sh                     # Rust + C + C# (necesita gcc; .NET 8 es opcional)
```

Compila para cada plataforma que publiques (`rustup target add aarch64-linux-android aarch64-apple-ios x86_64-pc-windows-msvc …`). En iOS, enlaza la biblioteca estática.

## Usarlo

**C / C++ (Unreal):** añade `core/include/mesh2play.h` y la biblioteca a un módulo ThirdParty.

```c
M2pRng *rng = m2p_rng_new(m2p_seed_from("[\"boss\", 7]"));
int64_t dmg = m2p_rng_int(rng, 10, 20);
char *sig = m2p_sign_value(secret_hex, "{\"gold\":10}");
m2p_string_free(sig);
m2p_rng_free(rng);
```

**C# (Unity, Godot 4 .NET):** copia `bindings/csharp/Mesh2Play.cs` y la biblioteca nativa (en Unity, `Assets/Plugins/<plataforma>/`).

```csharp
using var rng = Mesh2Play.Rng.Sealed(seedFromHub, "[\"chest\", 17]");   // el mismo botín que el cliente web
var sig = Mesh2Play.Core.SignBatch(secretKey, publicKey, receiptsJson);   // POST /v1/receipts/batch
```

Habla con el hub con el cliente HTTP de tu motor (`UnityWebRequest`, `FHttpModule`, `HTTPRequest`): la API es JSON normal, y está en [la API HTTP del hub](https://serot-dev.github.io/mesh2play/es/packages/hub-api).

## Lo que aún no está

El núcleo nativo cubre el determinismo y la confianza. Esto está previsto para más adelante, y se agradecen contribuciones:

1. **WebAssembly** del mismo código, para compartirlo con los navegadores (hoy usan los paquetes de TypeScript, probados para ser idénticos).
2. **GDExtension de Godot** para quien usa GDScript (Godot .NET ya puede usar la versión de C#).
3. **Plugin de Unreal** (`.uplugin` con las bibliotecas de cada plataforma) y un paquete de Unity (UPM) ya compilados.
4. **Capa de simulación**: el kit de juego (`examples/game-kit`) en Rust: su `World`, la física de coma fija y las fórmulas de combate, para que un motor nativo pueda juzgar lo que pasa en un juego web, o al revés. Hoy un juego nativo escribe su simulación con las piezas de arriba.
5. **La red de los jugadores** (enlaces, relevos, árboles) sobre WebRTC nativo (por ejemplo, `webrtc-rs`), y el cliente del hub.
6. **Comprobación de VRF y drand** en Rust.
7. Binarios publicados con cada versión (GitHub Releases, crates.io, NuGet).

No está previsto un **hub** en Rust: el de PHP funciona en cualquier hosting y el de TypeScript en Node, los dos comprobados con la misma suite.

---

Mesh2Play 0.5.1 · desarrollado por Serot.Dev · Licencia MIT
