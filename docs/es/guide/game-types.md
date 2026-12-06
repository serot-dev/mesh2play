---
description: "Qué piezas de Mesh2Play usar para cada tipo de juego: lucha, carreras, deportes, shooters, battle royale, ARPG, MMO, supervivencia, cartas, juegos de mesa, preguntas y apps colaborativas."
---
# Qué piezas para cada juego

Mesh2Play es una caja de piezas independientes. Elige las que necesita tu juego; lo demás no entra en tu bundle.

| Juego | Netcode | Confianza | Economía y servicios |
|---|---|---|---|
| Lucha, fiesta (2–8 jugadores) | [`Netplay`](/es/recipes/netplay) sobre `PeerLinks` | cada jugador solo controla sus entradas; resultados como recibos | clasificaciones, tienda |
| Carreras (karts, coches, motos) | `Netplay` hasta ~8; parrillas mayores: una sala con autoridad del anfitrión, `Replicator` e interpolación | los puntos de control cruzados en orden como recibos; contrarreloj repetida desde las entradas; el kart de cada corredor comprobado con `checkLoadout` | clasificaciones, [emparejamiento](/es/recipes/matchmaking), clasificaciones de tiempos de vuelta (`lowerIsBetter`), coches y piezas como objetos ([un juego de karts](/es/recipes/gameplay#ejemplo-un-juego-de-karts)), [tienda](/es/recipes/store) |
| Deportes (fútbol, baloncesto, de 5c5 a 11c11) | `Netplay` para equipos pequeños; una sala con autoridad del anfitrión y `Replicator` para los grandes | el anfitrión decide el balón; el marcador como recibo | grupos, emparejamiento por nivel, temporadas (clasificaciones), cosméticos |
| Concursos y trivial (estilo Kahoot: un anfitrión, muchos jugadores) | [una sala con código](/es/recipes/rooms); el anfitrión envía preguntas y los jugadores respuestas | el anfitrión puntúa; las respuestas solo se revelan al acabar el tiempo | códigos de sala e invitaciones, chat, clasificaciones, voz |
| Por turnos, cartas, juegos de mesa | mensajes por `PeerLinks` (canal fiable) | cada jugador valida las reglas; recibo con el resultado | ranking, tienda, cosméticos |
| ARPG / MMO | sectores conectados con [`WorldLinks`](/es/guide/sectors#conectar-a-los-jugadores-a-un-mundo), `Replicator`, interpolación; [fragmentos de multitud](/es/guide/sectors#miles-en-un-mismo-punto-fragmentos-de-multitud) para jefes de mundo y asedios | tribunales del [modo Mesh](/es/guide/mesh-mode), auditorías | economía completa, botín, gremios, mundos |
| Supervivencia / construcción / crafteo / granjas | sectores o anfitrión autoritativo | tribunales para acciones con valor | [composición](/es/recipes/composition), mercado, casas/bases |
| Shooters (FPS / TPS, 2–16 por partida) | `Netplay` hasta ~8; más: una sala con anfitrión autoritativo, `Replicator` y [compensación de latencia](/es/guide/latency#compensacion-de-latencia-shooters) (`History`) | el anfitrión decide los impactos, con retroceso limitado; bajas y resultados como recibos | emparejamiento, grupos, equipamientos como objetos, pase de batalla |
| MMO con salas (mundo abierto + mazmorras instanciadas, arenas, partidas) | sectores para el mundo; cada instancia es una [sala](/es/recipes/rooms) o una [partida](/es/recipes/matchmaking) con su propio anfitrión | tribunales en el mundo, el anfitrión (o tribunal) de la sala dentro | una cuenta, un inventario y un libro contable para todo: el botín de una mazmorra llega a la misma economía |
| Battle royale / shooters de arena | sectores + sectores elásticos + dilatación del tiempo; crowd shards para el último círculo ([partidas grandes](/es/guide/big-matches)) | tribunales | tienda, pase de batalla (derechos), emparejamiento |
| Mundos de bloques (estilo Minecraft) | sectores sobre el plano del suelo, cambios de bloques como entradas | los comprueba el host de la zona | `VoxelWorld` + [datos compartidos](/es/recipes/shared-world), parcelas de jugador, chat, voz |
| Sesiones de mundo abierto (estilo GTA Online) | sectores (vehículos rápidos: sectores más grandes), `Replicator` | tribunales | emparejamiento, grupos, propiedades en datos compartidos, tienda |
| RPG cooperativo (estilo Skyrim Together, 2–8 jugadores) | una sala con anfitrión autoritativo, `Replicator` | el anfitrión; recibos para el botín con valor | guardados, grupos, voz |
| Puzles cooperativos, sandbox, herramientas creativas | `Netplay` o mensajes simples | autoridad del dueño | contenidos (construcciones compartidas), guardados |
| Idle / incrementales, PvP asíncrono | sin netcode en tiempo real | recibos verificados por el hub, cadenas de intentos | libro de cuentas, tienda, clasificaciones |
| Colaboración que no es un juego (pizarras, editores) | mensajes + `Replicator` | entradas firmadas | guardados, cuentas |

## Piezas listas para usar

| Necesidad | Pieza |
|---|---|
| Cuentas, login con Google, sesiones | hub (`register`, `login`, `loginWithGoogle`) |
| Encontrar jugadores, servidores, regiones | `worlds`, `HubSignaler`, hubs edge |
| Conexiones directas | `PeerLinks`, `RtcPeer`, `ManualSignaler`; STUN/TURN del hub (`hub.iceServers()`, [STUN y TURN](/es/guide/hub#conectar-jugadores-por-internet-stun-y-turn)) |
| Azar determinista, botín | `Rng`, `seedFrom`, `rollDrops`, loot sellado |
| Inventario, intercambios, mercado | `assets`, `offerTrade`, `sell` |
| Casas, bases, piezas de vehículos, mejoras | `setContents`, recibos `modify` |
| Productos con dinero real, membresías | tienda, derechos |
| Clasificaciones, amigos, gremios | endpoints sociales del hub |
| Chat, mensajes a amigos y gremios | `Chat` sobre `PeerLinks`, `sendMessage` ([Chat](/es/recipes/chat)) |
| Voz | `VoiceChat` ([Voz](/es/recipes/voice)) |
| Grupos | `createParty`, `findMatch(…, { party: true })` ([Emparejamiento](/es/recipes/matchmaking#grupos)) |
| 3D: altura, rotaciones, motores | `AOIGrid({ layerHeight })`, `InterpolationBuffer` con z, `lerpAngle` ([Juegos 3D](/es/guide/3d)) |
| Mundo compartido persistente, bloques | `sharedPut` / `sharedList`, `VoxelWorld` ([Un mundo compartido persistente](/es/recipes/shared-world)) |
| Emparejamiento | `findMatch` / `matchStatus` ([Emparejamiento](/es/recipes/matchmaking)) |
| Salas e invitaciones | `HubSignaler` con un código de sala, `invite` / `invites` ([Salas con amigos](/es/recipes/rooms)) |
| Jugar offline / en solitario | cadenas de intentos, escalera de modos |
| Inventario, equipo (anillos, dos manos), estados alterados, crafteo | `Inventory`, `equipFromInventory`, `EffectBook`, `craft` ([Jugabilidad](/es/recipes/gameplay)) |
| Roles de staff, mantenimiento, avisos, moderación, actualizaciones | rutas de administración del hub, `onStatus`, `needsUpdate` ([Gestionar el juego](/es/guide/operations)) |
| Misiones, eventos del mundo, consumibles, habilidades pasivas, tipos de daño | `QuestBook`, `EventCalendar`, `useItem`, `SkillBook`, `damageType` ([Objetos, efectos, crafteo, misiones y PvP](/es/recipes/gameplay)) |
| Ciudades seguras, zonas PvP, guerras de gremios, duelos | `canHarm` ([Zonas PvP](/es/recipes/gameplay#zonas-pvp)) |
| Disparos que aciertan lo que vio quien disparó | `History` (compensación de latencia) |
| Motores nativos | núcleo en Rust con bindings de C y C# |

Si te falta algo, las piezas son lo bastante pequeñas para combinarlas: la mayoría de las «funciones» de un juego online son una regla determinista (tu código) más un recibo (Mesh2Play).
