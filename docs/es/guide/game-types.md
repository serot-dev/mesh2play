---
description: "Qué piezas de Mesh2Play usar para cada tipo de juego: lucha, carreras, deportes, shooters, battle royale, ARPG, MMO, supervivencia, cartas, juegos de mesa, preguntas y apps colaborativas."
---
# Qué piezas para cada juego

`joinWorld` junta a los jugadores; lo que es cada cosa (`own`, `shared`, `turns`, `presence`) dice quién la ejecuta y cómo se comprueba. Lo que no usas no entra en tu bundle.

| Juego o app | Qué lo mueve | Qué se comprueba | Alrededor |
|---|---|---|---|
| Lucha, fiesta (2–8 jugadores) | [`lockstep`](/es/recipes/netplay) en una sala: cada pantalla ejecuta la partida entera | Cada jugador controla solo sus entradas; las pantallas comparan su estado | Clasificaciones, tienda |
| Carreras (karts, coches, motos) | `own` para cada corredor, en una sala; lo que comparte la pista (cajas, un atajo) como `shared`. Hasta 8, también `lockstep` | Los empujones y objetos los juzga quien los recibe, como lo vio el otro; los karts, con `checkLoadout` | [Emparejamiento](/es/recipes/matchmaking), tiempos por vuelta (`lowerIsBetter`), piezas como objetos ([un juego de karts](/es/recipes/gameplay#ejemplo-un-juego-de-karts)), [Carrera de plataformas](/es/games/platform-race) |
| Deportes (fútbol, baloncesto, de 5c5 a 11c11) | `own` para cada jugador; la pelota como `shared`, dirigida por quien la lleva (`lead`) | El comité de la pelota | Grupos, emparejamiento por nivel, temporadas, cosméticos |
| Cartas, juegos de mesa, táctica por turnos | [`turns`](/es/guide/turns); la mano en una cosa `own` con `visibleTo` | Cada jugada, con tus reglas, en varias pantallas | Ranking, tienda, cosméticos |
| Concursos y trivial (uno pregunta, muchos contestan) | [`turns`](/es/guide/turns) con el turno de todos a la vez, y `ctx.spent` para quien fue rápido | Cada respuesta una vez, en el tiempo de su pregunta | [Códigos de sala e invitaciones](/es/recipes/rooms), chat, clasificaciones, [voz](/es/recipes/voice) |
| Shooters (2–16 por partida) | `own` en una sala; los disparos con `affect`, juzgados donde estaba el objetivo cuando lo vio quien disparó | Las reglas del objetivo, [justas para los dos](/es/guide/open-world#disparos-justos-para-los-dos) | Emparejamiento, grupos, equipamiento como objetos, pase de batalla |
| Battle royale, arenas de hasta 100 | Una sala de hasta 100 plazas, jugada por áreas; la tormenta como `shared` con `crowd` ([partidas grandes](/es/guide/big-matches)) | Lo mismo, y comités para lo compartido | Tienda, pase de batalla (derechos), emparejamiento |
| ARPG, MMO | [El mundo abierto](/es/guide/open-world): `own` para cada héroe; jefes, puertas y cofres como `shared`, y un boss de mundo [que sigue una multitud](/es/guide/open-world#la-sigue-una-multitud-un-boss-de-mundo) | Comités, testigos para lo que da algo de valor, recibos | Economía completa, drops, gremios, mundos |
| MMO con mazmorras, arenas y partidas | El mundo abierto, y cada instancia una [sala](/es/recipes/rooms) sobre los mismos enlaces | Lo mismo en los dos | Una cuenta, un inventario y un libro de cuentas para todo |
| Supervivencia, construcción, granjas | El mundo abierto; lo construido como `shared` con `sleep` | Comités y recibos | [Composición](/es/recipes/composition), mercado, casas y bases |
| Mundos de bloques | El mundo abierto sobre el plano del suelo; cada trozo cercano a los jugadores como `shared` | El comité de cada trozo | `VoxelWorld` + [datos compartidos](/es/recipes/shared-world), parcelas, chat, voz |
| Sesiones de mundo abierto (vehículos, ciudades) | El mundo abierto, con una `sight` mayor para vehículos rápidos | Comités, recibos | Emparejamiento, grupos, propiedades en datos compartidos, tienda |
| Cooperativo (2–8 jugadores) | Una sala: `own` para cada héroe, los enemigos como `shared` | Comités; recibos para el botín con valor | Guardados, grupos, voz |
| Estrategia en tiempo real | [`lockstep`](/es/recipes/netplay#estrategia-solo-viajan-las-ordenes) solo con órdenes | Las pantallas comparan su estado | Emparejamiento, clasificaciones |
| Idle, asíncronos | Nada en tiempo real | Recibos que comprueba el hub, cadenas de intentos | Libro de cuentas, tienda, clasificaciones |
| Tableros, votaciones, reuniones, pizarras | [`shared`, `turns` y `presence`](/es/recipes/board) | Cada cambio, con tus reglas | Cuentas, guardados, voz |

## Piezas listas para usar

| Necesidad | Pieza |
|---|---|
| Cuentas, login con Google, sesiones | hub (`register`, `login`, `loginWithGoogle`) |
| Encontrar jugadores, servidores, regiones | `world.rooms`, `worlds`, hubs edge |
| Conexiones directas | `joinWorld`; por separado, `PeerLinks`, `ManualSignaler`; STUN/TURN del hub ( [STUN y TURN](/es/guide/hub#conectar-jugadores-por-internet-stun-y-turn)) |
| Azar determinista, botín | `Rng`, `seedFrom`, `rollDrops`, loot sellado |
| Inventario, intercambios, mercado | `assets`, `offerTrade`, `sell` |
| Casas, bases, piezas de vehículos, mejoras | `setContents`, recibos `modify` |
| Productos con dinero real, membresías | tienda, derechos |
| Clasificaciones, amigos, gremios | endpoints sociales del hub |
| Chat, mensajes a amigos y gremios | `Chat`, `sendMessage` ([Chat](/es/recipes/chat)) |
| Voz | `VoiceChat` ([Voz](/es/recipes/voice)) |
| Grupos | `createParty`, `rooms.match({ …, party: true })` ([Emparejamiento](/es/recipes/matchmaking#grupos)) |
| 3D: altura, rotaciones, motores | `AOIGrid({ layerHeight })`, `InterpolationBuffer` con z, `lerpAngle` ([Juegos 3D](/es/guide/3d)) |
| Mundo compartido persistente, bloques | `sharedPut` / `sharedList`, `VoxelWorld` ([Un mundo compartido persistente](/es/recipes/shared-world)) |
| Emparejamiento | `world.rooms.match` ([Emparejamiento](/es/recipes/matchmaking)) |
| Salas e invitaciones | `world.rooms`, `invite` / `invites` ([Salas con amigos](/es/recipes/rooms)) |
| Jugar offline / en solitario | cadenas de intentos, loot sellado ([Pocos jugadores, solo y offline](/es/guide/offline)) |
| Inventario, equipo (anillos, dos manos), estados alterados, crafteo | `Inventory`, `equipFromInventory`, `EffectBook`, `craft` ([Jugabilidad](/es/recipes/gameplay)) |
| Roles de staff, mantenimiento, avisos, moderación, actualizaciones | la página del staff (`/admin`), `world.published`, `world.on('status')`, `needsUpdate` ([Gestionar el juego](/es/guide/operations)) |
| Misiones, eventos del mundo, consumibles, habilidades pasivas, tipos de daño | `QuestBook`, `EventCalendar`, `useItem`, `SkillBook`, `damageType` ([Objetos, efectos, crafteo, misiones y PvP](/es/recipes/gameplay)) |
| Ciudades seguras, zonas PvP, guerras de gremios, duelos | `canHarm` ([Zonas PvP](/es/recipes/gameplay#zonas-pvp)) |
| Disparos que aciertan lo que vio quien disparó | `affect` con `ctx.at(action.seen)`; en un servidor tuyo, `History` |
| Motores nativos | núcleo en Rust con bindings de C y C# |

Si te falta algo, las piezas son lo bastante pequeñas para combinarlas: la mayoría de las «funciones» de un juego online son una regla determinista (tu código) más un recibo (Mesh2Play).
