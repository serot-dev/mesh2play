---
description: "Todas las opciones del hub de Mesh2Play, en PHP y en Node, cómo se guardan sus datos, privacidad y cómo empezar con la confianza."
---
# Configurar el hub

**Las mismas opciones en los dos hubs**: `config.php` en PHP, el argumento de `createHub` en Node. Todas tienen un valor seguro para empezar. Las primeras que conviene poner son estas:

| Pon | Para que |
|---|---|
| `secret` | Nadie pueda entrar como otra persona. Largo, al azar y nunca en el repositorio. El instalador de PHP lo crea |
| `allowedOrigins` | Solo tu web use tu hub desde un navegador |
| `roomTypes` | Tus salas tengan el tamaño y la visibilidad que quieres |
| `committeeValuePerHour` | La gente pueda ganar algo en grupo: `0`, el valor de partida, no acepta nada |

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
| `witnessedValuePerHour` (lo mismo para un recibo que firmó también un [testigo](/es/guide/proof-of-play#quien-vigila-al-comite): un jugador que el hub sorteó para vigilar la cosa; no queda en espera; `0`: el hub no sortea ninguno) | `witnessed_value_per_hour` | `0` |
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
| `currencies` · `exchange` · `markets` (mira [Comercio](/es/guide/trading#monedas)) | `currencies` · `exchange` · `markets` | cualquier moneda, sin cambios, un mercado `global` |
| `lowerIsBetter` (tableros donde gana la puntuación más baja; nombres o `prefijo*`) | `lower_is_better` | `[]` |
| `committeeSpaces` (espacios compartidos que escribe un comité, `'sleep'` para lo que guardó al dormirse una cosa de `World` que nadie lleva: un jugador sin reputación puede escribir un valor firmado por las claves de dos cuentas como mínimo, ninguna invitada, baneada ni de un dispositivo retirado, cada una firmando `{ t: 'm2p.shared', space, key, version, data }`; cada cuenta firmante, 30 escrituras por minuto como mucho allí; la misma confianza que el botín de un comité) | `committee_spaces` | `[]` |
| `committeeKeepDays` (días que se guarda un valor de un espacio de comité desde que se escribió por última vez; después se lee como si nunca se hubiera escrito) | `committee_keep_days` | `90` (`0`: para siempre) |
| `committeeBoards` (clasificaciones donde un comité puede poner una marca: los tiempos de una carrera firmados por quienes la corrieron, dos cuentas como mínimo además de su jugador; solo para clasificaciones que no dan nada de valor; cien por hora para cada jugador, aparte de su botín; nombres o `prefijo*`) | `committee_boards` | `[]` |
| `sumBoards` (tableros que suman, bajas o los puntos de una temporada: cada recibo `score` final suma su puntuación, un número entero de 1 a 10^12, una vez; un total nunca pasa de 2^53 − 1; nombres o `prefijo*`) | `sum_boards` | `[]` |
| `maxOpenTrades` · `maxOpenListings` (ofertas enviadas / anuncios abiertos por cuenta) | `max_open_trades` · `max_open_listings` | `50` · `500` |
| `guildMaxMembers` (miembros por gremio; `0` = sin límite) | `guild_max_members` | `500` |
| `guests` (`ttlDays`, `perIpPerHour`, `max`; mira [Invitados](/es/guide/accounts#invitados)) | `guests` (`ttl_days`, `per_ip_per_hour`, `max`) | desactivado · activado: 7 días · 5 · `100000` |
| `roomTypes` (tipos de sala: `max`, `spectators`, `visibility`, `guests`, `holdSeconds`, `reserved`, `persistent`; mira [Salas con plazas](/es/guide/rooms#lo-que-garantiza-el-hub)) | `room_types` (`hold_seconds`) | un tipo `default`: 8 jugadores, todas las visibilidades |
| `maxRoomPeers` (jugadores presentes a la vez en una sala) · `roomLimits` (otros límites por el principio del nombre de la sala, gana el más largo; p. ej. `{ 'race-': 8 }`) | `max_room_peers` · `room_limits` | `64` · `m:` y `w:` 1.000, `r:` el mayor de los `roomTypes` |
| `edges` (tus [edge hubs](https://github.com/serot-dev/mesh2play/tree/main/packages/edge), opcionales: `url`, `key` y `region` de cada uno; se dan a los jugadores con los STUN) | `edges` | ninguno |
| `iceServers` (STUN/TURN para los jugadores, `GET /v1/ice`) · `turn` (`urls`, `secret`, `ttl`: tu TURN con contraseñas que caducan, añadido como plan B) · `turnProvider` (`cloudflareTurn({ keyId, apiToken, ttl })`: TURN de la API de un proveedor, por jugador) | `ice_servers` · `turn` · `turn_provider` (`provider`, `key_id`, `api_token`, `ttl`) | STUN públicos gratuitos (Cloudflare, Google) · ninguno (12 h si se pone) · ninguno (4 h si se pone) |
| `economyPolicy` (tu regla para compras, anuncios, pujas, intercambios y cambios; mira [Comercio](/es/guide/trading#tus-propias-reglas)) | `economy_policy` | — |
| `chatLimits` (`maxLength`, `perMinute`, `keep`, `keepDays`) | `chat_limits` | 500 caracteres · 30 por minuto · 200 guardados · 30 días |
| `maxItems` (objetos que puede tener una cuenta; comprar e intercambiar por encima falla, lo ganado y lo pagado nunca; `0` = sin límite) | `max_items` | `100000` |
| `staffRoles` (rol → permisos) | `staff_roles` | `admin: *` · `gm` · `moderator` (mira [Gestionar el juego](/es/guide/operations#roles-de-staff)) |
| — | `data_dir`, `google_jwks` | — |

Límites fijos, iguales en los dos: cuerpos de petición de 512 KiB (rutas JSON 64 KiB, partidas guardadas y compras 80 KiB), 10 000 avisos de administración guardados, 16 ramas sin conexión por checkpoint.

## Arrancar la confianza

Un juego nuevo aún no tiene reputación. Empieza con un `committeeValuePerHour` bajo: lo que da una hora normal de juego. Para más, deja que el hub sortee testigos (`witnessedValuePerHour`), pon un [edge hub](https://github.com/serot-dev/mesh2play/tree/main/packages/edge) o marca unas pocas máquinas tuyas como jueces de confianza ([Proof-of-Play](/es/guide/proof-of-play)). Si hay valor con dinero real, mantén `trusted_auditors_only` activado.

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

## Privacidad (RGPD)

- `GET /v1/me/export` devuelve todo lo que se guarda del jugador: cuenta, guardado, posesiones, pedidos, intercambios, amigos, gremio, libro de cuentas, sus veredictos y lo que avisó.
- `DELETE /v1/me` (cuerpo `{ "confirm": "DELETE", "password": "…" }`) borra los datos personales (email, hash de la contraseña, id de Google, claves, guardado, amigos, gremio, posesiones, ofertas abiertas, y sus puntuaciones en las clasificaciones cuando el juego puntúa por id de cuenta o por clave) y revoca todas las sesiones. El id seudónimo de la cuenta solo queda dentro de recibos y pedidos, que se conservan como registros antifraude y contables: indícalo en tu política de privacidad.

## Si algo falla, y qué sigue

- Un cambio no hace nada: en Node, reinicia; en PHP, algunos hostings guardan el archivo viejo un minuto.
- Sigue con [STUN y TURN](/es/guide/turn) y [el panel](/es/guide/operations).
