---
description: "El hub ancla: cuentas, guardados, economía y veredictos anti-trampas para tu juego online, en cualquier hosting web PHP económico o en Node."
---
# El hub (PHP / cPanel)

El **hub** es el único servidor de Mesh2Play —el ancla de [Anchored Mesh](/es/guide/anchored-mesh)— y es pequeño a propósito. Nunca ejecuta el juego: eso lo hacen los jugadores. Guarda lo que necesita un sitio de confianza —cuentas, claves de dispositivo, partidas en la nube, recibos, semillas de loot sellado, reputación, clasificaciones, amigos y gremios— y presenta a los jugadores entre sí.

Habla una API HTTP+JSON versionada (`/v1`). Dos implementaciones pasan **la misma suite de conformidad**:

| | Hub PHP (`hub-php/`) | Hub TypeScript (`@mesh2play/hub`) |
|---|---|---|
| Funciona en | Cualquier hosting compartido con PHP ≥ 8.3 de 64 bits (cPanel, Plesk, DirectAdmin) | Node 20+, Bun, Deno, Cloudflare Workers (en un único Durable Object) |
| Base de datos | MySQL/MariaDB, PostgreSQL o SQLite (PDO), con la suite de conformidad pasada en las tres | En memoria, guardado en un archivo ([Conservar los datos](#conservar-los-datos-persistencia-en-node-y-archivo-del-libro-de-cuentas)) |
| Espera larga | Opcional, en un VPS (`signal_wait_max`) | Incluida |
| Firmas | libsodium (nativo) | OpenSSL en Node, @noble en navegador/edge |
| Ideal para | Despliegues baratos sin mantenimiento | Tests, desarrollo local, edge hubs, juegos pequeños en un VPS |

**Qué montaje.** Cualquiera de ellos lo hace todo (cuentas, guardados, salas, [Weave](/es/guide/weave)):

- **Solo PHP**, en un hosting compartido: el más barato. Sin espera larga, los jugadores en salas consultan cada 2 s, así que aguanta unos cientos de jugadores a la vez en salas; el hub no puede llevar el juego en directo (mantén un TURN como último recurso).
- **Solo Node**, en un VPS o un hosting web que ejecute Node: espera larga, así que miles de jugadores. Su estado vive en memoria y se guarda en un archivo cada pocos segundos: una caída pierde como mucho esos segundos, y es un solo proceso. Para juegos pequeños y medianos.
- **PHP + edge hubs de Node**: cuentas y guardados en la base de datos de PHP, señalización (salas, puentes, el hub como relay en directo) en [edge hubs](#edge-hubs-senalizacion-cerca-de-los-jugadores) con espera larga. Para juegos grandes.

::: tip ¿Por qué HTTP con sondeo y no WebSockets?
Un hosting compartido no puede mantener miles de WebSockets abiertos. El hub solo hace **señalización** (unos pocos mensajes por conexión) y peticiones **poco frecuentes**; el tráfico en tiempo real va de jugador a jugador por WebRTC. Un jugador inactivo cuesta unas 2,4 peticiones por minuto.
:::

## Instalar en cPanel en 5 minutos

1. **Requisitos**: PHP de 64 bits 8.3 o superior, probado en 8.3, 8.4 y 8.5 (elige 8.4+ en *Select PHP Version*; la 8.2 deja de tener soporte el 31 de diciembre de 2026), extensiones `sodium`, `pdo_mysql` (o `pdo_sqlite`), `openssl`, `mbstring` y `curl` (o `allow_url_fopen`) para pagos, compras en tiendas y el acceso con Google. Con MySQL o MariaDB, un registro binario en formato `STATEMENT` (no es el de serie en ninguno) no sirve: usa `ROW` o `MIXED`.
2. Crea una base de datos MySQL y su usuario en *MySQL® Databases*.
3. Sube la carpeta `hub-php` (por ejemplo a `api.mijuego.com`). Si puedes, apunta la raíz del subdominio a `hub-php/public`; si no, el `.htaccess` raíz enruta todo y bloquea `src/`, `data/` y `config.php`.
4. Abre `https://api.mijuego.com/install.php` **nada más subirlo** (hasta entonces, cualquiera que lo encuentre podría instalarlo; si dice *Already installed* y no fuiste tú, borra `config.php` e instala de nuevo). Con SQLite, usa un archivo en `data/`, como `sqlite:/home/tu/hub-php/data/hub.db` (se rechaza un archivo `.php` o uno dentro de `public/`). Escribe el DSN, p. ej. `mysql:host=localhost;dbname=cpuser_juego;charset=utf8mb4`, el usuario y la contraseña, el origen de tu juego (para CORS) y, si quieres, tu client ID de Google.
5. Apunta el **token de administrador** que aparece y **borra `install.php`**.
6. Comprueba: `https://api.mijuego.com/v1/health` → `{"ok":true,...,"version":"v1"}`.
7. Los jugadores de redes distintas se conectan gracias a servidores STUN: `config.php` ya trae unos públicos y gratuitos. Cámbialos o añade tu propio TURN como explica [Conectar jugadores por internet](#conectar-jugadores-por-internet-stun-y-turn).

Desde la línea de comandos (VPS, CI):

```bash
php public/install.php --dsn="sqlite:/var/data/hub.db" --origin=https://mijuego.com
```

**nginx + PHP-FPM** (un VPS o una Raspberry Pi; probado con las suites de conformidad, entradas hostiles y tormentas, sin avisos de PHP):

```nginx
server {
  listen 443 ssl;
  server_name api.mijuego.com;
  root /srv/hub-php/public;        # solo se sirve public/: config.php, data/ y src/ quedan fuera
  location / { try_files $uri /index.php$is_args$args; }
  location = /index.php {
    include fastcgi_params;
    fastcgi_param SCRIPT_FILENAME $document_root/index.php;
    fastcgi_pass unix:/run/php/php8.3-fpm.sock;
  }
  location ~ \.php$ { return 404; } # install.php también: instala desde la línea de comandos
}
```

**Dispositivos y pestañas.** Una cuenta juega en línea desde como mucho `maxDevices` dispositivos a la vez (3 por defecto), y como mucho `maxTabsPerDevice` pestañas o ventanas en cada uno (3 por defecto). Un dispositivo es una clave de dispositivo: un navegador o una instalación de la app. Dos navegadores distintos en un mismo ordenador cuentan como dos dispositivos, porque saber que comparten ordenador obligaría a identificar al jugador por huella digital. El límite se comprueba cuando el juego entra en una sala, y cada consulta de señalización mantiene el asiento; una pestaña cerrada lo libera 60 s después de su última consulta. Pasado el límite, `announce` responde 409 `device_limit` o `tab_limit` y `HubSignaler` llama a `onLimit`: muestra "cierra el juego en otro dispositivo". Con edge hubs, cada borde cuenta los asientos de sus propias salas.

**Actualizar:** sube los archivos nuevos encima de los viejos (conserva `config.php`). La primera petición tras actualizar crea las tablas y columnas nuevas; los procesos y servidores que arrancan a la vez se turnan. El esquema 16 (personajes) además convierte todas las tablas de MySQL/MariaDB a comparación byte a byte (`utf8mb4_bin`), lo que reescribe cada tabla una vez: con una base de datos grande, actualiza a una hora tranquila.

## Usarlo desde el juego

```ts
import { Mesh2Play } from 'mesh2play';

const game = await Mesh2Play.create({ hubUrl: 'https://api.mijuego.com', store: localStorage });
await game.login('ana@mail.com', 'una-buena-clave'); // también registra la clave de este dispositivo
const { version, data } = await game.load();
await game.save(version, { ...data, level: 7 });     // 409 'conflict' si otro dispositivo guardó antes
```

::: warning El guardado en la nube lo escribe el cliente
`PUT /v1/save` guarda lo que envíe el juego, así que trátalo como un almacenamiento local que sigue al jugador: ajustes, cosméticos, marcas de misiones. Todo lo que tenga valor (oro, objetos, clasificación) debe salir de **recibos finales** ([quién los firma](/es/guide/proof-of-play)), nunca del guardado; mira [Economía fiable](/es/recipes/economy).
:::

O el cliente tipado directamente: `new HubClient({ url })`; cada endpoint tiene su método.

### Salas con plazas

Una sala es un grupo con un tipo, una visibilidad, un dueño y unos ajustes. El dueño del juego fija los tipos en el hub (`roomTypes`, `room_types` en PHP); quien crea cada sala elige dentro de ellos. Sin tipos hay uno, `default`: 8 jugadores y todas las visibilidades.

```ts
const hub = new HubClient({ url: 'https://api.mygame.com' }); // con sesión y una clave de dispositivo `me`
const { room, seat } = await hub.createRoom(me, { type: 'race', visibility: 'private', settings: { map: 'dunes' } });
const entry = await hub.joinRoom(me, { code: 'K7MQ2D' });        // una plaza, o { waiting: { position } } si está llena
const quick = await hub.quickPlay(me, 'race', 'ranked');         // la sala pública más llena con sitio, o una nueva
const { rooms } = await hub.rooms('race', { map: 'dunes' });     // salas públicas, de más llena a menos
```

- **Plazas.** El hub las da de una en una, así que dos jugadores que cogen la última nunca la consiguen los dos; el otro pasa a la lista de espera. Cada plaza va firmada con la clave Ed25519 del hub (`GET /v1/key`): los jugadores solo aceptan a quien trae una (`verifySeat`), le presente quien le presente. Una plaza dura 10 minutos; se renueva cada 20 s (`renewSeat`). Un jugador que deja de renovar aparece como `away` a los 30 s y conserva su plaza `holdSeconds` (60); después entra el primero de la lista de espera. **Una cuenta está en una sala una sola vez**, donde entró por última vez: al entrar con el móvil, la plaza pasa a él y el juego del ordenador lo sabe (`elsewhere`).
- **Visibilidad.** `public`: en la lista y en partida rápida. `private`: con el código o un enlace. `friends` / `guild`: amigos o gremio del dueño. `invite`: solo cuentas invitadas por nombre. Un enlace de invitación (`roomLink`) deja entrar a cualquiera, caduca (un día por defecto) y puede tener un número de usos.
- **Sitios.** `max` jugadores, `spectators` aparte (miran, no actúan), plazas `reserved` para el equipo del juego y los invitados.
- **El dueño** expulsa (`kickFromRoom`, con veto si se pide: la respuesta es una revocación firmada para pasar a los demás), cierra la entrada, cede la sala y edita sus ajustes (un objeto JSON de hasta 4 KiB). Si el dueño se va, la sala pasa al jugador que lleva más tiempo. Una sala sin jugadores se cierra, salvo que su tipo sea `persistent`.
- **El equipo** con el permiso `rooms` lista salas y las cierra (`adminRooms`, `adminCloseRoom`).
- La revocación de una expulsión se comprueba con `verifyRevocation`. `DEFAULT_ROOM_TYPES` es el tipo que se usa sin `roomTypes`; `ROOM_RULES` reúne los límites que comparten los dos hubs (duración de la plaza, códigos, tamaño de los ajustes).

`joinWorld` de `mesh2play` hace todo esto por ti: renueva plazas, comprueba a los demás, lista de espera y expulsiones.

### Salas de señalización

Los jugadores se encuentran en **salas de señalización** para abrir sus conexiones: una sala con plazas usa `r:<id>`, el mundo abierto `w:<app>` ([El mundo abierto](/es/guide/open-world)), y cada jugador de un juego está también en la sala de malla del juego `m:<app>` ([Weave](/es/guide/weave)). `announce` devuelve quién está, los más activos primero (50 como mucho), con la **parte pública** de la nota de cada uno (`notes`: dispositivo, red y lugar en el Netmap; el resto de la nota es para el staff). El propio hub rechaza con `room_full` a quien llega a una llena, haga lo que haga un cliente modificado: la malla de un juego y su mundo abierto admiten 1.000 jugadores cada uno, una sala con plazas tantos como el mayor de los `roomTypes` (espectadores incluidos, 64 como mínimo) y cualquier otra `maxRoomPeers` (64). `roomLimits` pone otros por el principio del nombre: `{ 'w:': 5000, 'm:': 5000 }`.

### Invitados

Con `guests` activado, un jugador puede pulsar «jugar como invitado» y entrar en línea al momento, sin correo: `game.playAsGuest()`. Un invitado hace en línea todo lo que hace una cuenta (personajes con nombre único, salas, emparejamiento, amigos, grupos, mensajes), pero **el hub no guarda nada de lo que consigue**: el guardado en la nube, la economía (tienda, intercambios, mercado, compras), los espacios compartidos, fundar un gremio y las auditorías responden `403 guest`, y los recibos que nombran a un invitado (por id de cuenta o por clave) se rechazan, así que un invitado nunca entra en una clasificación. El juego guarda el progreso del invitado en el dispositivo.

```ts
await game.playAsGuest();                                   // 400 'guests_disabled' si el hub no los admite
// … más tarde, desde la pantalla de perfil:
await game.upgrade('ana@mail.com', 'a-good-password');      // la misma cuenta y los mismos personajes
// o, con Google: await game.upgradeWithGoogle(response.credential);
await game.save(0, progresoLocal);                          // ahora el hub lo guarda
```

`upgrade` convierte al invitado en una cuenta completa (`409 not_guest` si la cuenta no es de invitado; `409 google_taken` si ese usuario de Google ya tiene una cuenta aquí: que entre con ella). Un invitado que no se usa en `ttlDays` días (7 por defecto) se borra con todo lo que tenía y sus nombres de personaje quedan libres; uno que sigue volviendo nunca se borra. Los invitados nuevos tienen un límite por dirección y hora (`perIpPerHour`, 5 por defecto) y un total (`max`, `503 guests_full`).

## Conectar jugadores por internet: STUN y TURN

Los jugadores se conectan entre ellos directamente (WebRTC): el hub los presenta y, a partir de ahí, la partida va de jugador a jugador. Cada jugador está detrás del router de su casa o de su red móvil, que no conoce a los demás, así que intervienen dos piezas más. Las dos son estándar de WebRTC y ninguna ejecuta el juego.

| Pieza | Qué hace | ¿Hace falta? | Coste |
|---|---|---|---|
| **STUN** | Le dice a cada navegador su dirección pública («así es como te veo»), para que dos jugadores de redes distintas se encuentren. No ve nada de la partida. | **Sí**, para jugar por internet. Sin él los jugadores solo se conectan en la misma red (una wifi de casa), y ni siquiera ahí con algunos routers. | Gratis: servidores STUN públicos |
| **TURN** | Reenvía el tráfico de las redes que no permiten ninguna conexión directa (algunas operadoras móviles, empresas, universidades y algunos routers de casa). | Opcional: un plan B para esos jugadores, o para ocultar la dirección de todos. Con [Weave](/es/guide/weave) va el último: antes los llevan otros jugadores | El ancho de banda del relé: tu propio coturn o un servicio (hay planes gratuitos, con límites) |

**El hub se los entrega al juego.** Cada jugador con sesión recibe la lista de `GET /v1/ice`, así que se configuran en un solo sitio, donde se configura el hub, y el juego no cambia:

```ts
const { iceServers } = await game.hub!.iceServers();
const links = new PeerLinks({ signaler, me, rtc: { iceServers } });
```

- `iceServers` (`ice_servers` en PHP) es la lista de servidores STUN. **Por defecto trae servidores públicos gratuitos** (los de Cloudflare y Google, `DEFAULT_ICE_SERVERS`; el instalador PHP los escribe en `config.php`): suficientes para la mayoría de jugadores. Cámbialos por los tuyos, añade más o vacía la lista.
- `turn` añade tu TURN como **plan B**, nunca en lugar del STUN: el navegador prueba primero la conexión directa y solo reenvía si no puede conectar. El hub da a cada jugador con sesión su propia contraseña, válida `ttl` segundos (12 h por defecto), hecha con un secreto que nunca sale del hub (el `use-auth-secret` de coturn): nadie puede copiarla de la página y usar tu TURN gratis.

```php
// config.php
'ice_servers' => [['urls' => ['stun:stun.cloudflare.com:3478']], ['urls' => ['stun:stun.l.google.com:19302']]],
'turn' => ['urls' => ['turn:turn.mijuego.com:3478', 'turns:turn.mijuego.com:5349'], 'secret' => 'un-secreto-largo-y-aleatorio', 'ttl' => 43200],
```

**Tu propio TURN con coturn** (un VPS pequeño; necesita UDP, así que no vale un hosting web compartido): instala `coturn` y en `/etc/turnserver.conf` pon `use-auth-secret`, `static-auth-secret=` con el mismo secreto que el hub, `realm=turn.mijuego.com`, `listening-port=3478` y, para `turns:`, `tls-listening-port=5349` con un certificado (`cert=`, `pkey=`). Abre esos puertos y el rango de relés (`min-port`/`max-port`) en el cortafuegos.

**TURN de un proveedor, sin servidor propio** (`turnProvider`; `turn_provider` en PHP). Servicios como Cloudflare Realtime TURN reparten contraseñas de poca duración por una API. El hub las pide, para cada jugador con sesión, y las entrega en `GET /v1/ice` con lo demás: **los jugadores no hacen ni ven nada**, y el juego no cambia. La clave del proveedor nunca sale del hub, y las contraseñas de cada jugador dejan de valer al caducar, así que nadie puede copiarlas de una página y gastarte la cuota. El hub pregunta al proveedor una vez por jugador y media vida de las contraseñas (las guarda en memoria en Node y en `data_dir` en PHP, legibles solo por el hub), y si el proveedor falla, los jugadores siguen recibiendo el STUN y el hub vuelve a intentarlo 30 s después.

1. En el panel de Cloudflare: **Realtime → TURN Server → Create**. Guarda el **id de la clave** y el **token de la API** que te muestra (el token, solo una vez).
2. Dáselos al hub:

```ts
import { cloudflareTurn, createHub } from '@mesh2play/hub/server';

const hub = createHub({
  secret: process.env.HUB_SECRET!,
  turnProvider: cloudflareTurn({ keyId: process.env.CF_TURN_KEY_ID!, apiToken: process.env.CF_TURN_API_TOKEN!, ttl: 14400 }),
});
```

```php
// config.php
'turn_provider' => ['provider' => 'cloudflare', 'key_id' => 'tu-id-de-clave', 'api_token' => 'tu-token', 'ttl' => 14400],
```

`ttl` es lo que duran las contraseñas de cada jugador, en segundos (4 h por defecto; de 10 min a 48 h). El TURN de Cloudflare escucha en los puertos 3478, 5349, 80 y 443 (`turns:` en 443 y 5349), así que también atraviesa redes que solo dejan navegar por la web. Cuando se escribió esto, sus primeros 1.000 GB al mes eran gratis; una carrera solo envía las pulsaciones de los jugadores (unos pocos bytes por mensaje), así que dan para muchísimas carreras. Revisa las condiciones actuales antes de contar con ellas.

**Elige un TURN cerca de los jugadores.** Por TURN cada mensaje va al servidor y vuelve: dos amigos uno al lado del otro, retransmitidos por otro continente, juegan con ese viaje de ida y vuelta. El TURN de Cloudflare responde desde el más cercano de sus sitios (anycast); con un TURN de una sola región, elige la de tus jugadores.

**Tres formas de añadir TURN, de la más sencilla a la más segura:** un usuario y una contraseña fijos en `iceServers` (cualquier proveedor; todos los jugadores los ven, así que cualquiera podría gastarte la cuota); tu propio coturn con `turn` (contraseñas que caducan, hechas por el hub); la API de un proveedor con `turnProvider` (contraseñas que caducan, hechas por el proveedor; sin servidor propio). Otro proveedor con API es un adaptador pequeño: en Node, cualquier objeto con `name`, `ttl` y `credentials(account)` es un `TurnProvider` (pasa lo que responda su API por `turnOnly`, que se queda solo con los servidores TURN con usuario y contraseña, comprobados); en PHP, un caso más en `TurnProvider.php`.

**Relevos sin TURN.** Con [Weave](/es/guide/weave) (en salas, en el mundo abierto y en partidas grandes), un jugador que no puede conectar bien con otro pasa por otro jugador enlazado con ambos (de la sala o un vecino de la malla del juego) o por el hub, así que TURN es el último recurso ([La red de jugadores](/es/guide/mesh-network)).

**Direcciones.** La dirección de un jugador la ven el servidor STUN y los jugadores con los que se conecta (su sala, los jugadores que tiene cerca), como en cualquier conexión directa; [Seguridad](/es/guide/security#las-ip-de-los-jugadores-sin-coste) explica cómo ocultarla con TURN y `privacy: 'relay'`.

## API v1

| Método y ruta | Para qué |
|---|---|
| `GET /v1/health` | Estado y versión |
| `POST /v1/auth/register`, `/login`, `/google` | Cuentas (bcrypt, freno de intentos, tokens de Google) |
| `POST /v1/auth/guest` · `POST /v1/auth/upgrade` | Una cuenta de invitado sin correo (si `guests` está activado); un invitado añade correo y contraseña, o su cuenta de Google (`{ credential }`), y pasa a ser una cuenta completa |
| `POST /v1/auth/renew` | Un token nuevo para una sesión aún válida (sesiones que se renuevan; el SDK lo llama) |
| `POST /v1/auth/logout-all` · `POST /v1/auth/password` | Cerrar todas las sesiones de la cuenta; cambiar la contraseña (las demás sesiones se cierran) |
| `GET /v1/me` | Cuenta actual |
| `POST /v1/keys` | Registrar clave de dispositivo (prueba de posesión). Hay cinco activas; una sexta retira la más antigua (sigue siendo de la cuenta, y su dispositivo la vuelve a registrar cuando regresa) |
| `POST /v1/signal/announce`, `/send` · `GET /v1/signal/poll[?wait=s&also=sala]` | Señalización WebRTC y presencia (consultar mantiene presente al jugador; `announce` da la parte pública de la nota de cada uno); `wait` = espera larga (long-poll) donde esté activada; `also` = otra sala en la que está el jugador, consultada en la misma petición (cada mensaje dice su sala, un cursor para las dos). Solo un jugador que está en la sala puede enviar señales en ella |
| `POST /v1/signal/leave` | Sale de una sala al momento (si no, el sitio de un jugador caduca 60 s después de su última consulta); `HubSignaler.stop()` lo manda |
| `POST /v1/auth/edge` | Un [edge hub](/es/guide/edge-hubs) de `edges` entra con su clave: una cuenta propia, sin correo ni contraseña |
| `GET /v1/ice` | Los edge hubs del juego, si tiene, y los servidores STUN/TURN para las conexiones directas de los jugadores (con sesión), el TURN con una contraseña propia que caduca: ver [Conectar jugadores por internet](#conectar-jugadores-por-internet-stun-y-turn) |
| `GET /v1/key` | La clave pública Ed25519 del hub: con ella se firman plazas y expulsiones |
| `POST /v1/rooms` · `POST /v1/rooms/join` · `POST /v1/rooms/quick` (`type`) · `POST /v1/rooms/match` (`type`) · `GET /v1/rooms?type=` | Salas con plazas: crear, entrar con código o enlace (o esperar), partida rápida, la sala de la partida en la que está esta cuenta, listar las públicas (filtros `s.<ajuste>=`); mira [Salas con plazas](#salas-con-plazas) |
| `GET /v1/rooms/:id` · `POST /v1/rooms/:id/seat`, `/leave`, `/kick`, `/lock`, `/transfer`, `/settings`, `/invite`, `/link` | Una sala para sus miembros: renovar la plaza, salir; lo que hace el dueño; enlaces de invitación |
| `GET /v1/admin/rooms` · `POST /v1/admin/rooms/close` | Equipo: todas las salas, cerrar una (permiso `rooms`) |
| `POST /v1/signal/attacked` | Un jugador denuncia una inundación contra una de sus claves (requiere reputación); mira [Seguridad](/es/guide/security#las-ip-de-los-jugadores-sin-coste) |
| `POST /v1/signal/witness` | Testigos para una cosa compartida, sorteados entre los ordenadores presentes en una sala y firmados (los pide `World`; [cómo](/es/guide/how-it-works#quien-vigila-al-comite)) |
| `GET`/`PUT /v1/save` | Partida en la nube con versiones optimistas |
| `GET`/`POST /v1/characters` · `POST /v1/characters/:id/rename` · `DELETE /v1/characters/:id` · `GET`/`PUT /v1/characters/:id/save` | Personajes de la cuenta (tope `maxCharacters`), cada uno con nombre único y guardado propio; mira [Personajes](/es/recipes/characters) |
| `POST /v1/receipts` · `POST /v1/receipts/batch` · `GET /v1/receipts/:id` · `POST /v1/audits` | Recibos Proof-of-Play (sueltos o agregados) y auditorías |
| `POST /v1/edge/ticket` | Ticket de corta duración para edge hubs regionales |
| `GET /v1/ledger` | Recibos finales de un jugador, en orden (la fuente de verdad del valor) |
| `GET /v1/worlds` | Mundos configurados con jugadores conectados (selector de servidor) |
| `GET /v1/assets[?account=]` | Saldos y objetos (posesiones indexadas, no el libro de cuentas); los tuyos, con lo que está en espera (`held`, el `until` de un objeto) y lo que debes (`owed`) |
| `GET /v1/shop` · `POST /v1/shop/buy` | Catálogo con precios en el servidor, compra atómica, objetos únicos |
| `GET`/`POST /v1/trades` · `POST /v1/trades/:id/accept`, `/cancel` | Intercambios entre jugadores con depósito |
| `GET`/`POST /v1/market` · `GET /v1/market/:id` · `POST /v1/market/:id/buy`, `/bid`, `/cancel` | Mercados (uno `global`, o uno por zona, con sus monedas y comisión): precio fijo y subastas con pujas y compra inmediata, una nota del vendedor; `GET` pagina de la más antigua a la más nueva (`?after=` el `next` de la página anterior) |
| `GET /v1/economy` · `POST /v1/exchange` | Reglas públicas de monedas, cambios y mercados; cambio a las tasas fijas del hub |
| `GET`/`PUT /v1/assets/:uid/contents` | Objetos dentro de / montados en un contenedor (casas, coches, bases, cofres); cualquiera lo lee |
| `GET /v1/store` · `POST /v1/store/checkout` · `GET /v1/store/orders` | Productos con dinero real, pago, historial de pedidos |
| `POST /v1/store/webhook/stripe`, `/custom` | Confirmaciones de pago firmadas (Stripe o cualquier proveedor) |
| `POST /v1/store/iap` · `POST /v1/store/webhook/apple` | Compras de App Store / Google Play verificadas por el hub; avisos de reembolso de Apple |
| `GET /v1/admin/me` · `GET /v1/admin/account?q=` | Para la [página del staff](/es/guide/operations#la-pagina-del-staff): qué puede hacer quien pregunta; una cuenta por su id, una clave o su correo, con su estado, dinero, avisos y veredictos |
| `POST /v1/admin/grant` | Concesiones de soporte / compensación (token de administrador o staff con `grant`) |
| `POST /v1/admin/trust` | Marca una clave como juez/auditor de confianza del operador (token de administrador o staff con `trust`) |
| `POST /v1/admin/resolve` | Resolver a mano un recibo en disputa o pendiente (token de administrador o staff con `resolve`) |
| `POST /v1/admin/undo` | Deshacer recibos con todo lo que causaron: `{ receipts: [ids] }` (100 como mucho) o `{ account, since }` (de 100 en 100, `more` dice si quedan), con `preview` y `take` (token de administrador o staff con `undo`; ver [Deshacer lo que causó una trampa](#deshacer-lo-que-causo-una-trampa)) |
| `GET /v1/me/export` · `DELETE /v1/me` | Exportación de datos y borrado de cuenta (RGPD) |
| `GET /v1/nodes/:key` · `POST /v1/reports` | Reputación de nodos; lo que un jugador dice de otro ([una pista, nunca una condena](#avisos-veredictos-y-apelaciones)) |
| `POST /v1/appeals` · `GET /v1/bans` | Los veredictos de un jugador, y su apelación, firmada con la clave de su dispositivo (también baneado); quién no puede jugar, firmado por el hub |
| `POST /v1/admin/restore` | Devuelve recibos deshechos: `{ receipts: [ids] }`, 100 como mucho (permiso `undo`) |
| `GET /v1/admin/reports` · `/verdicts` · `POST /v1/admin/verdict` · `/appeal` | Qué se dice de quién, qué se decidió y las respuestas a las apelaciones (permiso `judge`) |
| `GET /v1/beacon` | Faro de cadena de hashes: un valor por minuto, `epoch` de 1 a 10.080, y cada semana (`season`) una cadena nueva con su propio `commitment` (usa drand para aleatoriedad pública) |
| `POST /v1/loot/reveal` · `POST /v1/loot/claim` | Semilla de loot sellado (igual hasta reclamarla) |
| `POST /v1/offline/sync` | Cabeza de la sesión offline (detección de repeticiones) |
| `GET /v1/leaderboards/:id` | Clasificaciones (con recibos `score` finales; el mejor de cada jugador, o el menor en los tableros de `lowerIsBetter`, como los tiempos de vuelta, o la suma en los tableros de `sumBoards`, como las bajas): una fila por jugador, juegue en el dispositivo que juegue, con el nombre (`name`) de su primer personaje; `mine` es la marca y el puesto de quien pregunta, salga o no en la lista |
| `GET`/`POST`/`DELETE /v1/friends[/:id]` · `POST /v1/friends/:id/block` | Amigos (≤ 100 solicitudes enviadas pendientes, ≤ 500 recibidas, ≤ 1000 amigos); para el jugador bloqueado, un bloqueo parece una cuenta que no existe |
| `POST`/`GET /v1/party` · `POST /v1/party/invite`, `/join`, `/leave`, `/kick`, `/lead` | Grupos: un líder, su propia sala, entran juntos en la cola; mira [Emparejamiento](/es/recipes/matchmaking#grupos) |
| `POST`/`GET /v1/messages` | Mensajes a amigos, a tu gremio, a tu grupo y a canales públicos (`?channels=global`), guardados para quien los lee; mira [Chat](/es/recipes/chat) |
| `GET`/`PUT /v1/shared/:space/:key` · `GET /v1/shared/:space` | Datos compartidos con versión (un mundo persistente); mira [Un mundo compartido persistente](/es/recipes/shared-world). En un espacio de `committeeSpaces`, un `PUT` con `signed` (las firmas de dos cuentas) de un jugador sin reputación |
| `POST`/`GET`/`DELETE /v1/match` | Emparejamiento: un ticket por cuenta, cerca en habilidad, respetando bloqueos; mira [Emparejamiento](/es/recipes/matchmaking) |
| `GET`/`POST /v1/invites` · `DELETE /v1/invites/:id` | Invitaciones a sala entre amigos (una por amigo, 10 minutos); mira [Salas con amigos](/es/recipes/rooms) |
| `GET /v1/edge/revocations` | Hub ancla → edges: cuentas baneadas y borradas (firmado con el secreto compartido) |
| `POST /v1/guilds`, `/guilds/:id/join`, `/leave` · `GET /v1/guilds/:id` | Gremios |
| `POST /v1/admin/ban` (`until` para un baneo temporal) · `/mute` · `/kick` · `GET /v1/admin/flags` · `/log` · `/online` | Moderación y quién está conectado (también la página `/admin`): el token de administrador o una sesión de staff con el permiso; mira [Gestionar el juego](/es/guide/operations) |
| `POST /v1/admin/roles` · `POST /v1/admin/status` · `GET /v1/status` | Roles de staff; mantenimiento, la versión más nueva del cliente, cuándo se publicó algo o se vetó a alguien por última vez, y cómo puede entrar un jugador (`signIn`: `guests`, y `google` con el id de cliente) (`GET /v1/status` público; los sondeos y `/health` llevan su revisión como `st`) |
| `GET /v1/publications[?have=]` · `POST /v1/publications/claim` · `GET /v1/publications/claimed` | [Noticias, eventos y configuración](/es/guide/operations#noticias-eventos-y-configuracion), firmados por el hub (`have`: la hora del documento que tienes; la lista se omite mientras es la misma); reclamar un regalo, una vez por cuenta |
| `GET`/`POST /v1/admin/publications` · `DELETE /v1/admin/publications/:id` | Lo que está publicado, espera o terminó; publicar; terminar una (permiso `announce`; la configuración, `config`; un regalo, además `grant`) |

Los errores siempre son `{"error": "<código>"}` con un estado HTTP con sentido (`400`, `401`, `403`, `404`, `409`, `413`, `429`).

## Seguridad incluida

- Solo consultas preparadas; validación estricta; peticiones de 64 KiB como mucho (512 KiB en los lotes de recibos y los avisos de pago).
- Tokens firmados con HMAC y revocados al instante al banear (sube la versión de sesión).
- Contraseñas con bcrypt, login de tiempo constante (no revela qué emails existen), bloqueo exponencial.
- Cubo de tokens por IP (APCu si existe; si no, base de datos). Pon Cloudflare (plan gratuito) delante contra DDoS volumétricos y configura `trusted_ip_headers => ['CF-Connecting-IP']`.
- Solo se aceptan recibos firmados por **claves registradas de cuentas no baneadas**; firmas verificadas con libsodium.
- Nadie puede auditar sus propios recibos ni puntuar sus propios nodos.
- **Quién puede firmar**: jueces con reputación (`judge_min_reputation`, 100 por defecto) o claves que el operador marcó como de confianza (`POST /v1/admin/trust`) y, solo si lo permites, jugadores sin ninguna de las dos cosas, hasta `committee_value_per_hour` ([Proof-of-Play](/es/guide/proof-of-play#quien-puede-firmar-y-cuanto)). Cada uno es una cuenta distinta y ninguno es el beneficiario: tres cuentas recién creadas no pueden fabricar oro.
- **Valor mínimo**: un recibo de economía vale al menos lo que mueve (monedas, objetos, derechos; configurable con `economy_values`); declarar un `value` pequeño no evita la auditoría.
- **Los auditores también necesitan reputación** y cada uno cuenta una vez; con `trusted_auditors_only` solo los auditores del operador confirman recibos valiosos (recomendado: el hub no puede saber si un auditor de verdad repitió el checkpoint).
- **La reputación** viene solo de cuentas que ya la tienen (`agree`, una opinión por cuenta y nodo, conferida desde los nodos de confianza del operador hacia fuera), así que una multitud de cuentas nuevas no puede inflar a nadie. **Nada de lo que se diga contra un jugador se la quita**: solo un [veredicto](#avisos-veredictos-y-apelaciones) del staff.
- **Las auditorías son votos**: cada desacuerdo debe compensarse (`confirmaciones − desacuerdos ≥ requiredAudits` → final; al revés con uno más → en disputa, para que lo resuelva un administrador con `POST /v1/admin/resolve`). Un auditor hostil retrasa un recibo; no puede ni tumbarlo ni aprobarlo.
- **Los recibos rechazados no se recuerdan** (solo los que rechazó tu staff): no dejan nada en el hub, y una copia enviada antes con firmas malas no puede bloquear el envío legítimo.
- **Aritmética exacta**: una operación mueve como mucho 10¹² unidades, los saldos se quedan en ≤ 2⁵³−1 y las comisiones se calculan exactas; lo que se pase se rechaza, nunca se redondea.

### Deshacer lo que causó una trampa

Una trampa que se descubre hoy pudo ganar cosas hace días, y pasarlas a otros. `POST /v1/admin/undo` deshace recibos con todo lo que causaron, y dice exactamente lo que hizo. Pídelo antes con `preview: true`: la misma respuesta, sin que cambie nada.

```ts
const seen = await hub.adminUndo(adminToken, { account: cheatId, since: Date.now() - 2 * 86_400_000, preview: true });
// { undone, items, refunds, kept, money, boards, lost, skipped, more }
await hub.adminUndo(adminToken, { account: cheatId, since: Date.now() - 2 * 86_400_000 });
await hub.adminUndo(adminToken, { receipts: [receiptId] });   // o solo algunos recibos
```

| Lo que hizo el recibo | Al deshacerlo |
|---|---|
| Dio un objeto, regalado después a un amigo, o soltado y recogido por otro | Se quita a quien lo tenga, de donde esté (un intercambio, el mercado, una casa) |
| Dio un objeto que después se **vendió**, una vez o muchas | Se deshace cada venta, empezando por la última: cada comprador recupera todo su dinero (también la comisión del mercado), y el objeto desaparece |
| Lo mismo, pero uno de los vendedores ya no tiene el dinero | El último comprador se queda el objeto, así ningún inocente pierde las dos cosas; el primer vendedor pierde lo que cobró. Con `take: true` el objeto se quita igual, y los compradores recuperan lo que haya |
| Dio un objeto que se gastó para hacer otro | También se deshace lo que se hizo con él, y vuelven los demás ingredientes |
| Dio dinero | Se quita. Lo que ya se gastó, la cuenta lo **debe** (`owed` en `GET /v1/assets`), y lo paga con lo siguiente que gane |
| Quitó dinero u objetos, cambió un objeto | Vuelven, y como era (solo lo que nadie cambió otra vez después) |
| Suscripciones, puntuaciones | Sus días menos; la clasificación como si esa puntuación no hubiera existido |

Mira `kept` en la vista previa: un objeto vendido a un amigo por casi nada, por alguien que luego se lo gastó, es de los que quitar con `take`. Un objeto que suelta un jugador y recoge otro se sigue si conserva su `uid` (el recibo que lo gasta, y después el que lo vuelve a dar).

**Nunca se crea nada de la nada.** El hub nunca paga una devolución que no le quite a alguien: si no, un tramposo podría vender a un amigo, pasar el dinero a otro y, al deshacerse, los dos saldrían ganando. El libro de cuentas conserva cada línea, y añade una que dice que se deshizo (`kind` `undo`, `data.receipt`), que solo puede escribir el hub. Si fue un error, `POST /v1/admin/restore` [lo devuelve todo](#avisos-veredictos-y-apelaciones).

**En espera.** Lo que se dan entre sí jugadores sin reputación (el botín de una cosa compartida, `committeeValuePerHour`) se usa al momento, pero no puede pasar a otro jugador en un minuto (`committeeHoldSeconds`): ni se intercambia, ni se vende, ni tampoco lo que se compre o se haga con ello (`until` en el objeto, `held` en los saldos; `409 on_hold`). Lo que firman jueces con reputación no espera.

Es opcional, y lo decide cada juego:

| `committeeHoldSeconds` | A favor | En contra |
|---|---|---|
| `0` | El botín se puede vender o regalar en cuanto se coge | A una trampa que se descubre unos segundos después hay que seguirla por quien lo tenga ya |
| `60` (por defecto) | Algo más de lo que tarda el juego en descubrir él solo una trampa, así se deshace antes de que llegue a nadie; los jugadores apenas lo notan | Un minuto antes de un intercambio |
| Horas o días | Tiempo para que tu equipo mire lo que se denunció | También esperan los jugadores honrados: compensa para pocas cosas de mucho valor |

### Avisos, veredictos y apelaciones

**Nadie pierde nada por lo que alguien diga.** Un móvil lento, una mala red o dos versiones de una página pueden parecer una trampa por un momento, y un jugador puede acusar a otro por despecho. Por eso el hub distingue lo que se *dice*, lo que se *decide* y lo que se *retira*:

| | Qué es | Qué le hace al jugador |
|---|---|---|
| **Aviso** (`POST /v1/reports`) | Lo que un jugador, o un comité que ha cambiado de líder, dice de otro: `fault`, `cheating`, `abuse`, `name`, `other` | Nada. Es una pista para el staff, una por cada quien avisa, jugador y tipo; van primero los de cuentas con reputación |
| **Veredicto** (`POST /v1/admin/verdict`) | Lo que una persona del staff decidió después de mirarlo, con un motivo que el jugador lee | Lo que diga, todo opcional: un baneo (`until`, o `0`: hasta que se quite), deshacer lo que ganó (`undo`) y, si es `cheating`, la reputación de sus claves |
| **Apelación** (`POST /v1/appeals`) | El jugador pide que se vuelva a mirar: una vez, con sus palabras, también si está baneado | Nada hasta que se responda |
| **Respuesta** (`POST /v1/admin/appeal`) | Se mantiene, o no | Si no se mantiene: se quita el baneo, vuelve su reputación y se le devuelve lo deshecho, también el dinero de lo que vendió |

```ts
// Un jugador, desde el menú del juego (o `World` por un comité: `fault`).
await hub.report(playerId, 'cheating', 'Atravesó la pared a las 12:40');

// El staff (permiso `judge`; con `ban` y `undo` para hacer también eso).
const { accounts } = await hub.adminReports(adminToken);         // quién, cuántos, lo último que se dijo
await hub.adminVerdict(adminToken, { account: id, kind: 'clean' });   // no hay nada: sus avisos se van
const { verdict, undo } = await hub.adminVerdict(adminToken, {
  account: id, kind: 'cheating', reason: 'Velocidad alterada en tres carreras el 12 de mayo',
  until: 0, undo: { since: Date.now() - 7 * 86_400_000 },
});
// (100 recibos cada vez: mientras diga `undo.more`, sigue con el mismo veredicto.)
if (undo?.more) await hub.adminUndo(adminToken, { account: id, since: Date.now() - 7 * 86_400_000, verdict: verdict!.id });

// El jugador, en un dispositivo en el que ha jugado, con la sesión iniciada o baneado.
const mine = await session.verdicts();                           // por qué
await session.verdicts({ verdict: mine[0]!.id, text: 'Era mi hermano' });

// Quien la responde: mejor otra persona que quien decidió.
const { verdicts } = await hub.adminVerdicts(adminToken, { appealed: true });
await hub.adminAppeal(adminToken, verdicts[0]!.id, false, 'Tenías razón, perdona');   // (`more`: llámalo otra vez)
```

- **Lo que se quitó por error siempre se puede devolver**: `POST /v1/admin/restore` lo hace con cualquier recibo deshecho, también sin veredicto. Vuelve a dar lo que el recibo dio, y lo dice en el libro (`kind` `restore`). Lo que no se puede dejar como estaba se queda como está y sale en `skipped` (`unavailable`: algo fabricado cuyos materiales, devueltos al deshacerlo, ya se gastaron).
- **A un jugador baneado se le dice**: iniciar sesión, y cualquier llamada con su sesión anterior, responden `403 banned` con su `account`, y `session.verdicts()` dice por qué.
- **Un baneo llega al juego en segundos.** `GET /v1/bans` es una lista firmada por el hub. `World` la pide de vez en cuando (cada diez minutos, cada jugador en otro momento) y la pasa: el primero que se entera se lo dice a los demás, así que nadie escucha ya al jugador baneado, esté donde esté. La lista lleva una marca de cada clave, no la clave: no dice nada a quien no conozca ya al jugador. Un baneo levantado se extiende igual.
- El jugador ve sus veredictos y lo que él dijo de otros en su exportación de datos; no quién decidió ni quién avisó de él.

## Privacidad (RGPD)

- `GET /v1/me/export` devuelve todo lo que se guarda del jugador: cuenta, guardado, posesiones, pedidos, intercambios, amigos, gremio, libro de cuentas, sus veredictos y lo que avisó.
- `DELETE /v1/me` (cuerpo `{ "confirm": "DELETE", "password": "…" }`) borra los datos personales (email, hash de la contraseña, id de Google, claves, guardado, amigos, gremio, posesiones, ofertas abiertas, y sus puntuaciones en las clasificaciones cuando el juego puntúa por id de cuenta o por clave) y revoca todas las sesiones. El id seudónimo de la cuenta solo queda dentro de recibos y pedidos, que se conservan como registros antifraude y contables: indícalo en tu política de privacidad.

## Arrancar la confianza

Un juego nuevo aún no tiene reputación. Empieza con un `committeeValuePerHour` bajo: lo que da una hora normal de juego. Para más, deja que el hub sortee testigos (`witnessedValuePerHour`), pon un [edge hub](/es/guide/edge-hubs) o marca unas pocas máquinas tuyas como jueces de confianza ([Proof-of-Play](/es/guide/proof-of-play)). Si hay valor con dinero real, mantén `trusted_auditors_only` activado.

## Opciones en los dos hubs

Los dos hubs aceptan las mismas opciones con nombres distintos. Los valores por defecto son los mismos salvo donde la tabla indica otra cosa.

| Node (`createHub`) | PHP (`config.php`) | Por defecto |
|---|---|---|
| `secret` · `adminToken` · `googleClientId` | `secret` · `admin_token` · `google_client_id` | — |
| `verifyGoogle` (tu propia comprobación de un token de Google: tests, claves que descargas tú) | — (`google_jwks`, la URL de las claves de Google) | las claves publicadas por Google |
| `hooks.onReceiptFinal` (ver [Ampliar](/es/guide/extending#_5-hooks-del-hub-reacciones-en-el-servidor)) | `on_receipt_final` | — |
| `now` · `fetch` (el reloj y el `fetch` para llegar al hub ancla: tests) | — | `Date.now` · `fetch` global |
| `auditAboveValue` · `requiredAudits` | `audit_above_value` · `required_audits` | `1000` · `1` |
| `judgeMinReputation` · `trustedAuditorsOnly` | `judge_min_reputation` · `trusted_auditors_only` | `100` · `false` |
| `committeeValuePerHour` (recibos firmados por jugadores sin reputación, como el comité de una cosa compartida da su botín: cuánto valor puede recibir un jugador con ellos por hora; cada uno puede firmar para los demás hasta 20 veces eso, y por encima el hub lo rechaza y crea la marca `gift_over_limit`; dos cuentas firmantes como mínimo (la firma de un invitado o de un dispositivo retirado no cuenta, y un comité con un baneado no da nada); cada regalo una vez, a un solo jugador, lo firme quien lo firme; solo `grant` y notas como un paso de una misión, nunca lo que quita o mueve lo de un jugador, ni un `score`) | `committee_value_per_hour` | `0`: nunca (los recibos necesitan jueces con reputación) |
| `witnessedValuePerHour` (lo mismo para un recibo que firmó también un [testigo](/es/guide/how-it-works#quien-vigila-al-comite): un jugador que el hub sorteó para vigilar la cosa; no queda en espera; `0`: el hub no sortea ninguno) | `witnessed_value_per_hour` | `0` |
| `committeeHoldSeconds` (cuánto está en espera lo que dan esos recibos: se usa al momento, pero aún no pasa a otro jugador) | `committee_hold_seconds` | `60` (`0`: nada) |
| `undoDays` (días que se guarda lo que cambió un recibo, para poder deshacerlo) | `undo_days` | `30` (`0`: nunca) |
| `ratePerMinute` | `rate_per_minute` | `120`: por dirección para las peticiones sin sesión (registro, inicio de sesión, health; cada inicio de sesión cuesta un hash de contraseña). Con sesión iniciada, cada cuenta tiene el triple (un jugador en una sala consulta cada 2 s, más los puentes y los saludos), y una dirección IPv4 o bloque IPv6 /64, 128 veces (los jugadores detrás de una misma dirección compartida tienen cada uno el suyo, también cinco en una de sus 8 partes) |
| `trustedIpHeaders` (las cabeceras donde tu proxy escribe la dirección del jugador) · `ipOf` | `trusted_ip_headers` | dirección del socket (`toNodeHandler`; Bun, Deno: `withClientIp`) |
| `allowedOrigins` · `sessionTtl` · `bcryptCost` | `allowed_origins` · `session_ttl` · `bcrypt_cost` | ninguno · 7 días · `12` |
| `edgeOnly` · `edgeTicketTtl` · `homeUrl` · `revocationPollMs` | `edge_only` · `edge_ticket_ttl` · `home_url` · `revocation_poll_seconds` | `false` · 900 s · — · 10 s |
| `signalWaitMaxMs` | `signal_wait_max` (segundos) | 25 s en Node · 0 (desactivado) en PHP, donde cada consulta en espera ocupa un proceso |
| — | `signal_wait_slots` | 2: consultas que pueden esperar a la vez en PHP; ponlo unos pocos por debajo de tus procesos PHP |
| `worlds` · `catalog` · `marketFeeBp` · `tradeTtlMs` · `store` · `economyValues` | `worlds` · `catalog` · `market_fee_bp` · `trade_ttl_ms` · `store` · `economy_values` | ver hub-php/README |
| `publicHoldings` · `publicLedger` | `public_holdings` · `public_ledger` | `'items'` (los demás ven los objetos, no los saldos ni las membresías) · `false` (solo tu libro, y jueces/auditores) |
| `hooks.onReceiptUndone` (se deshizo un recibo: recupera lo que dieron por él tus propias mecánicas) | `on_receipt_undone` | — |
| `restore` (snapshot) | — (la base de datos) | — |
| `extraRoutes` (tus propios endpoints bajo `/v1`, después de los del hub) | `extra_routes` | — |
| `chatChannels` (canales de chat públicos) | `chat_channels` | `['global']` |
| `maxCharacters` (personajes por cuenta) | `max_characters` | `3` |
| `maxDevices` · `maxTabsPerDevice` (dispositivos y pestañas jugando en línea a la vez; `0` = sin límite) | `max_devices` · `max_tabs_per_device` | `3` · `3` |
| `currencies` · `exchange` · `markets` (mira [Comercio](/es/recipes/trading#monedas)) | `currencies` · `exchange` · `markets` | cualquier moneda, sin cambios, un mercado `global` |
| `lowerIsBetter` (tableros donde gana la puntuación más baja; nombres o `prefijo*`) | `lower_is_better` | `[]` |
| `committeeSpaces` (espacios compartidos que escribe un comité, `'sleep'` para lo que guardó al dormirse una cosa de `World` que nadie lleva: un jugador sin reputación puede escribir un valor firmado por las claves de dos cuentas como mínimo, ninguna invitada, baneada ni de un dispositivo retirado, cada una firmando `{ t: 'm2p.shared', space, key, version, data }`; cada cuenta firmante, 30 escrituras por minuto como mucho allí; la misma confianza que el botín de un comité) | `committee_spaces` | `[]` |
| `committeeKeepDays` (días que se guarda un valor de un espacio de comité desde que se escribió por última vez; después se lee como si nunca se hubiera escrito) | `committee_keep_days` | `90` (`0`: para siempre) |
| `committeeBoards` (clasificaciones donde un comité puede poner una marca: los tiempos de una carrera firmados por quienes la corrieron, dos cuentas como mínimo además de su jugador; solo para clasificaciones que no dan nada de valor; cien por hora para cada jugador, aparte de su botín; nombres o `prefijo*`) | `committee_boards` | `[]` |
| `sumBoards` (tableros que suman, bajas o los puntos de una temporada: cada recibo `score` final suma su puntuación, un número entero de 1 a 10^12, una vez; un total nunca pasa de 2^53 − 1; nombres o `prefijo*`) | `sum_boards` | `[]` |
| `maxOpenTrades` · `maxOpenListings` (ofertas enviadas / anuncios abiertos por cuenta) | `max_open_trades` · `max_open_listings` | `50` · `500` |
| `guildMaxMembers` (miembros por gremio; `0` = sin límite) | `guild_max_members` | `500` |
| `guests` (`ttlDays`, `perIpPerHour`, `max`; mira [Invitados](#invitados)) | `guests` (`ttl_days`, `per_ip_per_hour`, `max`) | desactivado · activado: 7 días · 5 · `100000` |
| `roomTypes` (tipos de sala: `max`, `spectators`, `visibility`, `guests`, `holdSeconds`, `reserved`, `persistent`; mira [Salas con plazas](#salas-con-plazas)) | `room_types` (`hold_seconds`) | un tipo `default`: 8 jugadores, todas las visibilidades |
| `maxRoomPeers` (jugadores presentes a la vez en una sala) · `roomLimits` (otros límites por el principio del nombre de la sala, gana el más largo; p. ej. `{ 'race-': 8 }`) | `max_room_peers` · `room_limits` | `64` · `m:` y `w:` 1.000, `r:` el mayor de los `roomTypes` |
| `edges` (tus [edge hubs](/es/guide/edge-hubs), opcionales: `url`, `key` y `region` de cada uno; se dan a los jugadores con los STUN) | `edges` | ninguno |
| `iceServers` (STUN/TURN para los jugadores, `GET /v1/ice`) · `turn` (`urls`, `secret`, `ttl`: tu TURN con contraseñas que caducan, añadido como plan B) · `turnProvider` (`cloudflareTurn({ keyId, apiToken, ttl })`: TURN de la API de un proveedor, por jugador) | `ice_servers` · `turn` · `turn_provider` (`provider`, `key_id`, `api_token`, `ttl`) | STUN públicos gratuitos (Cloudflare, Google) · ninguno (12 h si se pone) · ninguno (4 h si se pone) |
| `economyPolicy` (tu regla para compras, anuncios, pujas, intercambios y cambios; mira [Comercio](/es/recipes/trading#tus-propias-reglas)) | `economy_policy` | — |
| `chatLimits` (`maxLength`, `perMinute`, `keep`, `keepDays`) | `chat_limits` | 500 caracteres · 30 por minuto · 200 guardados · 30 días |
| `maxItems` (objetos que puede tener una cuenta; comprar e intercambiar por encima falla, lo ganado y lo pagado nunca; `0` = sin límite) | `max_items` | `100000` |
| `staffRoles` (rol → permisos) | `staff_roles` | `admin: *` · `gm` · `moderator` (mira [Gestionar el juego](/es/guide/operations#roles-de-staff)) |
| — | `data_dir`, `google_jwks` | — |

Límites fijos, iguales en los dos: cuerpos de petición de 512 KiB (rutas JSON 64 KiB, partidas guardadas y compras 80 KiB), 10 000 avisos de administración guardados, 16 ramas sin conexión por checkpoint.

## Errores

| Código | Estado | Significado |
|---|---|---|
| `bad_request` | 400 | Cuerpo o parámetros no válidos (un número en la consulta que no es entero, un parámetro de ruta con codificación porcentual o UTF-8 no válidos) |
| `unauthorized` | 401 | Token o firma ausente, inválido o caducado |
| `forbidden` · `banned` · `muted` | 403 | No permitido (no eres el dueño, autoauditoría) · la cuenta está baneada (`account`: cuál, `HubError.more`; puede [apelar](#avisos-veredictos-y-apelaciones)) · silenciado por un moderador (solo mensajes) |
| `guest` | 403 | Un invitado no puede hacer eso (guardado, economía, espacios compartidos, gremios, auditorías): antes debe pasar a ser una cuenta completa |
| `not_found` | 404 | Cuenta, objeto, pedido… desconocido |
| `conflict` | 409 | Conflicto de versión, ya hecho, duplicado |
| `insufficient` · `item_locked` · `on_hold` · `sold_out` · `expired` · `limit_reached` · `not_accepted` · `too_low` | 409 | Reglas de economía (`on_hold`: lo dieron hace poco jugadores sin reputación, aún no pasa a otro jugador; `not_accepted`: esa moneda no se puede usar ahí; `too_low`: una puja por debajo de `minBid`) |
| `invalid_email` · `too_short` · `too_long` · `too_common` | 400 | Registro o contraseña nueva rechazados (formato del correo; contraseña de al menos 8 caracteres, como mucho 72 bytes y que no sea de las habituales) |
| `bad_signature` | 400 | Clave de dispositivo: la prueba no está firmada con esa clave (una sexta clave retira la más antigua en lugar de fallar) |
| `invalid_purchase` | 400 · 409 | Compra integrada: la tienda no la confirma (400), o se reembolsó o revocó (409) |
| `invalid_credentials` · `google_invalid` | 401 | Correo o contraseña incorrectos / token de Google no válido |
| `email_taken` · `google_taken` · `name_taken` | 409 | Ya hay una cuenta con ese correo / con esa cuenta de Google / un personaje con ese nombre |
| `room_full` | 409 | La sala ya tiene tantos jugadores como permite el hub (`maxRoomPeers`, `roomLimits`), o no le quedan sitios de espectador; a los que ya están dentro nunca se les rechaza |
| `room_locked` · `room_banned` | 403 | El dueño de la sala cerró la entrada · vetó a esta cuenta en ella |
| `elsewhere` | 409 | Al renovar una plaza: la cuenta está ahora en esa sala en otro dispositivo, o en otra pestaña |
| `not_guest` | 409 | Conversión: la cuenta no es de invitado (o el invitado caducó mientras tanto) |
| `device_limit` · `tab_limit` | 409 | La cuenta ya juega en línea en tantos dispositivos, o en tantas pestañas de este dispositivo, como se permite |
| `too_large` | 413 | Cuerpo por encima del límite |
| `locked` · `rate_limited` | 429 | Bloqueo de login / demasiadas peticiones |
| `provider_unavailable` · `google_disabled` · `guests_disabled` | 400 | Función sin configurar |
| `guests_full` | 503 | El hub ya tiene `max` invitados: regístrate o prueba más tarde |
| `maintenance` | 503 | El servidor está en mantenimiento y esta cuenta no tiene acceso (lee `GET /v1/status` para el mensaje) |
| `internal` | 500 | Algo ha fallado dentro del hub: el detalle está en el registro del servidor, nunca en la respuesta |
| `not_installed` · `php_8.3_required` · `php_64bit_required` | 503 · 500 · 500 | Hub PHP: no se ha ejecutado `install.php` / el PHP del hosting es anterior a 8.3 / el PHP del hosting es de 32 bits (Raspberry Pi OS de 32 bits: usa el de 64) |
| `unavailable` | 503 · 5xx | Base de datos caída (PHP); `HubClient` también lo usa para un 5xx que no es JSON, como la página 502 de un proxy |
| `bad_response` | — | Solo `HubClient`: una respuesta 2xx que no es JSON (no ha contestado el hub) |
| `hub_outdated` | 404 | Solo `HubClient`: el hub no tiene `GET /v1/key` (anterior a la 0.5, sin salas con plazas): actualízalo |
| `timeout` | — | Solo `HubClient`: sin respuesta en `timeoutMs` (30 s por defecto) |

## Comprobar cualquier hub: la suite de conformidad

```ts
import { HubClient } from '@mesh2play/hub';
import { runConformance } from '@mesh2play/hub/server';
const results = await runConformance({ client: () => new HubClient({ url: 'https://api.mijuego.com' }), adminToken });
console.table(results);
```

En este repositorio: `M2P_PHP_HUB=http://127.0.0.1:8787 npx vitest run packages/hub`.

El mismo comando ejecuta también la **prueba diferencial**. Envía las mismas secuencias aleatorias (recibos con valores límite, tienda, intercambios, mercado, contenidos, botín, guardados, amigos) al hub de Node y al de PHP, y exige la misma respuesta a cada petición y el mismo estado final. Pasa en SQLite, MariaDB y PostgreSQL, y la integración continua la ejecuta en cada cambio.

Tres fuzzers en `examples/fuzz` envían peticiones raras a los dos hubs y muestran cualquier 5xx o cualquier respuesta distinta: `query.ts` (todas las rutas GET con cadenas de consulta raras: arrays, repetidos, números enormes), `body.ts` (todas las rutas de escritura con cuerpos raros: UTF-8 inválido, medios caracteres, anidamiento profundo, una marca de orden de bytes) y `auth.ts` (cabeceras `Authorization` raras). Ejecútalos con `M2P_PHP_HUB=http://127.0.0.1:8789 npx tsx examples/fuzz/query.ts`. Lo que encontraron está ahora en `packages/hub/test/edges.test.ts`.

## Lotes de recibos

Los jueces que firman muchos recibos firman **una sola raíz Merkle** para cientos de ellos, en lugar de firmarlos uno a uno. El hub comprueba las firmas de los miembros una vez y solo calcula un hash por recibo, así que los recibos agregados cuestan ~10 veces menos.

```ts
import { signBatch } from '@mesh2play/proof';
const signatures = members.map((m) => signBatch(m.secretKey, m.publicKey, receipts));
const { root, results } = await hub.submitBatch({ receipts, signatures, members: memberKeys });
```

`ReceiptBatcher` encola recibos, sella lotes y reúne firmas hasta tener quórum.

## Edge hubs: señalización cerca de los jugadores

Los sondeos de señalización en reposo son la mayor parte del tráfico del hub. Llévalos a **edge hubs**: servidores pequeños sin base de datos de cuentas, uno o varios por región, que comparten el `secret` del hub ancla. Solo atienden peticiones: el que se enlaza con los jugadores y lleva sus mensajes es [otro programa](/es/guide/edge-hubs), y pueden estar en la misma máquina.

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

**Un hub `edgeOnly` guarda la clave del hub.** `secret` firma todas las sesiones: quien la lea en ese servidor puede entrar en tu hub como cualquier jugador, también como staff. Ponlo solo en una máquina tan protegida como la del hub ancla. Un [edge hub de `@mesh2play/edge`](/es/guide/edge-hubs) tiene en cambio una clave propia, y perderla no da la sesión de nadie.

**Salas de señalización en los edges.** Una sala de señalización vive en un edge, el mismo para todos (`pickEdge(room, edges)`): también la sala de malla del juego `m:<app>`. Las salas con plazas se quedan en el hub ancla, que firma las plazas. Los límites de las salas de señalización se ponen en los edges, donde están las salas.

### Cuándo merece la pena

Es **opcional**: un juego funciona solo con el hub ancla (también PHP en un hosting compartido). Es para clientes que abren sus propias salas de señalización, como arriba: `joinWorld` señaliza por el hub ancla.

**Para qué sirve.** La mayor parte del trabajo de un hub es la señalización: jugadores diciendo que siguen ahí (consultas) y las señales que abren conexiones. Sacarla del hub ancla permite que un hub PHP barato atienda a muchos más jugadores, y un edge de Node responde al momento (espera larga) en lugar de en la siguiente consulta.

| | Sin edge (solo el hub ancla) | Con un edge de Node |
|---|---|---|
| Una conexión que nadie conectado a los dos puede señalizar (las primeras que abre un jugador) | De 1 a 2 s por las consultas de un hub PHP | Unos cientos de ms |
| Conexiones señalizadas a través de otro jugador (del 87 al 99 %, ver [Weave](/es/guide/weave#conexiones-abiertas-por-la-malla)) | Igual: no tocan ningún hub | Igual |
| Carga del hub ancla | Cada consulta de cada jugador (en PHP, ~34 por minuto cada uno en una sala, ~3 en el mundo abierto) | Solo inicios de sesión, plazas y guardados |
| Jugadores a la vez, más o menos | ~200 en salas o ~3.000 en un mundo abierto, en PHP en hosting compartido | ~10.000 por edge de Node pequeño, varios edges uno al lado de otro |

**Lo que cuesta.**
- **Un servidor que mantener.** Un VPS pequeño (unos 5 € al mes) con Node, TLS y NTP, siempre encendido, que comparte el `secret` del hub ancla. Una cosa más que actualizar y vigilar.
- **Un edge por sala.** Todos los de una sala coinciden en el mismo edge (`pickEdge`): un mundo abierto muy grande (`w:<app>`) vive en un solo edge, así que sube su límite de sala allí (`roomLimits: { 'w:': 5000 }`).
- **Tickets.** Cada jugador pide un ticket al hub ancla (15 minutos, se renueva solo); los baneos y las cuentas borradas llegan a los edges en ~10 s con `homeUrl`.

**Cuándo no lo necesitas.** Un juego de salas de pocos jugadores, unos cientos de jugadores a la vez, o uno cuyos jugadores ya se conectan sobre todo entre ellos (la mayoría de las conexiones en una aglomeración lo hacen): basta el hub ancla, y un edge solo añade un servidor. Añádelo cuando lo que te limite sean las consultas al hub ancla, o cuando las primeras conexiones tengan que abrirse más rápido de lo que permiten las consultas de PHP. A los jugadores en redes que bloquean UDP lo que les ayuda es un [edge hub](/es/guide/edge-hubs) o un TURN.

**Señalización con espera larga (long-poll).** El hub de Node mantiene abierta `GET /v1/signal/poll?wait=20` hasta que llega una señal (como mucho `signalWaitMaxMs`, 25 s), así que los saludos WebRTC no esperan a la siguiente consulta y un jugador inactivo cuesta ~3 peticiones por minuto. `HubSignaler` lo usa solo. En PHP hay que activarlo (`'signal_wait_max' => 20`) porque cada consulta en espera ocupa un proceso de PHP: actívalo solo en un VPS o en un edge dedicado, no en un hosting compartido. Como mucho `signal_wait_slots` consultas esperan a la vez (2 por defecto; súbelo hasta unos pocos por debajo del `pm.max_children` de PHP-FPM); las demás se responden al momento y sus jugadores consultan al ritmo normal. Antes de este tope, 300 jugadores esperando en 4 procesos no dejaban ninguno para inicios de sesión, guardados ni `/health`.

Sin espera larga (PHP en un hosting compartido), un jugador sin nada que hacer consulta cada 25 s, y uno que envía una señal pasa a consultar deprisa al momento. Un jugador que ya está en una sala pequeña se entera de que llama un recién llegado solo en su siguiente consulta, y un enlace que no se abre en 20 s se rinde, así que en las salas a las que entra gente (salas de espera, carreras) haz que todos saluden: `greeter: true, greeterPoll: 2000` (30 consultas por minuto mientras esperan, dentro del límite por defecto). Carrera de plataformas lo hace así.

## Conservar los datos: persistencia en Node y archivo del libro de cuentas

**Hub de Node.** Lo guarda todo en memoria. `hub.snapshot()` devuelve todo el estado como texto y `createHub({ restore })` lo vuelve a cargar: cuentas, sesiones, posesiones, recibos y libro de cuentas sobreviven exactamente a un reinicio. `examples/server/dev-hub.ts` lo guarda de forma atómica cada 10 s y al apagarse. La instantánea contiene hashes de contraseñas y datos personales, así que guárdala como una base de datos. Para juegos grandes usa el hub PHP con MariaDB o PostgreSQL.

**Archivar recibos antiguos.** Los recibos finales se acumulan para siempre, aunque las posesiones (saldos, objetos) ya están aplicadas en sus propias tablas. Archivar mueve los recibos antiguos a un fichero comprimido con una raíz Merkle, para poder demostrar cualquier fila más adelante, y conserva solo sus ids, para que un recibo archivado nunca se pueda abonar dos veces. Después, `GET /v1/ledger` indica `archivedBefore`.

```bash
php hub-php/bin/archive.php --days=180 --out=/copias   # PHP: ejecútalo cada mes desde cron
```

```ts
const { count, root, ndjson } = await hub.archive(Date.now() - 180 * 86_400_000); // Node
```

Los dos producen la misma raíz Merkle que `new MerkleTree(filas).root` de `@mesh2play/proof`.

## Capacidad

Medido con `examples/bench/hub-load.ts` en una máquina en la nube de 2 vCPU (con la base de datos en la misma máquina). Los registros e inicios de sesión son a propósito las peticiones caras: cada uno es un hash bcrypt, ~250 ms de un núcleo con coste 12. El hub Node tiene un solo hilo, así que una avalancha (todos volviendo a entrar tras un reinicio) hace cola; PHP la reparte entre sus procesos. Las sesiones duran 7 días y se renuevan solas, así que pasa pocas veces.

| | Sondeo inactivo | Guardado | Recibos firmados uno a uno | Recibos agregados |
|---|---|---|---|---|
| PHP 8.3 + SQLite, 1 proceso | ~530 pet/s | ~285 pet/s | ~970 /s | — |
| PHP 8.3 + MariaDB, 4 workers | ~1.060 pet/s | ~600 pet/s | ~960 /s | ~8.900 /s |
| Hub TypeScript en Node 22, 1 proceso | ~7.000–9.900 pet/s | ~6.000–8.900 pet/s | ~800 /s | ~13.000 /s |

Por esos sondeos, un servidor PHP pequeño (2 vCPU) aguanta unos **20.000 jugadores de un mundo abierto, o 1.800 en salas**; con edge hubs recogiendo los sondeos, el hub ancla solo ve inicios de sesión, guardados y recibos. Mira [Escalar a millones](/es/guide/scaling) para un plan completo.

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
