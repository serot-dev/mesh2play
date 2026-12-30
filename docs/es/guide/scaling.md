# Escalar a millones

Una mirada crítica a los límites de Mesh2Play, con números medidos en lugar de promesas. Resumen: **miles de jugadores simultáneos en un hosting barato está medido; un millón de jugadores simultáneos necesita unos veinte servidores pequeños y un clúster de base de datos**. La librería no cambia; cambia el despliegue.

## Cuántos jugadores

| Dónde | Cuántos | Qué lo marca |
|---|---|---|
| Una sala en la que todos se enlazan con todos | hasta 16 | Cada jugador envía su estado a todos los demás |
| Una sala mayor (un battle royale), por áreas | el `max` de su tipo, hasta 10.000 | Los `roomTypes` del hub; apiñados, como la fila siguiente |
| Un mismo sitio, todos apiñados | 1.000 medidos (en simulación) | Los aparatos de los propios jugadores: más hubs no cambian nada aquí |
| Un mundo abierto | 1.000 de serie, unos miles con `roomLimits` | Su sala vive en un solo hub o edge |
| Todo el juego, un hub | ~200 en salas o ~3.000 en mundos abiertos en un hosting PHP compartido; ~10.000 en un hub o edge de Node pequeño | [Lo que cada jugador le pide al hub](/es/guide/hub#en-un-hosting-de-5-€-o-una-raspberry-pi) |
| Todo el juego, más servidores | un millón con el plan de más abajo (calculado, no medido) | Edges uno al lado de otro, servidores PHP sobre una misma base de datos, y jugadores repartidos en salas y [mundos](/es/recipes/worlds) |

Más servidores PHP sobre la misma base de datos, o más edges, dejan jugar a más gente a la vez. (`joinWorld` señaliza por el hub ancla; los edges se quedan con la señalización de los clientes que abren sus propias salas con [`pickEdge`](/es/guide/hub#edge-hubs-senalizacion-cerca-de-los-jugadores), y el plan de más abajo cuenta con ellos.) Dos hubs ancla con una base de datos cada uno son dos juegos separados: no comparten cuentas, amigos ni clasificaciones.

## A dónde va la carga

| Trabajo | Quién lo paga | Cómo escala |
|---|---|---|
| Simulación en tiempo real (movimiento, combate, IA) | Cada jugador, sus propias cosas; un comité de unos pocos para cada cosa compartida | Crece **con** los jugadores: cada uno paga lo suyo |
| Tráfico de juego (entradas, deltas) | De jugador a jugador (WebRTC) | Por jugador, con los que tiene cerca: independiente del total |
| Algo que siguen muchos (un jefe, un marcador) | Dos árboles desde su raíz | Unos pocos mensajes por jugador, decenas por segundo en la raíz |
| Señalización (sondeos, conexiones) | Edge hubs, por región | Sin estado; añade edges según creces |
| Cuentas, guardados, recibos | Hub ancla + base de datos | PHP sin estado tras un balanceador; recibos agregados |
| Assets (sprites, audio, mapas) | CDN | Direccionados por contenido, caché para siempre |

## Números medidos

**Jugadores.** En una aglomeración cada jugador se enlaza con 40 a 50 más y envía unos 200 mensajes por segundo, igual con 80 que con 1.000 alrededor ([el mundo abierto](/es/guide/open-world#aglomeraciones)). Un ordenador mantiene más vecinos y lleva a otros; un móvil es llevado.

**Cosas compartidas.** Un jefe de mundo con 1.000 jugadores apiñados alrededor: el líder de su comité, la raíz de sus árboles, recibió 115 de sus mensajes por segundo; cuando se cayó, toda la multitud vio el estado del siguiente líder 2,8 s después, con cada golpe contado una vez ([detalles](/es/guide/open-world#la-sigue-una-multitud-un-boss-de-mundo)).

**Hub** ([detalles](/es/guide/hub#capacidad)):

| | Sondeos inactivos | Recibos (agregados) |
|---|---|---|
| PHP + MariaDB, servidor pequeño de 2 vCPU | ~1.060 pet/s | ~8.900 /s |
| Edge hub/referencia en Node, 1 proceso | ~7.000–9.900 pet/s | ~13.000 /s |

## Plan para un millón de jugadores simultáneos

Supuestos: un jugador en reposo sondea dos salas en su edge cada 25 s (la malla de su juego y su escena) y lee la presencia de la malla cada 2 minutos (~0,11 pet/s, con las dos salas casi siempre en edges distintos; sondear lo mantiene presente), y unos 16 ordenadores dan la bienvenida en cada sala (cada 2 a 5 s); un jugador activo genera ~1 recibo por minuto (~17.000 recibos/s en total); cada jugador guarda cada pocos minutos. Los jugadores están en salas o repartidos en [mundos](/es/recipes/worlds) de unos miles: la sala de un mundo vive en un solo edge.

| Pieza | Carga | Qué montar |
|---|---|---|
| Edge hubs (señalización) | ~115.000 pet/s | ~16 procesos edge en Node (2–3 por región); `pickEdge` reparte las salas |
| Hub ancla (cuentas, guardados, recibos) | ~17.000 recibos/s agregados + ~5.000 pet/s de guardados y logins | 3–4 servidores PHP tras un balanceador |
| Base de datos | unos miles de escrituras/s | MySQL/PostgreSQL gestionado con réplicas, o SQL distribuido (TiDB, Vitess/PlanetScale, CockroachDB) |
| Assets | descargas del día de lanzamiento | CDN con caché `immutable` |
| Simulación | toda la lógica del juego | las máquinas de los propios jugadores |

Todas las piezas existen y están probadas hoy: hubs principales sin estado, tickets edge y hubs solo-edge, reparto por rendezvous, lotes de recibos y `ReceiptBatcher`. El hub PHP usa solo SQL estándar con upserts y pasa la suite de conformidad en MariaDB, PostgreSQL y SQLite.

En comparación, un MMO clásico con servidor autoritativo tendría que pagar además la **simulación** de cada jugador en sus propias máquinas, que suele ser el mayor coste.

## Prueba de carga con procesos reales

`npm run load -- --hub <url> --admin <token> --workers 8 --players 50 --room 5` arranca procesos del sistema operativo separados. Cada uno ejecuta jugadores simulados que usan HTTP real contra el hub y canales de datos WebRTC reales (node-datachannel) con los jugadores de su sala, que están en otros procesos. Se encuentran a través del hub, intercambian paquetes binarios a 20 Hz, y mientras tanto los jueces envían lotes de recibos. Desde una sola máquina todos los jugadores simulados comparten dirección: arranca el hub con un límite por dirección alto y un hash barato, por ejemplo `RATE=1000000 BCRYPT_COST=8 npm run hub:dev` (PHP: `rate_per_minute`, `bcrypt_cost`), o el hub rechazará la mayoría de los registros.

Medido en una sola máquina con **2 núcleos de CPU** (todos los procesos, el hub y la base de datos en la misma máquina):

| Prueba | Hub | Jugadores conectados a su sala | Paquetes entregados | Recibos finales | Errores |
|---|---|---|---|---|---|
| 4 procesos × 25 jugadores | Node (long-poll) | 100/100 en 1,7 s | 114 100 / 114 100 | 4928 en 15 s | 0 |
| 4 procesos × 25 jugadores | PHP + MariaDB (consultas periódicas) | 100/100 en 3,8 s | 96 000 / 96 000 | 3894 en 15 s | 0 |
| 8 procesos × 50 jugadores | Node (long-poll) | 400/400 en 6,6 s | 286 000 / 286 000 | 20 116 en 15 s | 0 |

El RTT de los paquetes en la prueba de 400 jugadores (p50 80 ms) se debe a que 2 núcleos mueven 1600 conexiones WebRTC. En dispositivos reales cada jugador tiene su propia CPU. Antes de lanzar, ejecuta el mismo script desde varias máquinas (`--offset` separa sus cuentas) contra tu hub de pruebas.

## Límites y cómo se tratan

1. **Visibilidad y puntos calientes.** Ninguna red enseña un millón de jugadores en un mismo sitio. En una aglomeración cada jugador ve de cerca a sus más cercanos y al resto a través de sus vecinos, y el mapa de un árbol muestra la forma de toda la multitud; nadie ejecuta las cosas de otro, así que un punto caliente no sobrecarga a nadie. Ver [El mundo abierto](/es/guide/open-world).
2. **Resistencia Sybil.** Cuentas falsas baratas podrían intentar dominar comités. Defensas: `keep` (quién puede llevar una cosa), reputación, fianzas, sorteo VRF, exclusión por región y cuenta, auditorías al azar con trampas. Haz que una cuenta cueste algo real (tiempo jugado, email verificado, una compra) antes de poder llevar lo que tiene valor.
3. **Atravesar NAT.** Una parte de los jugadores no puede conectarse directamente. [Weave](/es/guide/weave) hace que otros jugadores, o el hub, los lleven; un TURN con TLS es el último recurso para las redes que bloquean UDP ([STUN y TURN](/es/guide/hub#conectar-jugadores-por-internet-stun-y-turn)).
4. **Límites del navegador.** Cada navegador mantiene como mucho decenas de conexiones WebRTC; en una aglomeración un jugador mantiene de 40 a 50, dentro del límite.
5. **Baneos en los edges.** Los edges con `home_url` / `homeUrl` descargan los baneos y los borrados cada 10 s y rechazan esos tickets al momento; sin eso, los tickets siguen caducando (15 min por defecto).

## Lo que sigue siendo difícil

- **Arrancar la confianza.** Con pocos jugadores honestos los comités son débiles; una cosa compartida con menos miembros de los que pide su importancia es `provisional` ([pocos jugadores](/es/guide/offline)) en vez de fingir.
- **Auditoría externa.** La criptografía usa librerías auditadas (@noble, libsodium) y el VRF coincide con los vectores de prueba del RFC 9381, pero el protocolo completo aún no ha pasado una auditoría de seguridad independiente. Hazla antes de que haya dinero real en juego.
- **Prueba de carga real.** Los números de arriba salen de benchmarks y simulaciones en una sola máquina. Antes del lanzamiento, haz una prueba escalonada con dispositivos y redes reales.
- **Operación.** Moderación (marcas, baneos), copias de seguridad y monitorización son cosa tuya; el hub te da los endpoints, no el equipo.
