---
description: "Por qué Mesh2Play: juegos multijugador online al coste de una web, economías a prueba de trampas y todo lo que rodea al juego incluido, comparado con cliente-servidor, Nakama, Colyseus y Photon."
---
# Por qué Mesh2Play

Mesh2Play mezcla dos modelos. El juego se ejecuta entre los jugadores, como en P2P. Lo que tiene valor (cuentas, oro, objetos, progreso, clasificaciones) lo comprueba más de una máquina y lo guarda un servidor pequeño, como en cliente-servidor. Esta página explica qué se gana con eso y qué cuesta, sin promesas.

## En 30 segundos

- **Un juego online en cualquier hosting web de bajo coste.** Los jugadores ejecutan el juego entre ellos mediante [Anchored Mesh](/es/guide/anchored-mesh); un hub ancla pequeño (PHP en cualquier hosting web, o Node) guarda lo importante. Unos 1.000–1.500 jugadores conectados con un plan básico, miles con uno algo mayor.
- **Las trampas con el valor se detectan sin servidores propios.** Tribunales sorteados en privado firman lo que ganan los jugadores, una muestra se audita y el juego sin conexión se comprueba contra repeticiones, sin marcar nunca a un jugador honrado por borrar su navegador o jugar en dos dispositivos.
- **Todo lo que rodea al juego viene incluido.** Cuentas, personajes, amigos, gremios, grupos, chat, voz, emparejamiento, inventario, intercambios con custodia, casa de subastas con categorías, tienda con dinero real, clasificaciones y un mundo que perdura.
- **Cualquier género.** Concursos tipo Kahoot, cartas y juegos de mesa, carreras, lucha, deportes y shooters (rollback o compensación de latencia), cooperativos, supervivencia, construcción y crafteo, mundos de bloques, MMO con salas y mazmorras, y miles de jugadores alrededor de un jefe.
- **Fácil de mantener.** Una actualización en navegador es subir archivos: nadie descarga nada. El hub PHP se actualiza copiando archivos, sin reiniciar. Roles de staff (admin, GM, moderador, tester…), mantenimiento con mensaje y lista de acceso, avisos para todos, silencios, expulsiones, baneos temporales y un registro del staff vienen incluidos. Mira [Gestionar el juego](/es/guide/operations).
- **Nadie te lo puede apagar.** Licencia MIT, tu hosting, tu base de datos; una partida sigue en marcha aunque el hub caiga.

## En una tabla

| | Cliente-servidor clásico | Librería P2P clásica | Mesh2Play |
|---|---|---|---|
| Quién ejecuta el juego | Tus servidores | Un jugador (el anfitrión) | Los jugadores de cada zona, comprobándose entre sí |
| Coste mensual para ~1.500 jugadores conectados | ~100–300 € (dedicado) a más de 1.000 € (nube grande, con tráfico) | Casi 0 € | ~5 € (un hub pequeño) |
| Latencia | Jugador → servidor → jugador | Directa entre jugadores | Directa entre jugadores de la misma zona |
| Trampas sobre el valor (oro, objetos, clasificación) | Difícil: decide el servidor | Fácil: decide el anfitrión | Difícil: tribunales que firman recibos, auditorías al azar |
| Trampas en tiempo real (puntería, velocidad) | Lo más difícil de engañar | Fácil | Los pares validan entradas y detectan desincronizaciones; más débil que un servidor que decide cada disparo |
| El anfitrión se va o lo atacan | — (el servidor sigue) | La partida acaba o se congela | Un suplente toma el relevo en unos 0,5 s |
| Cuentas, amigos, gremios, chat, tienda | Se construyen o se compran aparte | No incluidos | Incluidos (dos hubs, una API) |
| Mundo persistente | Sí | No | Sí (guardados, datos compartidos, recibos) |
| IP de los jugadores | Oculta | Visible para todos | Solo la ve la zona; los anfitriones rotan; se rastrea al atacante. Oculta del todo solo con TURN |
| Miles en un mismo punto | Sí, con servidores grandes | No | Sí: un host por cada 60 jugadores del punto (fragmentos de multitud); 3.150 alrededor de un jefe medidos en simulación |
| Sin ningún servidor | No | Sí | Sí (sin conexión, o un código/QR entre dos jugadores) |
| Mantenimiento | Un equipo, 24/7 | Nada | Un servidor pequeño, o una Raspberry Pi |

## El coste, en una gráfica

<Shot src="/frames/costs-es.png" alt="Coste mensual para 1.500, 5.000 y 10.000 jugadores conectados: clásico en una nube grande, clásico en máquinas dedicadas y Mesh2Play">

**Qué ves:** el coste mensual estimado de mantener un juego online con 1.500, 5.000 y 10.000 jugadores conectados a la vez, de tres formas.

**Leyenda:** rojo, un servidor clásico en una nube grande (AWS, Google Cloud…); naranja, un servidor clásico en máquinas dedicadas alquiladas; verde, Mesh2Play, donde solo pagas el hub. La escala es logarítmica: cada línea es diez veces la de abajo.

**Fíjate en:** las barras verdes quedan una o dos órdenes de magnitud por debajo, porque la simulación y su tráfico van en los dispositivos de los jugadores.

</Shot>

Son estimaciones, no facturas: los supuestos (jugadores por servidor, precios tras las subidas de junio de 2026, tráfico por jugador) están en `examples/compare/costs.ts`, así que puedes cambiarlos y volver a dibujarla. La diferencia sale de dónde se hace el trabajo: un servidor clásico paga la simulación de cada jugador y el tráfico que les envía; aquí las dos cosas se quedan en los jugadores, y el hub guarda cuentas, partidas y economía.

## Puntuación

Cinco puntos es lo mejor de los tres. Es nuestra valoración, explicada en las secciones de abajo.

| | Cliente-servidor clásico | Librería P2P clásica | Mesh2Play |
|---|---|---|---|
| Coste | ●○○○○ | ●●●●● | ●●●●● |
| Latencia entre jugadores cercanos | ●●●○○ | ●●●●● | ●●●●● |
| Trampas con oro, objetos, clasificaciones | ●●●●● | ●○○○○ | ●●●●○ |
| Trampas en tiempo real (puntería, velocidad) | ●●●●● | ●○○○○ | ●●●○○ |
| Falla el anfitrión o el servidor | ●●●●○ | ●○○○○ | ●●●●○ |
| Miles en un mismo punto | ●●●●● | ●○○○○ | ●●●●○ |
| Cuentas, social, tienda y economía incluidos | ●●●○○ | ●○○○○ | ●●●●● |
| IP de los jugadores | ●●●●● | ●○○○○ | ●●●○○ (●●●●● con TURN) |
| Trabajo para mantenerlo | ●●○○○ | ●●●●● | ●●●●○ |
| Demostrado a gran escala | ●●●●● | ●●●○○ | ●●○○○ |

Donde pierde, pierde por uno o dos puntos; donde gana, gana por mucho (en coste, dos órdenes de magnitud).

## Frente al cliente-servidor y las herramientas que probablemente estés comparando

Lo que trae cada una de serie, según publican sus autores (noviembre de 2026). "—" significa que lo construyes tú o añades otro producto. Frente al cliente-servidor clásico, Mesh2Play solo cede el último escalón del anticheat en tiempo real (un servidor que decide cada disparo) y gana en coste, operación, juego sin conexión y en lo que trae incluido.

| | Mesh2Play | Cliente-servidor clásico | Nakama (+ Hiro) | Colyseus | Photon Fusion / Quantum | PlayFab | SpacetimeDB | Trystero |
|---|---|---|---|---|---|---|---|---|
| Qué es | librería de juego P2P + hub pequeño | tus propios servidores dedicados | servidor de backend de juegos | servidor de salas con autoridad | netcode alojado | servicios de backend alojados | base de datos que ejecuta tu lógica de servidor | salas WebRTC sin servidor |
| Licencia | MIT | lo que construyas o compres | Apache 2.0 (Hiro: licencia de pago) | MIT | propietaria | propietaria | licencia propia, alojado o propio | MIT |
| Funciona en un hosting PHP de 5 € o una Raspberry Pi | sí | — | — | — | — (su nube) | — (su nube) | — | sin servidor |
| Quién ejecuta el juego | los jugadores, comprobados por tribunales | tus servidores | tu servidor | tu servidor | su nube | — (sin netcode) | la base de datos | los jugadores, sin comprobar |
| Netcode con rollback | sí (`Netplay`) | lo construyes tú | — | — | sí (Quantum) | — | — | — |
| Anticheat sin servidores propios | tribunales, recibos firmados, auditorías | — (el anticheat más fuerte, pero necesita los servidores) | — | — | — | — | — | — |
| Cuentas, amigos, gremios, grupos, chat | sí | construido o comprado aparte | sí | — | chat como producto aparte | sí | — | — |
| Inventario, intercambios con custodia, subastas, mercados por zona, reglas de moneda premium | sí | construido o comprado aparte | con Hiro | — | — | inventario, catálogo y tiendas | — | — |
| Roles de staff, modo mantenimiento, avisos, baneos temporales | sí | construido aparte | algunos (consola de administración) | — | — | algunos (Game Manager) | — | — |
| Tienda con categorías y filtros | sí | construido o comprado aparte | con Hiro | — | — | sí (búsqueda en catálogo) | — | — |
| Juego sin conexión con detección de repeticiones | sí | — (casi nunca sin conexión) | — | — | — | — | — | — |
| Miles en un mismo punto | fragmentos de multitud (simulado) | sí, con servidores grandes | tus servidores | tus servidores | su nube | — | la base de datos | — |
| Lo que cuestan 1.000–2.000 jugadores conectados | ~5–20 € al mes | ~100–300 € (dedicado) a más de 1.000 € (nube) al mes | tus servidores | tus servidores | 250–500 $ al mes | según uso | según uso | 0 € (sin servicios) |

### Nadie te lo puede apagar

En 2026 cerraron dos proveedores de servidores de juego con semanas de diferencia: Unity dejó de operar el alojamiento Multiplay el 31 de marzo, y Hathora cerró su alojamiento de juegos el 5 de mayo tras ser comprada por una empresa de IA; al menos un juego publicado, Stormgate, perdió sus modos en línea. En Mesh2Play no hay ningún servicio nuestro en medio: la librería es MIT, el hub es tu servidor PHP o Node en cualquier hosting, y una partida en marcha sigue aunque el hub caiga. Si cambias de hosting, copias una carpeta y una base de datos.

### Dónde van por delante los demás

- **SDK para motores y consolas.** Nakama y Photon tienen plugins maduros para Unity, Unreal y Godot y soporte de consolas; el núcleo nativo de Mesh2Play es más joven.
- **Herramientas de LiveOps.** Hiro, Satori y PlayFab traen paneles, pruebas A/B, personalización y eventos programados; Mesh2Play tiene una API de administración, no una consola.
- **Tiempo en producción.** Ellos mueven juegos con millones de jugadores; las cifras de gran escala de Mesh2Play están medidas en una máquina o simuladas.

## Tu juego, tus mecánicas

Mesh2Play no decide qué es tu juego. Cada paquete funciona por separado, así que coges solo lo que necesitas, y las mecánicas nuevas son tu código más piezas que ya existen, nunca un fork.

| Tú escribes | Mesh2Play hace |
|---|---|
| Las reglas: movimiento, combate, hechizos, recetas de crafteo, IA, misiones | Las ejecuta al mismo paso en cada máquina, oculta la latencia, retrocede y vuelve a simular |
| Qué se puede ganar e intercambiar (las reglas de tu tribunal) | Sortea jueces, firma recibos, audita, lleva el libro contable |
| Tus objetos, sus `attrs`, tu catálogo | Inventario, custodia, mercado, tienda, sin gastar dos veces lo mismo |
| Tus rutas y hooks propios, si los necesitas | Cuentas, sesiones, límites, salas, emparejamiento, chat, voz |

Escribir el juego es casi como escribirlo sin conexión: un `step(state, inputs)` determinista y una función de dibujo. Cambiar un comportamiento incluido es pasar tu propia función u opción (reglas, puntuación, límites, transportes, almacenes), no editar la librería. Todos los puntos de extensión están en [Añadir mecánicas nuevas](/es/guide/extending).

## Dónde gana al cliente-servidor

- **Coste.** Un servidor clásico paga la simulación de cada jugador, normalmente su mayor factura, y el tráfico que les envía. Aquí las dos cosas se reparten entre los jugadores; el hub solo los presenta y guarda lo importante. Mira [Escalado](/es/guide/scaling).
- **Latencia en la misma zona.** Los jugadores cercanos hablan directamente, sin ir a un centro de datos lejano.
- **Sin un punto único de fallo para jugar.** Si el hub cae, las partidas que ya están en marcha siguen; un anfitrión que cae se sustituye en medio segundo.
- **Todo lo que rodea al juego ya está.** Cuentas, personajes, amigos, gremios, grupos, chat, emparejamiento, tienda, una economía que no se puede falsear y un mundo que perdura: un estudio pequeño no tiene que construirlos ni alquilarlos.

## Dónde sigue ganando el cliente-servidor

- **Mundos únicos muy densos, más allá de unos miles.** Los fragmentos de multitud dan a un punto un host por cada 60 jugadores: con 3.150 alrededor de un jefe, cada host se queda por debajo de una subida doméstica (simulado, con tamaños de paquete reales). Cada host sigue oyendo a toda la multitud, así que a partir de unos 4.000 en un mismo punto un clúster clásico de servidores grandes (estilo EVE Online) sigue por delante.

<Shot src="/frames/crowd-chart.png" alt="Subida del host más cargado mientras 3.150 jugadores se reúnen alrededor de un jefe y se van">

**Qué ves:** 90 segundos de un evento simulado: los jugadores se reúnen alrededor de un jefe (hasta 3.150) y después se van.

**Leyenda:** área azul, jugadores en la zona; rojo, lo que tendría que subir un solo host que atendiera a toda la multitud (se sale del gráfico, hasta 8 MB/s); verde, el host más cargado con *crowd shards*; gris discontinuo, la subida de una conexión doméstica típica (4 Mbit/s).

**Fíjate en:** la línea verde nunca cruza la discontinua: la conexión de ningún jugador se satura, ni en el pico.

</Shot>
- **Que todos los jugadores conecten siempre.** Los jugadores que se conectan entre ellos necesitan un servidor STUN (gratis, lo reparte el hub) y, en las redes que no permiten conexión directa (entre ellas algunos routers de casa y operadoras móviles), un relevo: un vecino en la red de jugadores, otros jugadores mediante [Weave Relays](/es/guide/weave) (en construcción) o un TURN (su ancho de banda cuesta dinero). Con un servidor, todos se conectan a él y ya está ([STUN y TURN](/es/guide/hub#conectar-jugadores-por-internet-stun-y-turn)).
- **Anticheat competitivo.** En un shooter clasificatorio, un servidor que decide cada disparo es más difícil de engañar que unos pares que se comprueban entre sí.
- **Un mundo que vive sin nadie conectado.** PNJ o una economía que siguen funcionando sin jugadores necesitan algo siempre encendido.
- **Demostrado a gran escala.** Los grandes juegos llevan años en producción, con equipos de operaciones y protección DDoS. Las cifras de Mesh2Play más allá de una máquina son estimaciones, y el protocolo aún no ha pasado una auditoría de seguridad independiente ([lo que sigue siendo difícil](/es/guide/scaling#lo-que-sigue-siendo-dificil)).

## Qué añade a otras librerías P2P

La mayoría de librerías P2P resuelven una pieza: conectar dos navegadores (envoltorios de WebRTC), o mantener una partida sincronizada (netcode con rollback). Mesh2Play añade:

- **Confianza sin servidor:** tribunales sorteados en privado (VRF), recibos firmados, auditorías, disputas. El valor sale de los recibos, nunca de la palabra de un jugador.
- **Mundos, no solo partidas:** sectores que se pasan a los jugadores en las fronteras, área de interés, 3D y vóxeles.
- **Relevo del anfitrión** en unos 0,5 s, y resincronización de una pantalla que se ha desviado.
- **Protección de las direcciones de los anfitriones sin coste:** pocos las conocen, los anfitriones rotan, se rastrea al atacante ([Seguridad](/es/guide/security#las-ip-de-los-jugadores-sin-coste)).
- **Un hub que guarda el resto:** cuentas, personajes, social, chat, emparejamiento, tienda y economía. La misma API en Node y PHP, idéntica gracias a una suite de conformidad y pruebas diferenciales.

## Qué puedes construir

| Tipo | Ejemplos | Empieza por |
|---|---|---|
| MMO RPG | Un mundo persistente con misiones, botín y gremios | [Sectores](/es/guide/sectors), [Economía](/es/recipes/economy), [Personajes](/es/recipes/characters), [Monturas, mascotas y habilidades](/es/recipes/companions), [Objetos, efectos, crafteo, misiones y PvP](/es/recipes/gameplay) |
| Juegos casuales con salas | Juegos de fiesta, cartas, juegos de mesa con amigos | [Salas con amigos](/es/recipes/rooms) |
| MMO con salas | Un mundo abierto más mazmorras instanciadas, arenas y partidas, una economía para todo | [Sectores](/es/guide/sectors), [Salas con amigos](/es/recipes/rooms), [Emparejamiento](/es/recipes/matchmaking) |
| Shooters | Partidas FPS / TPS, battle royale | [Online como en local](/es/recipes/netplay), [compensación de latencia](/es/guide/latency#compensacion-de-latencia-shooters) |
| Partidas competitivas | Lucha, carreras, deportes, arena | [Online como en local](/es/recipes/netplay), [Emparejamiento](/es/recipes/matchmaking) |
| Concursos y juegos de fiesta | Trivial al estilo Kahoot, juegos de dibujo | [Salas con amigos](/es/recipes/rooms), [Chat](/es/recipes/chat) |
| Cooperativo, supervivencia y crafteo | Bandas, mazmorras, construcción al estilo Minecraft, crafteo con [`transact`](/es/guide/extending) | [Un mundo compartido persistente](/es/recipes/shared-world), [3D](/es/guide/3d) |
| Plataformas con mundos | Varios mundos o servidores para elegir | [Mundos y selector](/es/recipes/worlds) |
| Más allá de los juegos | Pizarras compartidas, eventos virtuales, simulaciones en clase, cualquier cosa que editan varias personas a la vez | [Red en malla](/es/guide/mesh-network), [Voz](/es/recipes/voice) |

¿No sabes qué piezas necesitas? Mira [Qué piezas para cada juego](/es/guide/game-types).
