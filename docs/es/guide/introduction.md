---
description: "Qué es Mesh2Play: una librería modular en TypeScript para desarrollar juegos multijugador y experiencias online en tiempo real."
---
# Introducción

**Mesh2Play** es una librería para desarrollar juegos y experiencias online donde mucha gente interactúa en tiempo real: RPG de acción y MMO, shooters, juegos de carreras y deportes, arenas competitivas y también apps que no son juegos, como pizarras colaborativas o simulaciones en directo. Funciona en el navegador, en móviles, en servidores Node y en entornos edge, y está construida sobre [Anchored Mesh](/es/guide/anchored-mesh): los jugadores juegan mediante P2P verificado, Proof-of-Play hace inútil hacer trampas, [Weave](/es/guide/weave) hace que los jugadores lleven a los que no pueden conectarse directamente y un hub ancla mínimo guarda lo que debe perdurar.

Mesh2Play **no es un motor gráfico**. Se encarga de las partes difíciles e invisibles (simulación, reglas, red, latencia, seguridad, cuentas y verificación) y deja el dibujado a lo que prefieras (Phaser, PixiJS, Three.js, Canvas, una interfaz DOM…). [`mesh2play`](/es/packages/mesh2play#en-la-pantalla) trae los controles y el suavizado que necesita cualquier pantalla, sea cual sea el motor.

[Cómo funciona](/es/guide/how-it-works) recorre cada sistema, uno a uno: quién se conecta con quién, las cosas propias y compartidas, los comités con su líder y su suplente, los árboles que llevan a una multitud y lo que hace el hub.

## Paquetes

**Lo que instalas.** A la mayoría de los juegos les basta con `mesh2play`, el hub, y `game` si quieren sus reglas y objetos.

| Paquete | Qué hace |
|---|---|
| [`mesh2play`](/es/packages/mesh2play) | La única puerta de entrada: `joinWorld`, salas y el mundo abierto, cosas que llevan unos pocos, árboles que siguen muchos; la sesión, los guardados y los controles del jugador |
| [`@mesh2play/hub`](/es/packages/hub) | El servidor mínimo: API HTTP, cliente tipado, hub de referencia y suite de conformidad; cuentas, economía, moderación, la página del staff. En un hosting compartido, sube en su lugar su edición PHP (`hub-php/`) |
| [`@mesh2play/game`](/es/packages/game) | Opcional, sin red dentro: reglas (objetos, inventario, combate, botín, habilidades, misiones), mapas, caminos, vóxeles, física en punto fijo, entidades y sistemas |
| [`@mesh2play/anchor`](/es/packages/anchor) | Opcional: un servidor tuyo que siempre está en la malla de los jugadores, para presentarlos antes y hacer de puente entre los que no pueden conectarse |

**Lo que lleva dentro.** `mesh2play` es la librería completa: trae estos cuatro y los pone a trabajar, así que no hace falta conocerlos para usarla. Cada uno se puede usar también por separado, para construir otra cosa con él, y un juego solo lleva lo que importa.

| Paquete | Qué hace |
|---|---|
| [`@mesh2play/verified`](/es/packages/verified) | Verified P2P: cada jugador ejecuta lo que controla (`own`, `presence`), comités para las cosas compartidas, totales contados una vez; rollback para juegos de uno contra uno |
| [`@mesh2play/weave`](/es/packages/weave) | La red de los jugadores: enlaces y caminos a través de otros, quién está cerca, árboles, señalización, chat, voz, una red simulada; WebRTC, WebSocket y WebTransport |
| [`@mesh2play/proof`](/es/packages/proof) | Proof-of-Play: firmas, recibos, sorteos privados, votos, auditorías, pruebas de Merkle, reputación |
| [`@mesh2play/core`](/es/packages/core) | Azar con semilla, matemáticas deterministas, bucle de paso fijo, eventos tipados, hash de estado |

## Principios

1. **Cada uno manda en lo suyo, y nadie en lo que gana.** Un jugador ejecuta lo que controla y lo ve al instante; lo que vale algo lo deciden varios que se comprueban entre sí, y lo guarda el hub. Con un servidor propio, el cliente envía *intenciones* («quiero ir al norte»), nunca resultados («tengo 1000 de oro»).
2. **Determinismo.** Mismo estado + mismas entradas = mismo resultado en cualquier máquina. Es lo que hace posibles el rollback, las repeticiones, las auditorías y la simulación por jugadores. Ver [Determinismo](/es/guide/determinism).
3. **Datos antes que código.** Objetos, monstruos, tablas de botín y habilidades son datos validados: añadir contenido no requiere programar.
4. **Todo o nada.** Las operaciones que mueven valor nunca se quedan a medias, así que no se pueden duplicar ni perder objetos.
5. **Piezas pequeñas y sustituibles.** Cada módulo hace una cosa y se comunica mediante interfaces simples.

## Comparación

Frente a cliente-servidor y otras librerías P2P, con costes y límites: [Por qué Mesh2Play](/es/guide/why).

- **Photon Quantum** popularizó la predicción/rollback determinista para partidas en Unity. `@mesh2play/verified` lleva el mismo modelo a la web y a TypeScript, y lo combina con un mundo abierto sin salas.
- **Croquet/Multisynq** replica computación determinista mediante reflectores sin estado. Mesh2Play no necesita ningún reflector en marcha, y añade economía, verificación contra las trampas y reglas de juego.
- **SpacetimeDB** une base de datos y servidor para MMOs como BitCraft. Mesh2Play es una librería, no una plataforma: los jugadores ejecutan el juego, con tu propio alojamiento y base de datos.
- **Colyseus / Nakama** son servidores autoritativos clásicos. Mesh2Play cubre ese modelo y añade rollback, transportes UDP y Proof-of-Play.

## Estado

La API aún puede cambiar antes de la `1.0`; cada cambio incompatible está en el [registro de cambios](https://github.com/serot-dev/mesh2play/blob/main/CHANGELOG.md) (en inglés).
