---
description: "Seguridad y anti-trampas en Mesh2Play: qué se protege y cómo, DDoS y abusos, las IP de los jugadores y una lista de comprobación para producción."
---
# Seguridad y anti-trampas

Regla de oro: **todo lo que viene de un cliente es hostil**.

## Qué protege Mesh2Play y cómo

| Ataque | Defensa | Pieza |
|---|---|---|
| Inventarse oro u objetos | El cliente envía intenciones, nunca resultados | Diseño + `MessageRouter` |
| Speedhack / teletransporte | La autoridad decide el ritmo de movimiento por ticks | tus sistemas ECS |
| Inyectar estado (vida, posición) en partidas P2P | Todos re-simulan desde las entradas; el estado inyectado se sobrescribe | `RollbackSession`, `InputRelay` |
| Mensajes malformados o enormes | Validación Zod + límites de tamaño y de trama | `MessageRouter`, transportes, `FrameReader` |
| Spam / inundación | Cubo de fichas por conexión, faltas, expulsión automática | `TokenBucket`, `MessageRouter` |
| Duplicar objetos | Operaciones «todo o nada», `uid` por objeto | `Inventory` |
| Robo de sesión por XSS | Cookie `HttpOnly` + `SameSite=Lax` | `sessionCookie` |
| CSRF / secuestro de WebSocket entre sitios | Comprobación de `Origin` | `isAllowedOrigin`, `allowedOrigins` |
| Conexiones UDP sin autenticar | Tickets HMAC de 30 s y un solo uso | `TicketIssuer` |
| Fuerza bruta de contraseñas | bcrypt (coste 12) + bloqueo creciente | `AuthService`, `LoginThrottle` |
| Enumerar cuentas | Mismo tiempo y respuesta exista o no el email | `AuthService.login` |
| Robo de cuenta vía Google | Sin fusión automática por email | `loginWithGoogle` |
| Sesiones robadas | Revocación global con `sessionVersion` | `revokeAllSessions` |
| Acciones de jugador falsificadas en P2P | Cada acción firmada con la clave del jugador y numerada | `signInput`, `InputLedger` |
| Azar amañado | Valores del faro sellado como semilla de drops y golpes | `HashChainBeacon`, `seedFrom` |
| Un jugador que miente sobre una cosa compartida que lidera | Los demás también ejecutan cada tick: si uno sale distinto, o hay una acción que nadie firmó, se le sustituye al momento | [`Committee`](/es/packages/verified#committee-una-cosa-compartida-que-llevan-unos-pocos) |
| Un comité entero que se pone de acuerdo en una mentira | Lo que puede dar por hora está limitado; para más, un testigo que sortea el hub, un ancla o jueces; al descubrirse se deshace con todo lo que causó | [Proof-of-Play](/es/guide/proof-of-play) |
| Sobornar o atacar a quienes juzgan | Se sortean en privado: nadie sabe quiénes son hasta que enseñan su papeleta | `sortitionTicket` |
| Jueces Sybil fabricando valor (cuentas alternativas nuevas) | Los jueces necesitan reputación o confianza del operador, cuentas distintas, nunca el beneficiario | `decide` del hub |
| Declarar un valor diminuto para saltarse auditorías | Valor mínimo calculado según lo que mueve el recibo | `economyValues` |
| Auditores perezosos o compinchados | Los auditores necesitan reputación y cuentan una vez; `trustedAuditorsOnly` para auditores del operador | auditorías del hub |
| Inflar la reputación, o quitársela a alguien con avisos falsos | Una opinión por cuenta y nodo, de cuentas con reputación; lo que se diga contra un jugador no le quita nada, solo un veredicto del staff, que puede apelar | [`/v1/reports`](/es/guide/hub#avisos-veredictos-y-apelaciones) |
| Doble gasto, objetos duplicados | Actualizaciones condicionales atómicas, depósito, uids reservados | economía |
| Inundar a otros jugadores / agotar conexiones | Presupuesto por jugador de lo que pasa un repetidor, turnos justos en el líder de un comité, límite y filtro de enlaces, ventana de entradas acotada | `Topic` (`tell`), `Committee`, `PeerLinks`, `Netplay` |
| Pagos falsificados | Webhooks firmados (Stripe o HMAC), comprobación del importe, entrega exactamente una vez | tienda |
| Adelantarse con un recibo con firmas malas | Los recibos rechazados no se recuerdan | recibos del hub |
| Un auditor hostil que tumba o aprueba recibos | Las auditorías son votos; el desacuerdo debe compensarse | auditorías del hub |
| Trucos de desbordamiento o redondeo | Límites por operación y por saldo, comisiones exactas | economía |
| Varios pagos abiertos para saltarse un límite de compra | El límite se vuelve a comprobar al entregar (`over_limit`) | tienda |
| Repetir tiradas de botín renombrando cajas o sin reclamar | Ids de caja estables, una tirada sellada hasta `claimLoot` | `/loot/reveal`, `/loot/claim` |
| Mensajes falsificados o retenidos al bajar por un árbol | Solo se toma lo que firma la raíz; dos árboles, así que un repetidor que retiene cosas está en uno solo de los caminos de cada jugador | `Topic` (`sign`/`verify`), `DualTopic` |
| Un repetidor que falsifica totales al subir | Cada total se comprueba en la raíz contra la clave de su jugador; el hijo del que vino comprueba desde entonces cada total; el que vuelve a falsificar se desconecta y se rechaza 10 minutos | `Topic.add` |
| Un líder falso para una cosa compartida | Una multitud solo sigue a un líder con un mandato firmado por la mayoría del comité anterior | `MandateRoots`, `checkMandate` |
| Aislamiento (eclipse: los Sybil ocupan todas tus conexiones) | Se reserva una cuarta parte de los huecos para las conexiones que abres tú; una conexión que no se abre en 20 s libera su hueco | `PeerLinks({ reserveOutbound, openTimeoutMs })` |
| Fingir un ping bajo para dirigir | Los viajes de ida y vuelta los mide la pila WebRTC de cada jugador; los rangos usan la mediana medida por los jugadores | `PeerLinks.stats`, `measuredRtt`, `rankByRtt` |
| Dos comités para un jefe, para partirlo | Los comités que empezaron por separado se encuentran a través de la multitud y acaban siendo uno; el líder que cede lo firma | `Committee.met`, `MandateRoots.onRival` |

## DDoS y abusos

Mesh2Play reduce la superficie de ataque por diseño, pero un servicio público sigue necesitando un escudo. Esto es lo que ya viene incluido y lo que debes añadir tú:

| Capa | Incluido | Añades tú |
|---|---|---|
| Inundaciones volumétricas (UDP/TCP, Gbps) | — (ninguna librería puede pararlas) | **Cloudflare** (con el plan gratuito basta para empezar) o la protección DDoS de tu hosting delante del hub, los edges y la web |
| Inundaciones HTTP contra el hub | Cubo de tokens por dirección IPv4 o bloque IPv6 /64 (`rate_per_minute`, APCu o BD), límite de 512 KiB por petición, el límite se comprueba antes de cualquier otro trabajo | Reglas de límite / WAF de Cloudflare en `/v1/auth/*`; configura `trusted_ip_headers` para limitar por la IP real |
| Fuerza bruta en el login | bcrypt, respuestas de tiempo constante, bloqueo exponencial por cuenta | CAPTCHA (p. ej. Turnstile) en el registro si ves bots |
| Peticiones caras | Lotes limitados (500 recibos), bandeja de señalización limitada (200 mensajes, 2 min), cargas limitadas (16 KB por señal, 64 KB por guardado) | Mantén estos límites; súbelos solo con mediciones |
| Spam de señalización | Solo claves registradas pueden señalizar; solo a jugadores presentes en la sala; el hub marca el remitente real | Hubs edge por región para repartir la carga |
| Ataques a los jugadores que llevan cosas compartidas | El siguiente miembro de un comité toma el relevo desde el último tick confirmado (`leaseMs`) | Encontrar al atacante (gratis, ver abajo); un relé **TURN** con `privacy: 'relay'` oculta las IP del todo |
| Punto único de fallo | Hubs sin estado; los edges no necesitan BD; los jugadores siguen jugando offline con cadenas de intentos | Varias instancias del hub tras un balanceador; copias de seguridad |

### Las IP de los jugadores sin coste

Una conexión directa siempre muestra la IP de quien envía; solo un relé la oculta, y un relé cuesta ancho de banda o latencia. Por defecto, Mesh2Play hace en cambio que conocer una dirección no sirva de nada, sin coste:

1. **Pocos la conocen.** Solo los jugadores autenticados presentes en la misma sala pueden señalizar a un jugador, así que una dirección llega a los jugadores que tiene cerca, no a internet.
2. **Nadie sabe a quién atacar.** Ningún jugador ejecuta el juego para los demás, y lo que comparten cambia de manos.
3. **Tumbar a uno sirve de poco.** Se paran sus propias cosas; una cosa compartida que llevaba sigue con el siguiente miembro de su comité, cuya dirección quizá no tenga el atacante.
4. **El hub encuentra al atacante.** El hub recuerda qué cuenta señalizó a qué jugador durante 10 minutos, sin direcciones. Un jugador que detecta una inundación llama a `hub.reportAttacked(miClave)`. Cuando tres jugadores, denunciados por tres cuentas distintas con reputación, fueron señalizados por la misma cuenta, el hub la marca como `ddos_suspect` en `/admin/flags` para que el operador la revise y la banee (con hubs edge, en el `/admin/flags` del edge que llevó la señalización). Las denuncias de cuentas nuevas se ignoran, así que nadie puede incriminar a otro jugador.
5. **Un juego puede denunciarlo solo.** `FloodWatch` (en `@mesh2play/weave`) salta cuando la mayoría de los pares pierden la mitad de sus paquetes dos segundos seguidos; un solo par con mala wifi nunca lo dispara. Lo que dirige ese jugador no necesita nada: un comité sustituye a un líder cuyos ticks llegan tarde.

```ts
const watch = new FloodWatch();
setInterval(() => {
  if (watch.sample(estadisticasDePares())) void hub.reportAttacked(miClave);
}, 1000);
```

Para juegos donde no baste, `privacy: 'relay'` con un servidor TURN oculta las direcciones a cambio del ancho de banda del relé y unos milisegundos. Probado entre dos páginas de Chrome a través de coturn (`TURN=turn:127.0.0.1:3478 node examples/browser/e2e/run.mjs`): la conexión se abre y la dirección que usa es la del relé.

### Lista para blindar el hub

- [ ] Proxy de Cloudflare (o equivalente) **activado**; la IP de origen no aparece en ningún sitio (historial DNS, emails, otros subdominios).
- [ ] `trusted_ip_headers => ['CF-Connecting-IP']` solo si el hub es accesible **únicamente** a través de Cloudflare (si no, la cabecera se puede falsificar).
- [ ] Cortafuegos del origen limitado a los rangos de IP de Cloudflare si tu hosting lo permite.
- [ ] APCu activado (límite de peticiones sin escribir en la BD).
- [ ] `install.php` borrado; `src/`, `data/` y `config.php` inaccesibles desde la web (el `.htaccess` incluido lo hace).
- [ ] PHP 8.3 o superior (se recomienda 8.4) y actualizaciones periódicas.
- [ ] Vigila `/v1/health` y el log de errores; alerta ante picos de `429` o `503`.

## Lista de comprobación para producción

- [ ] `SESSION_SECRET` y `TICKET_SECRET` aleatorios, de 32+ caracteres, en variables de entorno.
- [ ] HTTPS/WSS siempre; cookies con `secure: true`.
- [ ] `allowedOrigins` con tus dominios exactos.
- [ ] Cabeceras de seguridad (CSP, HSTS). En Express, `helmet`.
- [ ] Límites de ritmo también en las rutas HTTP de login y registro, por IP.
- [ ] Textos de jugadores (chat, nombres) siempre con `textContent`, nunca `innerHTML`.
- [ ] Transacciones de base de datos para comercio y cualquier movimiento de valor.
- [ ] Registro de auditoría de objetos raros (uid, origen, dueños).
- [ ] Copias de seguridad automáticas de la base de datos.
- [ ] Política de privacidad que explique la exportación y el borrado de datos (`/v1/me/export`, `DELETE /v1/me`) y qué se conserva por fraude o contabilidad.
- [ ] Relay TURN si los pares se conectan directamente (privacidad de IPs).

### Antes de lanzar

- [ ] Hubs edge configurados con la URL del hub principal (`home_url` / `homeUrl`), para que los baneos les lleguen en ~10 s.
- [ ] Señalización con espera larga (`signal_wait_max`) solo en un VPS o un edge dedicado, nunca en un hosting compartido.
- [ ] Compras dentro de la app:
  - La app pone el id de la cuenta en `appAccountToken` / `obfuscatedAccountId`.
  - Las notificaciones de servidor de Apple apuntan a `/v1/store/webhook/apple`.
  - La cuenta de servicio de Google solo tiene los permisos de Play que necesita.
- [ ] Archivo del libro de cuentas programado (`bin/archive.php` desde cron), con copia de seguridad de los archivos.
- [ ] Hub de Node: instantánea guardada periódicamente (como en `dev-hub.ts`), o el hub PHP con una base de datos real.
- [ ] `npm run load` contra tu hub de pruebas, desde varias máquinas y con el número de jugadores que esperas.
- [ ] Token de administración cambiado después de instalar, y fuera del cliente y del repositorio.

## Lo que ninguna librería puede hacer por ti

- **Bots** que juegan con el cliente legítimo: detecta patrones en el servidor (horas seguidas, rutas idénticas…).
- **Fugas de información**: lo que envíes al cliente, lo verá. Envía solo lo necesario (el AOI hace casi todo el trabajo).
- **Errores de lógica** de tu juego: cubre las reglas de economía con tests.
