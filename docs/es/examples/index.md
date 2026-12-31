---
description: "Ejemplos de Mesh2Play para ejecutar en el navegador y copiar: salas, cosas compartidas, voz, intercambios, un jefe de mundo y juegos enteros."
---
# Ejemplos

Cortos, con una idea cada uno, y enteros. Todos se ejecutan en cada cambio de la librería, y puedes copiar su código.

## Una idea cada uno

En el navegador, con el código al lado: dos personas, una junto a otra, conectadas de verdad (WebRTC) a través de un hub que funciona dentro de la página.

### Estar juntos

| Ejemplo | Enseña |
|---|---|
| [Mover un jugador y verlo en otra pantalla](/es/examples/concepts/move) | `own`: tu héroe al momento, los demás donde están |
| [Rollback: online que se siente local](/es/examples/concepts/rollback) | `Netplay`, un juego determinista, predicción y rollback, con un control de latencia |
| [Salas y emparejamiento](/es/examples/concepts/rooms) | `world.rooms`: una partida con jugadores de habilidad parecida, y una sala privada con un código |
| [Bots que mueven los jugadores](/es/examples/concepts/bots) | `shared`: bots sin servidor, que siguen cuando se va quien los lidera |
| [Eventos de mundo con la hora del hub](/es/examples/concepts/events) | `EventCalendar` y `HubClock`: los mismos eventos en todas las pantallas, diga lo que diga el reloj de cada dispositivo |
| [Jugar sin conexión, y repeticiones detectadas](/es/examples/concepts/offline) | cadena de intentos, cofres sin conexión, `sync`, y una repetición desde una copia marcada |

### Hablar

| Ejemplo | Enseña |
|---|---|
| [Chat entre jugadores](/es/examples/concepts/chat) | `Chat`: las comprobaciones que hace cada pantalla, un filtro de palabras, silenciar |
| [Voz que se apaga con la distancia](/es/examples/concepts/voice) | `VoiceChat` con la señalización del juego, `proximityVolume`, silenciar |
| [Amigos, grupos y gremios](/es/examples/concepts/social) | solicitudes, bloqueos, un grupo con su sala y su chat, un gremio, mensajes guardados para amigos desconectados |

### Guardar y ganar

| Ejemplo | Enseña |
|---|---|
| [Guardar el progreso en la nube](/es/examples/concepts/save) | `load` y `save` con versiones, y un conflicto entre dos dispositivos |
| [Decora tu propio espacio](/es/examples/concepts/space) | un espacio de jugador que solo escribe su dueño, versiones, visitar el cuarto de otro jugador |
| [Botín justo que nadie puede repetir](/es/examples/concepts/loot) | `game.loot` y `claimLoot`: el mismo botín en cada intento y dispositivo, recogido una vez |
| [Craftear juntos, sin nadie al mando](/es/examples/concepts/craft) | `shared`: un taller que llevan los jugadores entre todos, con `craft` y `craftable` |
| [Habilidades y efectos](/es/examples/concepts/skills) | `SkillBook` y `EffectBook` en un duelo que ejecutan los dos: maná, recargas, un aturdimiento, una pasiva |
| [Comercio entre jugadores](/es/examples/concepts/trade) | una bolsa inicial juzgada, un intercambio directo con garantía, un mercado donde dos compradores a la vez se llevan una sola venta, una subasta |
| [Proof-of-Play: un resultado que nadie puede falsificar](/es/examples/concepts/proof) | toques firmados, jueces que los repiten, una puntuación que el hub solo apunta con sus firmas |

## Enteros, en el navegador

| Ejemplo | Enseña |
|---|---|
| [Carrera de plataformas](/es/games/platform-race) | un juego completo para jugar, descargar y cambiar: carreras de hasta ocho, con salas, tienda y rankings |
| [Pizarra colaborativa](/es/examples/whiteboard) | una app **que no es un juego**, con operaciones ordenadas y vista previa optimista |
| [Duelo con rollback](/es/examples/duel) | netcode de rollback que puedes jugar contra un bot con una red con lag |
| [Jefe de mundo](/es/examples/worldboss) | una multitud contra un jefe que lleva un comité cuyo líder se cae, con los fotogramas que ve cada jugador |
| [Jueces, paso a paso](/es/examples/judges) | tres jueces sorteados en privado, uno que miente, y cómo se le encuentra |
| [Mazmorra MMO](/es/examples/dungeon) | ECS, área de interés, combate, botín, habilidades, efectos, replicación por deltas, intenciones validadas |

## En una terminal, con mucha gente a la vez

Todas las personas en un programa, sobre una red simulada:

| Comando | Enseña |
|---|---|
| `npx tsx examples/quick-start/run.ts` | el [primer juego](/es/guide/quick-start): dos jugadores en una sala y un cofre |
| `npx tsx examples/virtual-room/run.ts` | [una sala virtual](/es/guide/virtual-room): personas que se ven moverse, y una presentación que pasan entre todas |
| `npx tsx examples/board/run.ts` | [un tablero de tareas con una votación](/es/guide/board), para una app que no es un juego |
| `npx tsx examples/raid/run.ts` | un jefe derrotado hasta el final por seis jugadores con conexiones distintas, cuyo líder se cae |
| `npx tsx examples/bots/run.ts 4 36` | [una partida de cuatro personas y 36 bots](/es/guide/bots) que mueven ellas, y cuánto le cuesta a cada una |
| `npx tsx examples/arena/run.ts 80 crowd` | un mundo abierto con todos apiñados en un sitio |
| `npx tsx examples/storm/run.ts` | un mundo abierto en una mala noche: líderes que se caen, un corte, líneas y pantallas lentas, tramposos |

## Código para copiar

| | |
|---|---|
| [Kit de juego](/es/examples/game-kit) | objetos, combate, botín, misiones, mapas, caminos, física y entidades |
| [Un servidor tuyo](https://github.com/serot-dev/mesh2play/blob/main/examples/server/README.es.md) | cuentas, un WebSocket autenticado y replicación, cuando un servidor lo decide todo |
| [Prueba de carga](https://github.com/serot-dev/mesh2play/blob/main/examples/bench/README.es.md) | cuántas personas aguanta un proceso |

Para ejecutarlos en tu ordenador: Node 20 o posterior, una copia del repositorio, `npm ci && npm run build` una vez, y después el comando. `npm run examples` los ejecuta todos.
