# Escalar a millones

Una mirada crítica a los límites de Mesh2Play, con números medidos en lugar de promesas. Resumen: **miles de jugadores simultáneos en un hosting barato está medido; un millón de jugadores simultáneos necesita unos veinte servidores pequeños y un clúster de base de datos**. La librería no cambia; cambia el despliegue.

## A dónde va la carga

| Trabajo | Quién lo paga | Cómo escala |
|---|---|---|
| Simulación en tiempo real (movimiento, combate, IA) | Nodos de jugadores (tribunales) | Crece **con** los jugadores: más jugadores, más anfitriones |
| Tráfico de juego (entradas, deltas) | De jugador a jugador (WebRTC) | Por sector, independiente del total |
| Difusión (checkpoints, presencia, faro) | La red (gossip) | O(log N) saltos, coste constante por nodo |
| Señalización (sondeos, conexiones) | Hubs edge, por región | Sin estado; añade edges según creces |
| Cuentas, guardados, recibos | Hub principal + base de datos | PHP sin estado tras un balanceador; recibos agregados |
| Assets (sprites, audio, mapas) | CDN | Direccionados por contenido, caché para siempre |

## Números medidos

**Anfitriones.** Un sector de 64 jugadores le cuesta a un PC menos de ~1 ms por tick (la [prueba de carga](/es/examples/benchmark) mueve 1000 jugadores en ~9 ms/tick en un núcleo a 2,3 GHz). Un PC gaming puede alojar un sector mientras juega; los móviles solo auditan.

**Red.** Una difusión llega al 100 % de **50.000** nodos simulados en 10 saltos como mucho y ~210 ms, con 7 copias por nodo; si cae de golpe el 20 % de los nodos, sigue llegando al 99,96 % ([detalles](/es/guide/mesh-network#medido-a-escala)).

**Hub** ([detalles](/es/guide/hub#capacidad)):

| | Sondeos inactivos | Recibos (agregados) |
|---|---|---|
| PHP + MariaDB, servidor pequeño de 2 vCPU | ~1.060 pet/s | ~8.900 /s |
| Hub edge/referencia en Node, 1 proceso | ~7.000–9.900 pet/s | ~13.000 /s |

## Plan para un millón de jugadores simultáneos

Supuestos: un jugador en reposo sondea su edge cada 25 s (~0,04 pet/s; sondear lo mantiene presente), los anfitriones de bienvenida (2 hosts por sector de ~50) cada 5 s; un jugador activo genera ~1 recibo por minuto (~17.000 recibos/s en total); cada jugador guarda cada pocos minutos.

| Pieza | Carga | Qué montar |
|---|---|---|
| Hubs edge (señalización) | ~48.000 pet/s | ~8 procesos edge en Node (1–2 por región); `pickEdge` reparte las salas |
| Hub principal (cuentas, guardados, recibos) | ~17.000 recibos/s agregados + ~5.000 pet/s de guardados y logins | 3–4 servidores PHP tras un balanceador |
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

1. **Visibilidad y puntos calientes.** Ninguna red enseña un millón de jugadores en un mismo sitio. La gestión de interés (`AOIGrid`, `Replicator({ maxUpdates })`), los sectores elásticos con encuentros fijados y la dilatación del tiempo mantienen acotadas la vista de cada cliente y la carga de cada host. Un asedio de 600 jugadores cuesta ~8–10 ms por tick y ~0,5 MB/s con `DeltaCodec` a su host más cargado; con más de ~150 jugadores en una sola zona fijada, los fragmentos de multitud le dan al punto un host por cada 60 jugadores (3.150 alrededor de un jefe: menos de 0,5 MB/s por host). Consulta [Sectores en la práctica](/es/guide/sectors#miles-en-un-mismo-punto-fragmentos-de-multitud).
2. **Resistencia Sybil.** Cuentas falsas baratas podrían intentar dominar tribunales. Defensas: reputación mínima para alojar, fianzas, sorteo VRF, exclusión por región y cuenta, auditorías al azar con trampas. Haz que una cuenta cueste algo real (tiempo jugado, email verificado, una compra) antes de poder alojar.
3. **Atravesar NAT.** Una parte de los jugadores no puede conectarse directamente. Los relés de la red cubren el tráfico ligero, y las salas usan [Weave Relays](/es/guide/weave): otros jugadores, o el hub, llevan a esos jugadores; un TURN con TLS es el último recurso para las redes que bloquean UDP ([STUN y TURN](/es/guide/hub#conectar-jugadores-por-internet-stun-y-turn)).
4. **Límites del navegador.** Cada navegador mantiene como mucho decenas de conexiones WebRTC; la red usa 8–12 vecinos, muy por debajo.
5. **Baneos en los edges.** Los edges con `home_url` / `homeUrl` descargan los baneos y los borrados cada 10 s y rechazan esos tickets al momento; sin eso, los tickets siguen caducando (15 min por defecto).

## Lo que sigue siendo difícil

- **Arrancar la confianza.** Con pocos jugadores honestos los tribunales son débiles; la [escalera de modos](/es/guide/offline) pasa a resultados auditados y provisionales en vez de fingir.
- **Auditoría externa.** La criptografía usa librerías auditadas (@noble, libsodium) y el VRF coincide con los vectores de prueba del RFC 9381, pero el protocolo completo aún no ha pasado una auditoría de seguridad independiente. Hazla antes de que haya dinero real en juego.
- **Prueba de carga real.** Los números de arriba salen de benchmarks y simulaciones en una sola máquina. Antes del lanzamiento, haz una prueba escalonada con dispositivos y redes reales.
- **Operación.** Moderación (marcas, baneos), copias de seguridad y monitorización son cosa tuya; el hub te da los endpoints, no el equipo.
