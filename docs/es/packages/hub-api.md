---
description: "La API HTTP del hub de Mesh2Play, versión 1: todos los endpoints, todos los errores, lotes de recibos y la suite de conformidad."
---
# API HTTP del hub

La misma en el hub PHP y en el de Node. Desde TypeScript, `HubClient` ([@mesh2play/hub](/es/packages/hub)) tiene un método para cada uno.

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
| `POST /v1/auth/edge` | Un [edge hub](https://github.com/serot-dev/mesh2play/tree/main/packages/edge) de `edges` entra con su clave: una cuenta propia, sin correo ni contraseña |
| `GET /v1/ice` | Los edge hubs del juego, si tiene, y los servidores STUN/TURN para las conexiones directas de los jugadores (con sesión), el TURN con una contraseña propia que caduca: ver [Conectar jugadores por internet](/es/guide/turn#que-hace-cada-uno-y-como-ponerlo) |
| `GET /v1/key` | La clave pública Ed25519 del hub: con ella se firman plazas y expulsiones |
| `POST /v1/rooms` · `POST /v1/rooms/join` · `POST /v1/rooms/quick` (`type`) · `POST /v1/rooms/match` (`type`) · `GET /v1/rooms?type=` | Salas con plazas: crear, entrar con código o enlace (o esperar), partida rápida, la sala de la partida en la que está esta cuenta, listar las públicas (filtros `s.<ajuste>=`); mira [Salas con plazas](/es/guide/rooms#lo-que-garantiza-el-hub) |
| `GET /v1/rooms/:id` · `POST /v1/rooms/:id/seat`, `/leave`, `/kick`, `/lock`, `/transfer`, `/settings`, `/invite`, `/link` | Una sala para sus miembros: renovar la plaza, salir; lo que hace el dueño; enlaces de invitación |
| `GET /v1/admin/rooms` · `POST /v1/admin/rooms/close` | Equipo: todas las salas, cerrar una (permiso `rooms`) |
| `POST /v1/signal/attacked` | Un jugador denuncia una inundación contra una de sus claves (requiere reputación); mira [Seguridad](/es/guide/security#las-ip-de-los-jugadores-sin-coste) |
| `POST /v1/signal/witness` | Testigos para una cosa compartida, sorteados entre los ordenadores presentes en una sala y firmados (los pide `World`; [cómo](/es/guide/proof-of-play#quien-vigila-al-comite)) |
| `GET`/`PUT /v1/save` | Partida en la nube con versiones optimistas |
| `GET`/`POST /v1/characters` · `POST /v1/characters/:id/rename` · `DELETE /v1/characters/:id` · `GET`/`PUT /v1/characters/:id/save` | Personajes de la cuenta (tope `maxCharacters`), cada uno con nombre único y guardado propio; mira [Cuentas y personajes](/es/guide/accounts) |
| `POST /v1/receipts` · `POST /v1/receipts/batch` · `GET /v1/receipts/:id` · `POST /v1/audits` | Recibos Proof-of-Play (sueltos o agregados) y auditorías |
| `POST /v1/edge/relay` | Lo que un [edge hub](https://github.com/serot-dev/mesh2play/tree/main/packages/edge) pide por todos sus jugadores en una petición: quién entra en una sala, sigue o sale, las señales que envían y las que les esperan, y quién hay en cada sala. Por cada jugador se habla con el `pass` que le dio `GET /v1/ice` (15 minutos) |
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
| `GET /v1/admin/accounts?q=&is=&after=&limit=` | Las cuentas, primero las más nuevas, 100 por página como mucho: aquellas cuyo correo, id o nombre de un personaje empieza por `q` (o con esa clave de dispositivo); `is`: `roles`, `banned` o `muted` (permiso `accounts`; `is=roles`, también con `roles`) |
| `GET /v1/admin/roles` | Los roles de staff de este hub, y qué puede hacer cada uno (permiso `roles`) |
| `GET /v1/admin/edges` | Cada edge hub de `edges`: si está en el juego (`up`), cuándo preguntó por última vez (`seen`), desde cuándo está en marcha, los jugadores y salas que lleva, y cuántos hay a la vez con su clave (`copies`) (permiso `flags`) |
| `POST /v1/admin/grant` | Concesiones de soporte / compensación (token de administrador o staff con `grant`) |
| `POST /v1/admin/trust` | Marca una clave como juez/auditor de confianza del operador (token de administrador o staff con `trust`) |
| `POST /v1/admin/resolve` | Resolver a mano un recibo en disputa o pendiente (token de administrador o staff con `resolve`) |
| `POST /v1/admin/undo` | Deshacer recibos con todo lo que causaron: `{ receipts: [ids] }` (100 como mucho) o `{ account, since }` (de 100 en 100, `more` dice si quedan), con `preview` y `take` (token de administrador o staff con `undo`; ver [Deshacer lo que causó una trampa](/es/guide/operations#deshacer-lo-que-causo-una-trampa)) |
| `GET /v1/me/export` · `DELETE /v1/me` | Exportación de datos y borrado de cuenta (RGPD) |
| `GET /v1/nodes/:key` · `POST /v1/reports` | Reputación de nodos; lo que un jugador dice de otro ([una pista, nunca una condena](/es/guide/operations#avisos-veredictos-y-apelaciones)) |
| `POST /v1/appeals` · `GET /v1/bans` | Los veredictos de un jugador, y su apelación, firmada con la clave de su dispositivo (también baneado); quién no puede jugar, firmado por el hub |
| `POST /v1/admin/restore` | Devuelve recibos deshechos: `{ receipts: [ids] }`, 100 como mucho (permiso `undo`) |
| `GET /v1/admin/reports` · `/verdicts` · `POST /v1/admin/verdict` · `/appeal` | Qué se dice de quién, qué se decidió y las respuestas a las apelaciones (permiso `judge`) |
| `GET /v1/beacon` | Faro de cadena de hashes: un valor por minuto, `epoch` de 1 a 10.080, y cada semana (`season`) una cadena nueva con su propio `commitment` (usa drand para aleatoriedad pública) |
| `POST /v1/loot/reveal` · `POST /v1/loot/claim` | Semilla de loot sellado (igual hasta reclamarla) |
| `POST /v1/offline/sync` | Cabeza de la sesión offline (detección de repeticiones) |
| `GET /v1/leaderboards/:id` | Clasificaciones (con recibos `score` finales; el mejor de cada jugador, o el menor en los tableros de `lowerIsBetter`, como los tiempos de vuelta, o la suma en los tableros de `sumBoards`, como las bajas): una fila por jugador, juegue en el dispositivo que juegue, con el nombre (`name`) de su primer personaje; `mine` es la marca y el puesto de quien pregunta, salga o no en la lista |
| `GET`/`POST`/`DELETE /v1/friends[/:id]` · `POST /v1/friends/:id/block` | Amigos (≤ 100 solicitudes enviadas pendientes, ≤ 500 recibidas, ≤ 1000 amigos); para el jugador bloqueado, un bloqueo parece una cuenta que no existe |
| `POST`/`GET /v1/party` · `POST /v1/party/invite`, `/join`, `/leave`, `/kick`, `/lead` | Grupos: un líder, su propia sala, entran juntos en la cola; mira [Emparejamiento](/es/guide/rooms#grupos) |
| `POST`/`GET /v1/messages` | Mensajes a amigos, a tu gremio, a tu grupo y a canales públicos (`?channels=global`), guardados para quien los lee; mira [Chat](/es/guide/chat) |
| `GET`/`PUT /v1/shared/:space/:key` · `GET /v1/shared/:space` | Datos compartidos con versión (un mundo persistente); mira [Guardar y compartir un espacio](/es/guide/shared-world). En un espacio de `committeeSpaces`, un `PUT` con `signed` (las firmas de dos cuentas) de un jugador sin reputación |
| `POST`/`GET`/`DELETE /v1/match` | Emparejamiento: un ticket por cuenta, cerca en habilidad, respetando bloqueos; llena, o con `min` jugadores tras `waitSeconds`; mira [Salas y emparejamiento](/es/guide/rooms) |
| `GET`/`POST /v1/invites` · `DELETE /v1/invites/:id` | Invitaciones a sala entre amigos (una por amigo, 10 minutos); mira [Salas y emparejamiento](/es/guide/rooms) |
| `POST /v1/guilds`, `/guilds/:id/join`, `/leave` · `GET /v1/guilds/:id` | Gremios |
| `POST /v1/admin/ban` (`until` para un baneo temporal) · `/mute` · `/kick` · `GET /v1/admin/flags` · `/log` · `/online` | Moderación y quién está conectado (también la página `/admin`): el token de administrador o una sesión de staff con el permiso; mira [El panel y el día a día](/es/guide/operations) |
| `POST /v1/admin/roles` · `POST /v1/admin/status` · `GET /v1/status` | Roles de staff; mantenimiento, la versión más nueva del cliente, cuándo se publicó algo o se vetó a alguien por última vez, y cómo puede entrar un jugador (`signIn`: `guests`, y `google` con el id de cliente) (`GET /v1/status` público; los sondeos y `/health` llevan su revisión como `st`) |
| `GET /v1/publications[?have=]` · `POST /v1/publications/claim` · `GET /v1/publications/claimed` | [Noticias, eventos y configuración](/es/guide/operations#noticias-eventos-y-configuracion), firmados por el hub (`have`: la hora del documento que tienes; la lista se omite mientras es la misma); reclamar un regalo, una vez por cuenta |
| `GET`/`POST /v1/admin/publications` · `DELETE /v1/admin/publications/:id` | Lo que está publicado, espera o terminó; publicar; terminar una (permiso `announce`; la configuración, `config`; un regalo, además `grant`) |

Los errores siempre son `{"error": "<código>"}` con un estado HTTP con sentido (`400`, `401`, `403`, `404`, `409`, `413`, `429`).

## Errores

| Código | Estado | Significado |
|---|---|---|
| `bad_request` | 400 | Cuerpo o parámetros no válidos (un número en la consulta que no es entero, un parámetro de ruta con codificación porcentual o UTF-8 no válidos) |
| `unauthorized` | 401 | Token o firma ausente, inválido o caducado |
| `forbidden` · `banned` · `muted` | 403 | No permitido (no eres el dueño, autoauditoría) · la cuenta está baneada (`account`: cuál, `HubError.more`; puede [apelar](/es/guide/operations#avisos-veredictos-y-apelaciones)) · silenciado por un moderador (solo mensajes) |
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

## Lotes de recibos

Los jueces que firman muchos recibos firman **una sola raíz Merkle** para cientos de ellos, en lugar de firmarlos uno a uno. El hub comprueba las firmas de los miembros una vez y solo calcula un hash por recibo, así que los recibos agregados cuestan ~10 veces menos.

```ts
import { signBatch } from '@mesh2play/proof';
const signatures = members.map((m) => signBatch(m.secretKey, m.publicKey, receipts));
const { root, results } = await hub.submitBatch({ receipts, signatures, members: memberKeys });
```

`ReceiptBatcher` encola recibos, sella lotes y reúne firmas hasta tener quórum.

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
