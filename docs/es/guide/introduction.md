---
description: "Qué es Mesh2Play y para qué sirve: una librería TypeScript para que varias personas compartan algo online en tiempo real, un juego, una experiencia o la app de un equipo, al coste de una web."
---
# Qué es Mesh2Play

**Mesh2Play es una librería TypeScript para que varias personas compartan algo online, en tiempo real.** Un juego, una sala virtual, el tablero de un equipo. Lo que pasa en vivo va directo de una persona a otra, y un servidor pequeño, el **hub**, guarda lo que debe durar.

<Drawing name="mesh" />

Eso es [Anchored Mesh](/es/guide/anchored-mesh): una malla de personas (*mesh*) y un ancla (*anchor*) que guarda lo que es suyo.

## Qué puedes hacer

| | Por ejemplo | Empieza aquí |
|---|---|---|
| **Juegos** | Carreras, tiros, cartas, cooperativos, un mundo abierto con miles | [Tu primer juego](/es/guide/quick-start) |
| **Experiencias online** | Una sala virtual, un concierto, un museo que se visita en grupo, una clase | [Tu primera experiencia online](/es/guide/virtual-room) |
| **Apps colaborativas** | Un tablero de tareas, una pizarra, una votación, un editor | [Tu primera app colaborativa](/es/guide/board) |

Funciona igual para las tres. Estas páginas dicen *jugador* por cualquiera que participe, también en una app.

## Qué te da

- **Nadie espera.** Cada persona ve al momento lo que hace. Si alguien tiene mala conexión, o se va, los demás siguen.
- **Cuesta lo que una web.** El hub es una carpeta que subes a un hosting PHP normal, o un programa Node. Lo que se mueve en las pantallas nunca pasa por él.
- **Hacer trampas sale poco a cuenta.** Lo que alguien gana cuenta solo si lo firman quienes lo vieron ([Proof-of-Play](/es/guide/proof-of-play)).
- **Lo de alrededor ya está hecho.** Cuentas, salas, invitaciones, amistades, chat, voz, partidas guardadas, objetos, intercambios, una tienda, un panel para tu equipo.

## Qué no es

- **No dibuja.** Usa lo que quieras: Canvas, Three.js, PixiJS, Phaser o HTML normal.
- **No es para una web de formularios y listas.** Si no hay nada en vivo, un framework web corriente lo hace mejor.

## Frente a las dos formas clásicas

| | Cliente-servidor clásico | Librería P2P clásica | Mesh2Play |
|---|---|---|---|
| Quién ejecuta el juego | Tus servidores | Un jugador (el anfitrión) | Cada jugador sus propias cosas; unos pocos llevan lo que comparten, comprobándose entre sí |
| Coste mensual para ~1.500 jugadores conectados | ~100–300 € (dedicado) a más de 1.000 € (nube grande, con tráfico) | Casi 0 € | ~5 € (un hub pequeño) |
| Latencia | Jugador → servidor → jugador | Directa entre jugadores | Directa entre jugadores de la misma zona |
| Trampas sobre el valor (oro, objetos, clasificación) | Difícil: decide el servidor | Fácil: decide el anfitrión | Difícil: varios firman cada recibo, hasta un límite; por encima, alguien que sortea el hub |
| Trampas en tiempo real (puntería, velocidad) | Lo más difícil de engañar | Fácil | Los pares validan entradas y detectan desincronizaciones; más débil que un servidor que decide cada disparo |
| El anfitrión se va o lo atacan | — (el servidor sigue) | La partida acaba o se congela | No hay anfitrión: el siguiente miembro de una cosa compartida toma el relevo en menos de un segundo, y la cosa no se para mientras en ninguna pantalla (0,2 s como mucho, [medido](/es/guide/committees#cuando-se-va-el-lider)) |
| Cuentas, amigos, gremios, chat, tienda | Se construyen o se compran aparte | No incluidos | Incluidos (dos hubs, una API) |
| Mundo persistente | Sí | No | Sí (guardados, datos compartidos, recibos) |
| IP de los jugadores | Oculta | Visible para todos | Solo la ven los jugadores cercanos; nadie ejecuta el juego para los demás; se rastrea al atacante. Oculta del todo solo con TURN |
| Miles en un mismo punto | Sí, con servidores grandes | No | Sí: cada jugador ejecuta sus propias cosas, el jefe lo llevan unos pocos y se sigue por árboles; 3.000 alrededor de un jefe medidos en simulación |
| Sin ningún servidor | No | Sí | Sí (sin conexión, o un código/QR entre dos jugadores) |
| Mantenimiento | Un equipo, 24/7 | Nada | Un servidor pequeño, o una Raspberry Pi |

## El coste, en una gráfica

<Shot src="/frames/costs-es.png" alt="Coste mensual para 1.500, 5.000 y 10.000 jugadores conectados: clásico en una nube grande, clásico en máquinas dedicadas y Mesh2Play">

**Qué ves:** el coste mensual estimado de mantener un juego online con 1.500, 5.000 y 10.000 jugadores conectados a la vez, de tres formas.

**Leyenda:** rojo, un servidor clásico en una nube grande (AWS, Google Cloud…); naranja, un servidor clásico en máquinas dedicadas alquiladas; verde, Mesh2Play, donde solo pagas el hub. La escala es logarítmica: cada línea es diez veces la de abajo.

**Fíjate en:** las barras verdes quedan una o dos órdenes de magnitud por debajo, porque la simulación y su tráfico van en los dispositivos de los jugadores.

</Shot>

Son estimaciones, no facturas: los supuestos (jugadores por servidor, precios tras las subidas de junio de 2026, tráfico por jugador) están en `examples/compare/costs.ts`, así que puedes cambiarlos y volver a dibujarla. La diferencia sale de dónde se hace el trabajo: un servidor clásico paga la simulación de cada jugador y el tráfico que les envía; aquí las dos cosas se quedan en los jugadores, y el hub guarda cuentas, partidas y economía.

## Dónde sigue ganando el cliente-servidor

- **Puntos únicos muy densos, más allá de unos tres mil.** Se midieron en simulación 1.000, 2.000 y 3.000 jugadores apiñados alrededor de un jefe: cada uno enviando entre 200 y 270 mensajes por segundo, y el líder del jefe recibiendo entre 80 y 155. Más en un mismo punto aún no se ha medido; un clúster de servidores grandes que oye a todos los jugadores sigue siendo la vía probada.
- **Que todos los jugadores conecten siempre.** Los jugadores que se conectan entre ellos necesitan un servidor STUN (gratis, lo reparte el hub) y, en las redes que no permiten conexión directa (entre ellas algunos routers de casa y operadoras móviles), un relevo: otros jugadores mediante [Weave](/es/guide/connection) o un TURN (su ancho de banda cuesta dinero). Con un servidor, todos se conectan a él y ya está ([STUN y TURN](/es/guide/turn#que-hace-cada-uno-y-como-ponerlo)).
- **Anticheat competitivo.** En un shooter clasificatorio, un servidor que decide cada disparo es más difícil de engañar que unos pares que se comprueban entre sí.
- **Un mundo que vive sin nadie conectado.** PNJ o una economía que siguen funcionando sin jugadores necesitan algo siempre encendido.
- **Demostrado a gran escala.** Los grandes juegos llevan años en producción, con equipos de operaciones y protección DDoS. Las cifras de Mesh2Play más allá de una máquina son estimaciones, y el protocolo aún no ha pasado una auditoría de seguridad independiente ([lo que sigue siendo difícil](/es/guide/scaling#lo-que-sigue-siendo-dificil)).

## Por dónde seguir

- Haz algo en quince minutos: [un juego](/es/guide/quick-start), [una sala virtual](/es/guide/virtual-room) o [un tablero](/es/guide/board).
- Mira cómo funciona por dentro, con dibujos: [Anchored Mesh](/es/guide/anchored-mesh).
- Busca lo que necesita tu idea: [Qué piezas uso para lo mío](/es/guide/game-types).

La API aún puede cambiar antes de la `1.0`; todo cambio que rompe algo está en el [changelog](https://github.com/serot-dev/mesh2play/blob/main/CHANGELOG.md).
