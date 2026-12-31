---
description: "Crece con Mesh2Play desde un hosting normal hasta un millón de personas: qué limita cada paso, números medidos y qué añadir."
---
# Crecer

Una mirada crítica a los límites de Mesh2Play, con números medidos en lugar de promesas. Resumen: **decenas de miles de jugadores a la vez en un solo hub de Node está medido (jugadores simulados, HTTP real); un millón necesitaría unos cien edge hubs y 250 núcleos para el hub y su base de datos** (calculado). La librería no cambia; cambia el despliegue.

<Drawing name="scale" />

## Cuántos jugadores

| Dónde | Cuántos | Qué lo marca |
|---|---|---|
| Una sala en la que todos se enlazan con todos | hasta 16 | Cada jugador envía su estado a todos los demás |
| Una sala mayor (un battle royale), por áreas | el `max` de su tipo, hasta 10.000 | Los `roomTypes` del hub; apiñados, como la fila siguiente |
| Un mismo sitio, todos apiñados | 2.000 medidos (en simulación) | Los aparatos de los propios jugadores: más hubs no cambian nada aquí |
| Un mundo abierto | 1.000 de serie, unos miles con `roomLimits` | La lista de su sala vive en el hub ancla, por muchos edge hubs que tengan sus jugadores |
| Todo el juego, un hub | En un hosting PHP compartido, ~120 en salas o ~900 en mundos abiertos; en un hub de Node, ~6.000 en salas o ~20.000 en mundos abiertos; más con [edge hubs](#edge-hubs) | [Lo que cada jugador le pide al hub](#cuantos-jugadores-aguanta-un-hub) |
| Todo el juego, más servidores | un millón con el plan de más abajo (calculado, no medido) | Edge hubs uno al lado de otro, servidores PHP sobre una misma base de datos, y jugadores repartidos en salas y [mundos](/es/guide/rooms) |

Más servidores PHP sobre la misma base de datos, o más [edge hubs](#edge-hubs), dejan jugar a más gente a la vez. Dos hubs ancla con una base de datos cada uno son dos juegos separados: no comparten cuentas, amigos ni clasificaciones.

## A dónde va la carga

| Trabajo | Quién lo paga | Cómo escala |
|---|---|---|
| Simulación en tiempo real (movimiento, combate, IA) | Cada jugador, sus propias cosas; un comité de unos pocos para cada cosa compartida | Crece **con** los jugadores: cada uno paga lo suyo |
| Tráfico de juego (entradas, deltas) | De jugador a jugador (WebRTC) | Por jugador, con los que tiene cerca: independiente del total |
| Algo que siguen muchos (un jefe, un marcador) | Dos árboles desde su raíz | Unos pocos mensajes por jugador, decenas por segundo en la raíz |
| Señalización (sondeos, conexiones) | El hub ancla, o edge hubs que le preguntan por todos sus jugadores a la vez | Añade edge hubs según creces |
| Cuentas, guardados, recibos | Hub ancla + base de datos | PHP sin estado tras un balanceador; recibos agregados |
| Assets (sprites, audio, mapas) | CDN | Direccionados por contenido, caché para siempre |

## Paso a paso

Todos los pasos conservan el mismo código y la misma API.

### Paso 1: una cuenta de hosting compartido (hasta ~900 jugadores a la vez)

- Sube `hub-php/` a `api.mijuego.com`, ejecuta el instalador y usa MySQL.
- Aloja los ficheros estáticos del juego en la misma cuenta o en cualquier hosting estático.
- Pon Cloudflare (plan gratuito) delante y configura `trusted_ip_headers => ['CF-Connecting-IP']`.
- El STUN para los jugadores ya viene en `config.php` (servidores públicos gratuitos). Un TURN necesita UDP, así que va en un VPS pequeño cuando lo quieras ([STUN y TURN](/es/guide/turn#que-hace-cada-uno-y-como-ponerlo)).

### Paso 2: un VPS (hasta ~20.000)

- Un hub de Node, hasta ~20.000 jugadores a la vez en mundos abiertos o ~6.000 en salas; o PHP, unos 3.000 o 450 por núcleo.
- PHP: PHP-FPM con 8–16 workers, MariaDB o PostgreSQL en la misma máquina o gestionada.
- Instala APCu (límite de peticiones en memoria).
- Sirve los assets desde un CDN con `buildManifest` (ficheros inmutables, direccionados por contenido).

### Paso 3: edge hubs por región (cientos de miles)

Arranca un [edge hub](https://github.com/serot-dev/mesh2play/tree/main/packages/edge#run-it) cerca de tus jugadores, en cualquier VPS barato y sin base de datos, y ponlo en `edges` del hub ancla. El juego no cambia: `joinWorld` encuentra el más cercano y lo usa. Más en [Edge hubs](#edge-hubs).

### Paso 4: un millón de jugadores

- Servidores de hub ancla (PHP) tras un balanceador; no guardan estado. Con la base de datos, unos 250 núcleos en total.
- MySQL/PostgreSQL gestionado con réplicas, o SQL distribuido (TiDB, Vitess/PlanetScale, CockroachDB).
- Edge hubs repartidos por regiones, ~10.000 jugadores cada uno.
- Tus jueces envían los recibos por lotes (`ReceiptBatcher`): ~17.000 recibos/s caben en unos pocos servidores de hub.

### Lista antes del lanzamiento

- El `secret` del hub y el de cada edge hub, fuera del repositorio. Son distintos, y ningún edge hub necesita el del hub.
- `allowed_origins` con el dominio de tu juego.
- Servidores STUN en el hub (`ice_servers`, ya puestos por defecto) y, para jugadores en redes que no permiten conexión directa, un TURN (`turn`). Prueba con dos jugadores en redes distintas: un móvil con datos y un ordenador en casa.
- Copias de seguridad de la base de datos; el `secret` hace falta para verificar tokens y semillas antiguas.
- Una prueba de carga escalonada con dispositivos reales.

## Edge hubs

Un [edge hub](https://github.com/serot-dev/mesh2play/tree/main/packages/edge) es **opcional**: un servidor pequeño tuyo, sin base de datos, cerca de los jugadores. Un juego funciona solo con el hub ancla (también PHP en un hosting compartido). Con uno, cada jugador mantiene un enlace con él, y hace dos trabajos:

- **Se enlaza con los jugadores**: los presenta entre sí en un momento, y lleva los mensajes de los que no pueden enlazarse.
- **Pregunta al hub ancla por todos a la vez**: quién hay en cada sala y las señales que abren conexiones. Lo que era una petición de cada jugador cada pocos segundos pasa a ser unas pocas por segundo en total.

El hub ancla sigue siendo quien sabe quién hay en cada sala. Por eso los jugadores de una misma sala, o de un mismo mundo abierto, pueden estar en edge hubs distintos, o en ninguno, y se encuentran igual. Si un edge hub se cae, sus jugadores pasan al siguiente, o preguntan ellos mismos al hub ancla.

### Cuándo merece la pena

Medido con `examples/bench/edge-world.ts`: 2.000 jugadores en un mundo abierto que se envían 200 señales por segundo (un hub de Node, todo en una máquina).

| | Sin edge hubs | Con cuatro |
|---|---|---|
| Peticiones que recibe el hub ancla | 718 por segundo | 22 por segundo |
| Trabajo del hub ancla | 49 % de un núcleo | 8 % |
| Trabajo de los cuatro edge hubs juntos | — | 15 % de un núcleo |
| Llega una señal | la mitad en 13 ms, el 99 % en 37 ms | la mitad en 183 ms, el 99 % en 574 ms |

En un hub PHP ayudan sobre todo a las salas: sin sus consultas, 1.000 jugadores en salas gastan unos 0,25 núcleos en lugar de 2,2 ([medido](#cuantos-jugadores-aguanta-un-hub)). En un mundo abierto gastan casi lo mismo con edge hubs que sin ellos: lo que queda es guardar quién está, las partidas y los recibos.

**Lo que cuesta.**
- **Un servidor que mantener.** Un VPS pequeño (unos 5 € al mes) con Node y HTTPS. Una cosa más que actualizar y vigilar.
- **Las señales entre edge hubs son más lentas que en un hub de Node**, como muestra la tabla: viajan juntas, dos o tres veces por segundo. Dos jugadores del mismo edge hub reciben las suyas al momento, y con un hub PHP sin espera larga sigue siendo más rápido que esperar a la siguiente consulta.
- **Una clave que guardar.** Un edge hub tiene la suya, nunca el `secret` del hub. Quien la robe no puede entrar como un jugador, ni leer sus señales, ni cambiarlas, pero sí dar fe de lo que dan las cosas: [quítala de `edges`](https://github.com/serot-dev/mesh2play/tree/main/packages/edge#so-that-it-watches-what-things-give).

**Cuándo no lo necesitas.** Un juego de salas de pocos jugadores, o de unos cientos de jugadores a la vez, todos en redes que dejan pasar UDP. Añádelo cuando lo que te limite sean las consultas al hub ancla, o cuando algunos de tus jugadores no puedan enlazarse.

**Señalización con espera larga (long-poll).** El hub de Node mantiene abierta `GET /v1/signal/poll?wait=20` hasta que llega una señal (como mucho `signalWaitMaxMs`, 25 s), así que los saludos WebRTC no esperan a la siguiente consulta y un jugador inactivo cuesta ~3 peticiones por minuto. `HubSignaler` lo usa solo. En PHP hay que activarlo (`'signal_wait_max' => 20`) porque cada consulta en espera ocupa un proceso de PHP: actívalo solo en un VPS, no en un hosting compartido. Como mucho `signal_wait_slots` consultas esperan a la vez (2 por defecto; súbelo hasta unos pocos por debajo del `pm.max_children` de PHP-FPM); las demás se responden al momento y sus jugadores consultan al ritmo normal. Antes de este tope, 300 jugadores esperando en 4 procesos no dejaban ninguno para inicios de sesión, guardados ni `/health`.

Sin espera larga (PHP en un hosting compartido), un jugador sin nada que hacer consulta cada 25 s, y uno que envía una señal pasa a consultar deprisa al momento. Un jugador que ya está en una sala pequeña se entera de que llama un recién llegado solo en su siguiente consulta, y un enlace que no se abre en 20 s se rinde, así que en las salas a las que entra gente (salas de espera, carreras) haz que todos saluden: `greeter: true, greeterPoll: 2000` (30 consultas por minuto mientras esperan, dentro del límite por defecto). Carrera de plataformas lo hace así.

## Lo que aguanta un hub

Medido con `examples/bench/hub-load.ts` en una máquina en la nube de 2 vCPU (con la base de datos en la misma máquina). Los registros e inicios de sesión son a propósito las peticiones caras: cada uno es un hash bcrypt, ~250 ms de un núcleo con coste 12. El hub Node tiene un solo hilo, así que una avalancha (todos volviendo a entrar tras un reinicio) hace cola; PHP la reparte entre sus procesos. Las sesiones duran 7 días y se renuevan solas, así que pasa pocas veces.

| | Sondeo inactivo | Guardado | Recibos firmados uno a uno | Recibos agregados |
|---|---|---|---|---|
| PHP 8.3 + SQLite, 1 proceso | ~530 pet/s | ~285 pet/s | ~970 /s | — |
| PHP 8.3 + MariaDB, 4 workers | ~1.060 pet/s | ~600 pet/s | ~960 /s | ~8.900 /s |
| Hub TypeScript en Node 22, 1 proceso | ~7.000–9.900 pet/s | ~6.000–8.900 pet/s | ~800 /s | ~13.000 /s |

Eso son peticiones sueltas, de un solo tipo cada vez. Lo que gastan jugadores enteros, con todas sus peticiones juntas, viene ahora.

### Cuántos jugadores aguanta un hub

Medido con `examples/bench/hub-players.ts`, por HTTP real: cada jugador simulado pide lo que pide uno de `joinWorld`. Consulta, lee quién hay, renueva su plaza en una sala, guarda cada 5 minutos y gana un recibo por minuto, y vuelve a entrar cada 20 minutos. En una máquina en la nube a 2,1 GHz:

| Hub | Jugadores | Trabajo del hub | Una petición corta, el 99 % |
|---|---|---|---|
| Node, un mundo abierto | 10.000 | 41 % de un núcleo | en 13 ms |
| Node, un mundo abierto | 18.000 | 69 % de un núcleo, 950 MB | en 9 ms |
| Node, salas de 8 | 5.000 | 73 % de un núcleo | en 16 ms |
| Node, salas de 8 | 8.000 | 94 %: lleno | en 216 ms |
| Node, 8 edge hubs | 40.000 | 48 % de un núcleo | en 9 ms |
| PHP + MariaDB, un mundo abierto | 3.000 | 1 núcleo, con la base de datos | en 13 ms |
| PHP + MariaDB, un mundo abierto | 6.000 | 1,7 núcleos | en 268 ms |
| PHP + MariaDB, salas de 8 | 800 | 1,8 núcleos | en 23 ms |
| PHP + MariaDB, 8 edge hubs | 6.000 | 1,5 núcleos | en 442 ms |

(La máquina hacía a la vez otro trabajo, que puede alargar las esperas. Los edge hubs también son simulados: lo que piden al hub es real, los enlaces de sus jugadores no están. Sin ellos, a partir de 18.000 esta máquina no dejaba al hub de Node abrir más conexiones.)

- **Un hub de Node usa un núcleo**, tenga los que tenga la máquina. Lo guarda todo en memoria, y su estado se escribe como un solo texto: 0,9 s con 100.000 cuentas que guardan 2 KB cada una, en los que no contesta a nadie, y a partir de unas 200.000 cuentas así el texto ya no cabe en Node (calculado). Cuenta también las cuentas registradas, no solo quienes juegan: para muchas, usa el hub PHP.
- **Entrar con contraseña gasta 0,35 s de ese núcleo** (bcrypt con coste 12): unas tres entradas por segundo. Las sesiones duran 7 días, así que solo se nota cuando todos entran a la vez. Un invitado gasta unos milisegundos.
- **Un hub PHP crece con sus núcleos**, y con más servidores sobre la misma base de datos: por cada 1.000 jugadores, unos 0,3 núcleos en mundos abiertos y 2,2 en salas, o 0,25 en los dos casos con edge hubs.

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
| Jugador de `joinWorld` en una sala (una consulta cada 2 s, para que quien llega entre al momento) | ~34 | ~260, solo por sus consultas |
| Jugador de `joinWorld` en un mundo abierto grande (sus dos salas en una consulta) | ~3 | ~3.000, solo por sus consultas |
| 2.000 jugadores en un mundo abierto, unos 16 ordenadores dando la bienvenida en cada sala (guardado cada 5 min, un lote de recibos cada 5 s por cada 50 jugadores) | — | ~125 pet./s: casi todo lo que da un hosting barato |

Una Raspberry Pi 4 o 5 debería quedar a menos de la mitad o el doble de un núcleo de la nube para este trabajo (no medido aquí: pasa `examples/bench/hub-load.ts` contra la tuya). Para más, añade edge hubs para las consultas ([Edge hubs](#edge-hubs)).

## Lo que le pide cada jugador

**Nada nuevo que alojar.** Los relevos funcionan en los navegadores de los jugadores; el servidor solo tiene el hub. Todo funciona con el hub PHP en un alojamiento web compartido corriente. La sala de malla admite 1.000 jugadores: uno que la encuentra llena juega sin malla, y `roomLimits: { 'm:': 5000 }` (PHP: `'room_limits' => ['m:' => 5000]`) la hace mayor.

**Cuántos jugadores a la vez.** Lo que paga un hub son peticiones:

| Un jugador… | Hub Node (long-poll) | Hub PHP (sin long-poll) |
|---|---|---|
| En una sala (esperando o jugando) | ~8 peticiones por minuto | ~34 por minuto (un sondeo cada 2 s) |
| También en la sala de malla del juego | +~2 (su presencia leída cada 30 s; sus consultas van en las de la sala) | +~2 (lo mismo; +~12 en un ordenador con un hub anterior a la 0.5) |
| En un mundo abierto grande, con su malla | ~3,5 | ~3 |

- **PHP en alojamiento compartido** (un cuarto de núcleo): unos **120 jugadores a la vez en salas**, o 900 en un mundo abierto (unos 1.000 en los dos casos con edge hubs).
- **Node en un servidor pequeño** (unos 5 €, 2 vCPU): unos **6.000 jugadores a la vez en salas**, o 20.000 en mundos abiertos.

Los dos salen de [lo medido](#cuantos-jugadores-aguanta-un-hub), con guardados, recibos y recién llegados. Para tener números reales de tu juego, lanza `examples/bench/hub-players.ts` contra un hub tuyo hecho para eso. A partir de ahí, añade [edge hubs](#edge-hubs) (opcionales: para qué sirven y qué cuestan) y más servidores PHP sobre la misma base de datos.

## Números medidos

**Jugadores.** En una aglomeración cada jugador se enlaza con 40 a 50 más y envía unos 200 mensajes por segundo, igual con 80 que con 1.000 alrededor ([el mundo abierto](/es/guide/open-world#aglomeraciones)). Un ordenador mantiene más vecinos y lleva a otros; un móvil es llevado.

**Cosas compartidas.** Un jefe de mundo con 1.000 jugadores apiñados alrededor: el líder de su comité, la raíz de sus árboles, recibió 115 de sus mensajes por segundo; cuando se cayó, toda la multitud vio el estado del siguiente líder 2,8 s después, con cada golpe contado una vez ([detalles](/es/guide/open-world#la-sigue-una-multitud-un-boss-de-mundo)). Con 2.000 (versión 0.6), 110 mensajes por segundo, el estado del siguiente líder 1,6 s después, y otra vez cada golpe contado una vez ([detalles](/es/guide/open-world#la-sigue-una-multitud-un-boss-de-mundo)).

**Hub** ([detalles](/es/guide/scaling#lo-que-aguanta-un-hub)):

| | Sondeos inactivos | Recibos (agregados) |
|---|---|---|
| PHP + MariaDB, servidor pequeño de 2 vCPU | ~1.060 pet/s | ~8.900 /s |
| Hub de Node, 1 proceso | ~7.000–9.900 pet/s | ~13.000 /s |

## Plan para un millón de jugadores simultáneos

Supuestos: cada jugador está en dos salas (la malla de su juego y su escena), y su edge hub se lo dice al hub ancla cada 35 s; un jugador activo genera ~1 recibo por minuto (~17.000 recibos/s en total); cada jugador guarda cada pocos minutos. Los jugadores están en salas o repartidos en [mundos](/es/guide/rooms) de unos miles.

| Pieza | Carga | Qué montar |
|---|---|---|
| Edge hubs | 1.000.000 de enlaces; ~57.000 jugadores y salas por segundo que decir al hub ancla | ~100 procesos de 10.000 jugadores cada uno (`maxLinks`; medido con 2.000) |
| Hub ancla (cuentas, presencia, guardados, recibos) | esos, ~17.000 recibos/s agregados y ~5.000 pet/s de guardados y logins | ~90 núcleos de PHP tras un balanceador (y ~160 para la base de datos), a 0,25 núcleos por cada 1.000 jugadores |
| Base de datos | ~57.000 escrituras pequeñas de presencia por segundo y unos miles de otras | MySQL/PostgreSQL gestionado con réplicas, o SQL distribuido (TiDB, Vitess/PlanetScale, CockroachDB) |
| Assets | descargas del día de lanzamiento | CDN con caché `immutable` |
| Simulación | toda la lógica del juego | las máquinas de los propios jugadores |

Todas las piezas existen y están probadas hoy: hubs ancla sin estado, edge hubs, lotes de recibos y `ReceiptBatcher`; no todas juntas a ese tamaño. El hub PHP usa solo SQL estándar con upserts y pasa la suite de conformidad en MariaDB, PostgreSQL y SQLite.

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
5. **Baneos en los edge hubs.** El hub ancla comprueba a cada jugador cada vez que su edge hub pregunta por él, así que un baneo cuenta allí en 35 s como mucho, y el edge hub cierra su enlace en segundos.

## Lo que sigue siendo difícil

- **Arrancar la confianza.** Con pocos jugadores honestos los comités son débiles; una cosa compartida con menos miembros de los que pide su importancia es `provisional` ([pocos jugadores](/es/guide/offline)) en vez de fingir.
- **Auditoría externa.** La criptografía usa librerías auditadas (@noble, libsodium) y el VRF coincide con los vectores de prueba del RFC 9381, pero el protocolo completo aún no ha pasado una auditoría de seguridad independiente. Hazla antes de que haya dinero real en juego.
- **Prueba de carga real.** Los números de arriba salen de benchmarks y simulaciones en una sola máquina. Antes del lanzamiento, haz una prueba escalonada con dispositivos y redes reales.
- **Operación.** Moderación (marcas, baneos), copias de seguridad y monitorización son cosa tuya; el hub te da los endpoints, no el equipo.

## Si algo falla, y qué sigue

- `rate_limited` a gente honrada: muchos comparten una dirección; sube `ratePerMinute` y pon `trustedIpHeaders` si hay un proxy delante.
- Sigue con [la seguridad](/es/guide/security).
