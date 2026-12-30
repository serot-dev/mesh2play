---
description: "De Mesh2Play 0.4 a 0.5: qué cambiar en el juego, en el hub y en los import, paquete a paquete y nombre a nombre."
---
# De la 0.4 a la 0.5

La 0.5 pone una sola entrada, `joinWorld`, por encima de todo: inicia sesión, enlaza a los jugadores, los mete en salas o en el mundo abierto y lleva lo que comparten. Las piezas de debajo siguen ahí, en menos paquetes.

**Puedes pasar en dos pasos.** Primero los paquetes y los nombres (una tarde: las tablas de abajo); el juego sigue funcionando como antes. Después, cuando te venga bien, lo que escribiste a mano (señalización, salas, anfitriones) por `joinWorld`.

## 1. Primero el hub

Actualiza el hub antes que el juego: un juego de la 0.4 funciona con un hub de la 0.5, pero uno de la 0.5 necesita un hub de la 0.5 (si no, `joinWorld` dice `hub_outdated`).

- **PHP:** sube los archivos nuevos encima de los viejos y conserva `config.php`. La primera petición actualiza la base de datos.
- **Node:** el hub se importa ahora de `@mesh2play/hub/server`: `import { createHub, toNodeHandler } from '@mesh2play/hub/server'`.
- **Edge hubs**, si tienes alguno: lo mismo, después del hub ancla.
- **Compruébalo:** `https://<tu hub>/v1/status` trae `signIn` en su respuesta (un hub de la 0.4 no).

Lo que tiene que mirar el dueño del juego, en `createHub` (Node) o `config.php` (PHP):

| | Qué cambia |
|---|---|
| `roomLimits` / `room_limits` | La malla de un juego (`m:`) y su mundo abierto (`w:`) admiten 1.000 jugadores, y una sala con plazas tantos como el mayor de los tipos; antes, 64 cada una. Lo que tú pongas va primero |
| `roomTypes` / `room_types` | Nuevo. Salas con plazas: cuántos jugadores, quién entra, cuánto se guarda una plaza. `joinWorld` los necesita para crear salas |
| `notice`, `noticeUntil` en el estado | Ya no están: publica un `notice` ([Noticias, eventos y configuración](/es/guide/operations#noticias-eventos-y-configuracion)) |
| `ratePerMinute` | Una cuenta con sesión tiene el triple |
| `minReputationToHost` / `min_reputation_to_host` | Ya no está. `judgeMinReputation` / `judge_min_reputation` (100 por defecto) es lo que necesita una clave para firmar como juez: si habías subido la antigua, pon esta |
| Avisos | Lo que un jugador dice de otro es una pista para tu staff y no le quita nada a nadie; solo un veredicto lo hace ([Avisos, veredictos y apelaciones](/es/guide/hub#avisos-veredictos-y-apelaciones)) |

## 2. Los paquetes

| 0.4 | 0.5 |
|---|---|
| `@mesh2play/sdk`, `@mesh2play/client` | `mesh2play` (`createI18n` en `mesh2play/i18n`) |
| `@mesh2play/net` | `@mesh2play/weave` (`msgpackCodec` en `@mesh2play/weave/msgpack`) |
| `@mesh2play/mesh` | `@mesh2play/weave`; `Netplay` en `@mesh2play/verified`; `ReceiptBatcher` en `@mesh2play/proof` |
| `@mesh2play/sync` | `@mesh2play/verified` |
| `@mesh2play/trust` | `@mesh2play/proof` |
| `@mesh2play/hub` | `@mesh2play/hub` para el juego; `@mesh2play/hub/server` para quien lleva un hub |
| `@mesh2play/auth` | `@mesh2play/hub/server` |
| `@mesh2play/rules`, `@mesh2play/world`, `@mesh2play/ecs` | el [kit de juego](/es/examples/game-kit), para copiar en tu juego; `rollDrops` está en `@mesh2play/core` |
| `@mesh2play/core` | el mismo |

```bash
npm uninstall @mesh2play/sdk @mesh2play/client @mesh2play/net @mesh2play/mesh @mesh2play/sync @mesh2play/trust @mesh2play/auth @mesh2play/rules @mesh2play/world @mesh2play/ecs
npm install mesh2play          # y, si las usas por separado: @mesh2play/weave @mesh2play/verified @mesh2play/proof @mesh2play/core
```

Un juego lleva ahora solo lo que importa: uno que usaba solo el inventario pasa de 97 KB a 9.

Los jugadores de la 0.4 y la 0.5 no juegan juntos: `PeerLinks` agrupa los mensajes de una forma que la 0.4 no sabe leer. Pon `clientVersion` en el hub para que las páginas abiertas se recarguen.

## 3. Lo que ya no está, y qué hace su trabajo

| 0.4 | 0.5 |
|---|---|
| `TribunalSession`, `FailoverEvent` (un anfitrión y su reserva) | [`world.shared`](/es/guide/how-it-works#_4-cosas-compartidas-un-comite): un comité, con un suplente listo para liderar |
| `ElasticSectors`, `ElasticSector`, `ElasticLayout`, `Area` | [El mundo abierto](/es/guide/open-world): cada jugador se enlaza con los que tiene cerca |
| `CrowdShards`, `CrowdLayout` | Árboles: `world.topic`, o `crowd` en una cosa compartida |
| `TimeDilation` | Nadie va más lento: un jugador lento deja de liderar |
| `MeshNode`, `MeshWire`, `MeshTransport`, `MeshStats`, `isMeshWire` | `Weave`, `GameMesh` |
| `SimNetwork`, `buildSimMesh`, `SimMesh` | [`SimNet`](/es/packages/weave#simnet-una-red-simulada-igual-cada-vez) |
| `ModeController`, `chooseMode`, `MeshMode`, `ModeInput`, `ModePolicy`, `game.observe`, `game.mode` | El juego va igual con cualquier número de jugadores; una cosa compartida con pocos es `provisional` |
| `SectorGrid`, `SectorHandoff`, `RemoteActions`, `m2p_sector_*` | `own` para lo que controla un jugador, `act` para lo que muchos le hacen a una cosa |
| `InputRelay.confirmNext()` | `confirmDue()` |
| `Replicator.reset(client)` | `welcome()` y `ready()` |
| `rankHosts()`; `canHost`, `minToHost` en `ReputationBook`; `canHost` en `hub.node()` | `rankByRtt()`; `canJudge`, `minToJudge`; `canJudge` |

## 4. Después, `joinWorld`

Lo que un juego montaba a mano en la 0.4, y qué lo hace ahora:

| En la 0.4 escribías | En la 0.5 |
|---|---|
| `Mesh2Play.create`, `HubSignaler`, `iceServers`, `PeerLinks`, `connectAll` | `joinWorld({ hub, app, things })` |
| Salas a partir de quién hay en una sala de señalización | `world.rooms`: un código o un enlace de invitación, salas públicas, partida rápida, listas de espera |
| Tus propios mensajes de posición y un `InterpolationBuffer` | Un tipo `own`: lo ejecuta su dueño y los demás lo predicen con exactitud |
| Un anfitrión que lleva el monstruo, y qué hacer cuando se va | `world.shared` |
| Jugadas enviadas por `links` y comprobadas a mano | [`turns`](/es/guide/turns) |
| `Netplay` sobre los enlaces de una sala | [`lockstep`](/es/recipes/netplay) |
| Quién está escribiendo, cursores | `presence` |

Empieza por el [inicio rápido](/es/guide/quick-start), y lee [Cómo funciona](/es/guide/how-it-works) para saber qué pasa por debajo.
