---
description: "Qué es Mesh2Play: una librería modular en TypeScript para desarrollar juegos multijugador y experiencias online en tiempo real."
---
# Introducción

**Mesh2Play** es una librería para desarrollar juegos y experiencias online donde mucha gente interactúa en tiempo real: RPG de acción y MMO, shooters, juegos de carreras y deportes, arenas competitivas y también apps que no son juegos, como pizarras colaborativas o simulaciones en directo. Funciona en el navegador, en móviles, en servidores Node y en entornos edge, y está construida sobre [Anchored Mesh](/es/guide/anchored-mesh): los jugadores juegan mediante P2P verificado, Proof-of-Play hace inútil hacer trampas, [Weave](/es/guide/weave) hace que los jugadores lleven a los que no pueden conectarse directamente y un hub ancla mínimo guarda lo que debe perdurar.

Mesh2Play **no es un motor gráfico**. Se encarga de las partes difíciles e invisibles (simulación, reglas, red, latencia, seguridad, cuentas y verificación) y deja el dibujado a lo que prefieras (Phaser, PixiJS, Three.js, Canvas, una interfaz DOM…). `@mesh2play/client` te da las piezas que todo cliente necesita, sin atarte a un motor.

[Cómo funciona](/es/guide/how-it-works) recorre cada sistema, uno a uno: quién se conecta con quién, las cosas propias y compartidas, los comités con su líder y su suplente, los árboles que llevan a una multitud y lo que hace el hub.

## Paquetes

| Paquete | Qué hace |
|---|---|
| [`@mesh2play/core`](/es/packages/core) | Azar con semilla, matemáticas enteras, bucle de paso fijo, eventos tipados, hash de estado |
| [`@mesh2play/ecs`](/es/packages/ecs) | Entidades–componentes–sistemas deterministas y serializables |
| [`@mesh2play/world`](/es/packages/world) | Mapas de casillas, generación de terreno, área de interés, caminos, vóxeles, física en punto fijo |
| [`@mesh2play/rules`](/es/packages/rules) | Atributos, contenido validado, inventario, equipo, combate, botín, habilidades, efectos, niveles |
| [`@mesh2play/sync`](/es/packages/sync) | Predicción/rollback, relay de entradas, reconciliación, replicación por deltas |
| [`@mesh2play/net`](/es/packages/net) | WebSocket, WebTransport (UDP), WebRTC (P2P), memoria; rutas validadas; tickets |
| [`@mesh2play/trust`](/es/packages/trust) | Proof-of-Play: firmas, sorteo VRF, checkpoints, pruebas Merkle, tribunales, auditorías, disputas, fianzas |
| [`@mesh2play/auth`](/es/packages/auth) | Login con email/contraseña y Google, sesiones, freno de intentos, cookies/CSRF |
| [`@mesh2play/client`](/es/packages/client) | Proyección isométrica, joystick táctil, teclado, interpolación, idiomas |

Cada paquete se publica por separado y solo depende de `@mesh2play/core` cuando lo necesita. Usa uno o todos.

## Principios

1. **Manda la autoridad.** El cliente envía *intenciones* («quiero ir al norte»), nunca resultados («tengo 1000 de oro»). La autoridad es tu servidor o, en modo Mesh, un tribunal de nodos que se vigilan entre sí.
2. **Determinismo.** Mismo estado + mismas entradas = mismo resultado en cualquier máquina. Es lo que hace posibles el rollback, las repeticiones, las auditorías y la simulación por jugadores. Ver [Determinismo](/es/guide/determinism).
3. **Datos antes que código.** Objetos, monstruos, tablas de botín y habilidades son datos validados: añadir contenido no requiere programar.
4. **Todo o nada.** Las operaciones que mueven valor nunca se quedan a medias, así que no se pueden duplicar ni perder objetos.
5. **Piezas pequeñas y sustituibles.** Cada módulo hace una cosa y se comunica mediante interfaces simples.

## Comparación

Frente a cliente-servidor y otras librerías P2P, con costes y límites: [Por qué Mesh2Play](/es/guide/why).


- **Photon Quantum** popularizó la predicción/rollback determinista para partidas en Unity. `@mesh2play/sync` lleva el mismo modelo a la web y a TypeScript, y lo combina con sectores de MMO.
- **Croquet/Multisynq** replica computación determinista mediante reflectores sin estado. Mesh2Play añade mundos divididos, autoridad, verificación anti-trampas y reglas de rol.
- **SpacetimeDB** une base de datos y servidor para MMOs como BitCraft. Mesh2Play es una librería, no una plataforma: trae tu propia base de datos y alojamiento, o usa modo Mesh.
- **Colyseus / Nakama** son servidores autoritativos clásicos. Mesh2Play cubre ese modelo y añade rollback, transportes UDP y Proof-of-Play.

## Estado

Versión `0.3`. La API aún puede cambiar antes de la `1.0`; cada cambio incompatible se anota en el `CHANGELOG`.
