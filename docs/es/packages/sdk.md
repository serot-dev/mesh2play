# @mesh2play/sdk

Una sola puerta de entrada con valores seguros sobre los paquetes modulares, más integridad de assets. Mira [SDK en 5 minutos](/es/guide/sdk).

```bash
npm i @mesh2play/sdk
```

| API | Para qué |
|---|---|
| `Mesh2Play.create({ hubUrl?, store?, fetch?, namespace? })` | Restaura sesión, clave del dispositivo y registro offline |
| `register` / `login` / `loginWithGoogle` / `logout` | Cuentas (la clave del dispositivo se registra sola) |
| `load()` / `save(version, data)` | Partida en la nube con versiones optimistas |
| `loot(boxId)` / `claimLoot(boxId)` | `Rng` sellado (hub, igual hasta reclamarlo) o encadenado (offline); `claimLoot` lanza `conflict` si otro dispositivo de la cuenta ya lo recogió |
| `record(tick, action)` / `sync()` / `attempts()` | Cadena de intentos y detección de repeticiones |
| `close()` | Suelta el registro offline para que el juego abierto de nuevo pueda registrar al momento (se hace solo al cerrar o recargar la página) |
| `banned` / `verdicts(appeal?)` | La cuenta con la que este dispositivo inició sesión por última vez, o lo intentó, si el staff del hub la baneó; qué se decidió sobre ella y por qué, y su apelación ([Avisos, veredictos y apelaciones](/es/guide/hub#avisos-veredictos-y-apelaciones)) |
| `edge(url)` | Cliente para un hub edge regional (ticket que se renueva solo) |
| `worlds(edgeUrls?)` | Datos del selector de servidor, sumando los conectados de los edges |
| `rebuild(initial, reducer, after?)` | Estado con valor reconstruido desde el libro de recibos finales |
| `buildManifest` / `verifyAsset` / `AssetLoader` | Assets direccionados por contenido, integridad, espejos |
| `MemoryStore` | `KeyValueStore` en memoria para tests y bots |
