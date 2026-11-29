# Motores nativos

El núcleo nativo (`native/core`, en Rust) da a Unity, Unreal, Godot y motores en C/C++ las piezas que deben coincidir bit a bit con los clientes web: `Rng`, JSON canónico y hashes, firmas Ed25519, recibos y lotes, loot sellado y cadenas de intentos. La compatibilidad se prueba con vectores generados por los paquetes TypeScript.

## Unity (C#)

1. Compila o descarga la librería nativa de cada plataforma (`cargo build --release` en `native/core`).
2. Cópiala en `Assets/Plugins/<plataforma>/` y añade `native/bindings/csharp/Mesh2Play.cs` a tus scripts.

```csharp
using Mesh2Play;

using var rng = new Rng(Rng.SeedFrom("[\"match-77\",\"tick\",120]"));
long damage = rng.Int(10, 20);                       // el mismo valor que el cliente web

var keys = Core.GenerateKeyPair();                   // {"publicKey":…,"secretKey":…}
var sig = Core.SignValue(secretKey, "{\"t\":\"mesh2play-key\",\"account\":\"" + accountId + "\"}");
// POST /v1/keys { publicKey, proof: sig } con UnityWebRequest
```

## Godot 4

Godot .NET usa el mismo fichero C#. El soporte para GDScript (GDExtension) está en la hoja de ruta.

## Unreal (C++)

Añade `native/core/include/mesh2play.h` y la librería a un módulo ThirdParty:

```cpp
M2pRng* Rng = m2p_rng_new(m2p_seed_from("[\"boss\",7]"));
int64 Damage = m2p_rng_int(Rng, 10, 20);
m2p_rng_free(Rng);
```

## El hub desde cualquier motor

La API del hub es HTTP + JSON ([referencia](/es/guide/hub#api-v1)). Usa `UnityWebRequest`, `FHttpModule` o `HTTPRequest`, y el núcleo nativo para firmar lo que el hub verifica.

## Paquetes de replicación y sectores

El núcleo nativo escribe los mismos bytes de `DeltaCodec` que `@mesh2play/sync` y calcula la misma propiedad pegajosa de sectores que `@mesh2play/world`, así que un cliente de motor y uno de navegador pueden compartir sector.

```csharp
using var codec = new DeltaCodec("[[\"x\",{\"step\":0.25}],[\"y\",{\"step\":0.25}],[\"hp\",\"int\"]]"); // mismo orden que en TypeScript
byte[] bytes = codec.Encode(paqueteJson);  // envío no fiable
string paquete = codec.Decode(recibido);   // lanza una excepción si la entrada está mal formada
var grid = new SectorGrid(4096, 4096, 64);
dueno = grid.OwnerOf(dueno, x, y, 2);      // sin traspasos de ida y vuelta en los bordes
```

## Lo que aún no es nativo

El ECS, las reglas, el runtime de la red y la capa WebRTC son TypeScript por ahora. El plan para las versiones nativas está en `native/README.md` dentro del repositorio.
