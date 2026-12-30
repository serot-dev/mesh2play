---
description: "Crece con Mesh2Play desde un hosting normal hasta un millón de personas: qué limita cada paso, números medidos y qué añadir."
---
# Crecer

Una mirada crítica a los límites de Mesh2Play, con números medidos en lugar de promesas. Resumen: **miles de jugadores simultáneos en un hosting barato está medido; un millón de jugadores simultáneos necesita unos veinte servidores pequeños y un clúster de base de datos**. La librería no cambia; cambia el despliegue.

<Drawing name="scale" />

## Cuántos jugadores

| Dónde | Cuántos | Qué lo marca |
|---|---|---|
| Una sala en la que todos se enlazan con todos | hasta 16 | Cada jugador envía su estado a todos los demás |
| Una sala mayor (un battle royale), por áreas | el `max` de su tipo, hasta 10.000 | Los `roomTypes` del hub; apiñados, como la fila siguiente |
| Un mismo sitio, todos apiñados | 1.000 medidos (en simulación) | Los aparatos de los propios jugadores: más hubs no cambian nada aquí |
| Un mundo abierto | 1.000 de serie, unos miles con `roomLimits` | Su sala vive en un solo hub o edge |
| Todo el juego, un hub | ~200 en salas o ~3.000 en mundos abiertos en un hosting PHP compartido; ~10.000 en un hub o edge de Node pequeño | [Lo que cada jugador le pide al hub](/es/guide/scaling#en-un-hosting-de-5-€-o-una-raspberry-pi) |
| Todo el juego, más servidores | un millón con el plan de más abajo (calculado, no medido) | Edges uno al lado de otro, servidores PHP sobre una misma base de datos, y jugadores repartidos en salas y [mundos](/es/guide/rooms) |

Más servidores PHP sobre la misma base de datos, o más edges, dejan jugar a más gente a la vez. (`joinWorld` señaliza por el hub ancla; los edges se quedan con la señalización de los clientes que abren sus propias salas con [`pickEdge`](/es/guide/scaling#hubs-que-solo-presentan-edgeonly), y el plan de más abajo cuenta con ellos.) Dos hubs ancla con una base de datos cada uno son dos juegos separados: no comparten cuentas, amigos ni clasificaciones.

## A dónde va la carga

| Trabajo | Quién lo paga | Cómo escala |
|---|---|---|
| Simulación en tiempo real (movimiento, combate, IA) | Cada jugador, sus propias cosas; un comité de unos pocos para cada cosa compartida | Crece **con** los jugadores: cada uno paga lo suyo |
| Tráfico de juego (entradas, deltas) | De jugador a jugador (WebRTC) | Por jugador, con los que tiene cerca: independiente del total |
| Algo que siguen muchos (un jefe, un marcador) | Dos árboles desde su raíz | Unos pocos mensajes por jugador, decenas por segundo en la raíz |
| Señalización (sondeos, conexiones) | Edge hubs, por región | Sin estado; añade edges según creces |
| Cuentas, guardados, recibos | Hub ancla + base de datos | PHP sin estado tras un balanceador; recibos agregados |
| Assets (sprites, audio, mapas) | CDN | Direccionados por contenido, caché para siempre |

## Paso a paso

Todos los pasos conservan el mismo código y la misma API.

### Paso 1: una cuenta de hosting compartido (hasta ~5.000 jugadores)

- Sube `hub-php/` a `api.mijuego.com`, ejecuta el instalador y usa MySQL.
- Aloja los ficheros estáticos del juego en la misma cuenta o en cualquier hosting estático.
- Pon Cloudflare (plan gratuito) delante y configura `trusted_ip_headers => ['CF-Connecting-IP']`.
- El STUN para los jugadores ya viene en `config.php` (servidores públicos gratuitos). Un TURN necesita UDP, así que va en un VPS pequeño cuando lo quieras ([STUN y TURN](/es/guide/turn#que-hace-cada-uno-y-como-ponerlo)).

### Paso 2: un VPS (hasta ~50.000)

- PHP-FPM con 8–16 workers, MariaDB o PostgreSQL en la misma máquina o gestionada.
- Instala APCu (límite de peticiones en memoria).
- Sirve los assets desde un CDN con `buildManifest` (ficheros inmutables, direccionados por contenido).

### Paso 3: edge hubs por región (cientos de miles)

Saca del hub ancla los sondeos de señalización:

```bash
# en cada máquina edge (cualquier VPS barato, sin base de datos)
HUB_SECRET=<el mismo secret que config.php> HOME_URL=https://api.mijuego.com PORT=8081 ORIGINS=https://mijuego.com npx tsx examples/server/edge-hub.ts
# o el hub PHP con 'edge_only' => true, 'home_url' => 'https://api.mijuego.com' y SQLite
```

```ts
const edgesByRegion = { eu: ['https://edge-eu1.mijuego.com', 'https://edge-eu2.mijuego.com'], na: ['https://edge-na1.mijuego.com'] };
const edge = await game.edge(pickEdge(room, edgesByRegion[world.region]));
const signaler = new HubSignaler({ hub: edge, room, peer });
```

### Paso 4: un millón de jugadores

- 3–4 servidores de hub ancla (PHP) tras un balanceador; no guardan estado.
- MySQL/PostgreSQL gestionado con réplicas, o SQL distribuido (TiDB, Vitess/PlanetScale, CockroachDB).
- ~16 procesos edge repartidos por regiones.
- Tus jueces envían los recibos por lotes (`ReceiptBatcher`): ~17.000 recibos/s caben en unos pocos servidores de hub.

### Lista antes del lanzamiento

- El mismo `secret` en el hub ancla y en los edges; fuera del repositorio.
- `allowed_origins` con el dominio de tu juego.
- Servidores STUN en el hub (`ice_servers`, ya puestos por defecto) y, para jugadores en redes que no permiten conexión directa, un TURN (`turn`). Prueba con dos jugadores en redes distintas: un móvil con datos y un ordenador en casa.
- Copias de seguridad de la base de datos; el `secret` hace falta para verificar tokens y semillas antiguas.
- Una prueba de carga escalonada con dispositivos reales.

## Hubs que solo presentan: `edgeOnly`

Los sondeos de señalización en reposo son la mayor parte del tráfico del hub. Llévalos a **edge hubs**: servidores pequeños sin base de datos de cuentas, uno o varios por región, que comparten el `secret` del hub ancla. Solo atienden peticiones: el que se enlaza con los jugadores y lleva sus mensajes es [otro programa](https://github.com/serot-dev/mesh2play/tree/main/packages/edge), y pueden estar en la misma máquina.

1. El juego inicia sesión en el hub ancla y pide un **ticket edge** (`POST /v1/edge/ticket`, válido 15 minutos, lleva las claves de dispositivo de la cuenta).
2. Señaliza a través del edge hub que `pickEdge` asigna a la sala (hashing de rendezvous: todos los de una sala coinciden en el mismo edge).
3. Cuando el ticket caduca, el cliente lo renueva solo desde el hub ancla.

```ts
import { pickEdge } from '@mesh2play/hub';
const url = pickEdge('eu-room-12', ['https://edge-eu1.mijuego.com', 'https://edge-eu2.mijuego.com']);
const edge = await game.edge(url);                    // HubClient con ticket que se renueva solo
const signaler = new HubSignaler({ hub: edge, room: 'eu-room-12', peer: key });
```

Puedes montar un edge hub con PHP (`'edge_only' => true` en `config.php`; basta SQLite) o con Node (`examples/server/edge-hub.ts`). Dale a cada edge la URL del hub ancla (`'home_url'` en PHP, `homeUrl` en Node) y descargará los baneos y las cuentas borradas cada 10 s (`revocation_poll_seconds`): sus tickets dejan de funcionar allí al momento, sin esperar a que caduquen. Si el hub ancla no responde, el edge conserva su última lista y los tickets siguen caducando (≤ 15 min, `edge_ticket_ttl`). Un edge con el reloj desajustado (una máquina pequeña sin NTP) firma sus peticiones con la hora del hub ancla, leída de `/v1/health`, y registra cuánto se desvía; un reloj atrasado de golpe no detiene las consultas. Configura NTP de todos modos: la caducidad de los tickets se sigue comprobando con el reloj del propio edge.

**Un hub `edgeOnly` guarda la clave del hub.** `secret` firma todas las sesiones: quien la lea en ese servidor puede entrar en tu hub como cualquier jugador, también como staff. Ponlo solo en una máquina tan protegida como la del hub ancla. Un [edge hub de `@mesh2play/edge`](https://github.com/serot-dev/mesh2play/tree/main/packages/edge) tiene en cambio una clave propia, y perderla no da la sesión de nadie.

**Salas de señalización en los edges.** Una sala de señalización vive en un edge, el mismo para todos (`pickEdge(room, edges)`): también la sala de malla del juego `m:<app>`. Las salas con plazas se quedan en el hub ancla, que firma las plazas. Los límites de las salas de señalización se ponen en los edges, donde están las salas.

### Cuándo merece la pena

Es **opcional**: un juego funciona solo con el hub ancla (también PHP en un hosting compartido). Es para clientes que abren sus propias salas de señalización, como arriba: `joinWorld` señaliza por el hub ancla.

**Para qué sirve.** La mayor parte del trabajo de un hub es la señalización: jugadores diciendo que siguen ahí (consultas) y las señales que abren conexiones. Sacarla del hub ancla permite que un hub PHP barato atienda a muchos más jugadores, y un edge de Node responde al momento (espera larga) en lugar de en la siguiente consulta.

| | Sin edge (solo el hub ancla) | Con un edge de Node |
|---|---|---|
| Una conexión que nadie conectado a los dos puede señalizar (las primeras que abre un jugador) | De 1 a 2 s por las consultas de un hub PHP | Unos cientos de ms |
| Conexiones señalizadas a través de otro jugador (del 87 al 99 %, ver [Weave](/es/guide/connection#conexiones-abiertas-por-la-malla)) | Igual: no tocan ningún hub | Igual |
| Carga del hub ancla | Cada consulta de cada jugador (en PHP, ~34 por minuto cada uno en una sala, ~3 en el mundo abierto) | Solo inicios de sesión, plazas y guardados |
| Jugadores a la vez, más o menos | ~200 en salas o ~3.000 en un mundo abierto, en PHP en hosting compartido | ~10.000 por edge de Node pequeño, varios edges uno al lado de otro |

**Lo que cuesta.**
- **Un servidor que mantener.** Un VPS pequeño (unos 5 € al mes) con Node, TLS y NTP, siempre encendido, que comparte el `secret` del hub ancla. Una cosa más que actualizar y vigilar.
- **Un edge por sala.** Todos los de una sala coinciden en el mismo edge (`pickEdge`): un mundo abierto muy grande (`w:<app>`) vive en un solo edge, así que sube su límite de sala allí (`roomLimits: { 'w:': 5000 }`).
- **Tickets.** Cada jugador pide un ticket al hub ancla (15 minutos, se renueva solo); los baneos y las cuentas borradas llegan a los edges en ~10 s con `homeUrl`.

**Cuándo no lo necesitas.** Un juego de salas de pocos jugadores, unos cientos de jugadores a la vez, o uno cuyos jugadores ya se conectan sobre todo entre ellos (la mayoría de las conexiones en una aglomeración lo hacen): basta el hub ancla, y un edge solo añade un servidor. Añádelo cuando lo que te limite sean las consultas al hub ancla, o cuando las primeras conexiones tengan que abrirse más rápido de lo que permiten las consultas de PHP. A los jugadores en redes que bloquean UDP lo que les ayuda es un [edge hub](https://github.com/serot-dev/mesh2play/tree/main/packages/edge) o un TURN.

**Señalización con espera larga (long-poll).** El hub de Node mantiene abierta `GET /v1/signal/poll?wait=20` hasta que llega una señal (como mucho `signalWaitMaxMs`, 25 s), así que los saludos WebRTC no esperan a la siguiente consulta y un jugador inactivo cuesta ~3 peticiones por minuto. `HubSignaler` lo usa solo. En PHP hay que activarlo (`'signal_wait_max' => 20`) porque cada consulta en espera ocupa un proceso de PHP: actívalo solo en un VPS o en un edge dedicado, no en un hosting compartido. Como mucho `signal_wait_slots` consultas esperan a la vez (2 por defecto; súbelo hasta unos pocos por debajo del `pm.max_children` de PHP-FPM); las demás se responden al momento y sus jugadores consultan al ritmo normal. Antes de este tope, 300 jugadores esperando en 4 procesos no dejaban ninguno para inicios de sesión, guardados ni `/health`.

Sin espera larga (PHP en un hosting compartido), un jugador sin nada que hacer consulta cada 25 s, y uno que envía una señal pasa a consultar deprisa al momento. Un jugador que ya está en una sala pequeña se entera de que llama un recién llegado solo en su siguiente consulta, y un enlace que no se abre en 20 s se rinde, así que en las salas a las que entra gente (salas de espera, carreras) haz que todos saluden: `greeter: true, greeterPoll: 2000` (30 consultas por minuto mientras esperan, dentro del límite por defecto). Carrera de plataformas lo hace así.

## Lo que aguanta un hub

Medido con `examples/bench/hub-load.ts` en una máquina en la nube de 2 vCPU (con la base de datos en la misma máquina). Los registros e inicios de sesión son a propósito las peticiones caras: cada uno es un hash bcrypt, ~250 ms de un núcleo con coste 12. El hub Node tiene un solo hilo, así que una avalancha (todos volviendo a entrar tras un reinicio) hace cola; PHP la reparte entre sus procesos. Las sesiones duran 7 días y se renuevan solas, así que pasa pocas veces.

| | Sondeo inactivo | Guardado | Recibos firmados uno a uno | Recibos agregados |
|---|---|---|---|---|
| PHP 8.3 + SQLite, 1 proceso | ~530 pet/s | ~285 pet/s | ~970 /s | — |
| PHP 8.3 + MariaDB, 4 workers | ~1.060 pet/s | ~600 pet/s | ~960 /s | ~8.900 /s |
| Hub TypeScript en Node 22, 1 proceso | ~7.000–9.900 pet/s | ~6.000–8.900 pet/s | ~800 /s | ~13.000 /s |

Por esos sondeos, un servidor PHP pequeño (2 vCPU) aguanta unos **20.000 jugadores de un mundo abierto, o 1.800 en salas**; con edge hubs recogiendo los sondeos, el hub ancla solo ve inicios de sesión, guardados y recibos. Mira [Crecer](/es/guide/scaling) para un plan completo.

### En un hosting de 5 € o una Raspberry Pi

El tráfico de juego va entre jugadores; el hub solo ve inicios de sesión, partidas guardadas, lotes de recibos y las consultas de señalización. Con los valores por defecto, un jugador inactivo consulta cada 25 s (2,4 peticiones por minuto; cada consulta además lo mantiene presente en la sala), y los anfitriones de bienvenida consultan cada 2 a 5 s para que los recién llegados conecten en pocos segundos: todos en una sala pequeña, unos 16 de los ordenadores en una grande (`greets`; el hub dice cuántos hay en una sala), y a los demás se llega por la malla. Un jugador de `joinWorld` consulta la malla de su juego y su escena en una sola petición (`also`), y lee la presencia de la malla cada 30 s, cada 2 minutos en una malla de más de 50: unas 3 peticiones por minuto en un mundo abierto grande (3,5 con la espera larga de un hub Node), 7 antes de la 0.5.

Medido: el hub PHP con SQLite, limitado a **un núcleo de CPU**, responde unas **600 consultas por segundo** a plena carga. Un hosting barato no te deja usar un núcleo entero todo el tiempo, así que cuenta con una cuarta parte, unas 150 peticiones por segundo:

| Quién | Peticiones por minuto | Jugadores en 150 pet./s |
|---|---|---|
| Jugador inactivo | 2,4 | ~3.700 |
| Anfitrión de bienvenida (un ordenador) | 12 | — |
| Chat cerrado, con `ChatInbox` | 0 (la consulta de señalización trae un aviso de correo) | — |
| Chat abierto, con `ChatInbox` (3 s con actividad, hasta 30 s en calma) | +2 a +20 | — (un rato por sesión) |
| Emparejamiento, consultando cada 3 s mientras busca | +20 | — (poco rato por partida) |
| Jugador de `joinWorld` en una sala (una consulta cada 2 s, para que quien llega entre al momento) | ~34 | ~260 |
| Jugador de `joinWorld` en un mundo abierto grande (sus dos salas en una consulta) | ~3 | ~3.000 |
| 2.000 jugadores en un mundo abierto, unos 16 ordenadores dando la bienvenida en cada sala (guardado cada 5 min, un lote de recibos cada 5 s por cada 50 jugadores) | — | ~125 pet./s: casi todo lo que da un hosting barato |

Una Raspberry Pi 4 o 5 debería quedar a menos de la mitad o el doble de un núcleo de la nube para este trabajo (no medido aquí: pasa `examples/bench/hub-load.ts` contra la tuya). Para más, añade edge hubs para las consultas (ver «Edge hubs» más abajo).

## Lo que le pide cada jugador

**Nada nuevo que alojar.** Los relevos funcionan en los navegadores de los jugadores; el servidor solo tiene el hub. Todo funciona con el hub PHP en un alojamiento web compartido corriente. La sala de malla admite 1.000 jugadores: uno que la encuentra llena juega sin malla, y `roomLimits: { 'm:': 5000 }` (PHP: `'room_limits' => ['m:' => 5000]`) la hace mayor.

**Cuántos jugadores a la vez.** Estimado con los números medidos del hub ([En un hosting de 5 €](/es/guide/scaling#en-un-hosting-de-5-€-o-una-raspberry-pi)). Lo que paga un hub son peticiones:

| Un jugador… | Hub Node (long-poll) | Hub PHP (sin long-poll) |
|---|---|---|
| En una sala (esperando o jugando) | ~8 peticiones por minuto | ~34 por minuto (un sondeo cada 2 s) |
| También en la sala de malla del juego | +~2 (su presencia leída cada 30 s; sus consultas van en las de la sala) | +~2 (lo mismo; +~12 en un ordenador con un hub anterior a la 0.5) |
| En un mundo abierto grande, con su malla | ~3,5 | ~3 |

- **PHP en alojamiento compartido** (unas 150 peticiones por segundo): unos **200 jugadores a la vez en salas**, o 3.000 en un mundo abierto.
- **Node en un servidor pequeño** (unos 5 €, 2 vCPU): unos **10.000 jugadores a la vez**.

Para tener números reales de tu juego, lanza `examples/bench/hub-load.ts` contra tu hub.

## Números medidos

**Jugadores.** En una aglomeración cada jugador se enlaza con 40 a 50 más y envía unos 200 mensajes por segundo, igual con 80 que con 1.000 alrededor ([el mundo abierto](/es/guide/open-world#aglomeraciones)). Un ordenador mantiene más vecinos y lleva a otros; un móvil es llevado.

**Cosas compartidas.** Un jefe de mundo con 1.000 jugadores apiñados alrededor: el líder de su comité, la raíz de sus árboles, recibió 115 de sus mensajes por segundo; cuando se cayó, toda la multitud vio el estado del siguiente líder 2,8 s después, con cada golpe contado una vez ([detalles](/es/guide/open-world#la-sigue-una-multitud-un-boss-de-mundo)).

**Hub** ([detalles](/es/guide/scaling#lo-que-aguanta-un-hub)):

| | Sondeos inactivos | Recibos (agregados) |
|---|---|---|
| PHP + MariaDB, servidor pequeño de 2 vCPU | ~1.060 pet/s | ~8.900 /s |
| Edge hub/referencia en Node, 1 proceso | ~7.000–9.900 pet/s | ~13.000 /s |

## Plan para un millón de jugadores simultáneos

Supuestos: un jugador en reposo sondea dos salas en su edge cada 25 s (la malla de su juego y su escena) y lee la presencia de la malla cada 2 minutos (~0,11 pet/s, con las dos salas casi siempre en edges distintos; sondear lo mantiene presente), y unos 16 ordenadores dan la bienvenida en cada sala (cada 2 a 5 s); un jugador activo genera ~1 recibo por minuto (~17.000 recibos/s en total); cada jugador guarda cada pocos minutos. Los jugadores están en salas o repartidos en [mundos](/es/guide/rooms) de unos miles: la sala de un mundo vive en un solo edge.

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
3. **Atravesar NAT.** Una parte de los jugadores no puede conectarse directamente. [Weave](/es/guide/connection) hace que otros jugadores, o el hub, los lleven; un TURN con TLS es el último recurso para las redes que bloquean UDP ([STUN y TURN](/es/guide/turn#que-hace-cada-uno-y-como-ponerlo)).
4. **Límites del navegador.** Cada navegador mantiene como mucho decenas de conexiones WebRTC; en una aglomeración un jugador mantiene de 40 a 50, dentro del límite.
5. **Baneos en los edges.** Los edges con `home_url` / `homeUrl` descargan los baneos y los borrados cada 10 s y rechazan esos tickets al momento; sin eso, los tickets siguen caducando (15 min por defecto).

## Lo que sigue siendo difícil

- **Arrancar la confianza.** Con pocos jugadores honestos los comités son débiles; una cosa compartida con menos miembros de los que pide su importancia es `provisional` ([pocos jugadores](/es/guide/offline)) en vez de fingir.
- **Auditoría externa.** La criptografía usa librerías auditadas (@noble, libsodium) y el VRF coincide con los vectores de prueba del RFC 9381, pero el protocolo completo aún no ha pasado una auditoría de seguridad independiente. Hazla antes de que haya dinero real en juego.
- **Prueba de carga real.** Los números de arriba salen de benchmarks y simulaciones en una sola máquina. Antes del lanzamiento, haz una prueba escalonada con dispositivos y redes reales.
- **Operación.** Moderación (marcas, baneos), copias de seguridad y monitorización son cosa tuya; el hub te da los endpoints, no el equipo.

## Si algo falla, y qué sigue

- `rate_limited` a gente honrada: muchos comparten una dirección; sube `ratePerMinute` y pon `trustedIpHeaders` si hay un proxy delante.
- Sigue con [la seguridad](/es/guide/security).
