# @mesh2play/hub

El servidor mínimo y opcional: contrato HTTP (`/v1`), cliente tipado, implementación de referencia y suite de conformidad. Un juego importa el cliente de `@mesh2play/hub`; quien monta un hub, el propio hub y sus herramientas de `@mesh2play/hub/server` (así ningún jugador lo descarga). La edición PHP para hosting compartido está en `hub-php/`. Lee [El hub](/es/guide/hub) para la instalación y la lista completa de endpoints.

```bash
npm i @mesh2play/hub
```

## Cliente

```ts
import { HubClient, HubError } from '@mesh2play/hub';

const hub = new HubClient({ url: 'https://api.mijuego.com' });
await hub.login('ana@mail.com', 'una-buena-clave');   // guarda el token
await hub.registerKey(device.secretKey, device.publicKey);
try {
  await hub.save(3, data);
} catch (e) {
  if (e instanceof HubError && e.code === 'conflict') recargarYFusionar();
}
```

### La hora del hub

El reloj de un dispositivo puede ir mal segundos o días (los jugadores lo cambian para saltarse una espera). `HubClock` da a cada dispositivo la hora del hub: `sync()` pregunta al hub unas cuantas veces y se queda con la respuesta más rápida, y desde ahí el reloj avanza con el reloj monótono del dispositivo, al que no le afecta cambiar la fecha.

```ts
import { HubClock } from '@mesh2play/hub';

const clock = new HubClock(hub);
await clock.sync();                        // al arrancar el juego (y cada pocos minutos)
clock.now();                               // ms desde 1970, igual en todos los dispositivos (± clock.uncertainty)
if (calendar.isOn('double_xp', clock.now())) exp *= 2;
```

Úsalo para eventos de mundo, reinicios diarios, cuentas atrás, el inicio de una partida: todo lo que deba pasar en el mismo momento en todas las pantallas. Míralo en [Eventos de mundo con la hora del hub](/es/examples/concepts/events).

## Hub de referencia

Funciona donde funcionen manejadores estilo `fetch` (Node, Bun, Deno, Workers):

```ts
import { createHub, toNodeHandler, withClientIp } from '@mesh2play/hub/server';
import { createServer } from 'node:http';

const hub = createHub({ secret: process.env.HUB_SECRET!, adminToken: process.env.ADMIN_TOKEN, allowedOrigins: ['https://mijuego.com'] });
createServer(toNodeHandler(hub.fetch)).listen(8080);
```

En un servidor público, da 30 s a cada petición para llegar (`server.requestTimeout = 30_000; server.headersTimeout = 10_000`, como hace `examples/server/dev-hub.ts`): Node espera 5 minutos por defecto, y un cliente que envía un byte cada vez ocupa memoria todo ese tiempo.

En otros entornos, dile al hub la dirección de cada cliente (limita peticiones por dirección; sin ella todos los clientes comparten un mismo límite):

```ts
// Bun
Bun.serve({ port: 8080, fetch: (req, server) => hub.fetch(withClientIp(req, server.requestIP(req)?.address)) });
// Deno
Deno.serve({ port: 8080 }, (req, info) => hub.fetch(withClientIp(req, info.remoteAddr.hostname)));
```

Bun y Deno se prueban como Node: la suite de conformidad, las suites de entradas hostiles, las tormentas y los fuzzers pasan en los dos.

**Cloudflare Workers:** no con `export default { fetch: hub.fetch }`. Cloudflare ejecuta un Worker en muchos aislados a la vez y los para cuando quiere, y el hub guarda su estado en memoria: cada aislado tendría sus propias cuentas y salas, y las olvidaría. Pon el hub en un único Durable Object, que guarda una instantánea en su almacenamiento: `examples/server/cloudflare-worker.ts` lo hace (con `trustProxyHeaders: true`, porque Cloudflare pone `cf-connecting-ip`, y el `wrangler.toml` que hay que usar). Probado en workerd (Miniflare): la suite de conformidad pasa, y una cuenta creada antes de un reinicio puede iniciar sesión después. Un Durable Object atiende todas las peticiones desde una región: vale para juegos pequeños.

Guarda el estado en memoria y sobrevive a los reinicios con `hub.snapshot()` / `createHub({ restore })` (consulta [Conservar los datos](/es/guide/hub#conservar-los-datos-persistencia-en-node-y-archivo-del-libro-de-cuentas)). Úsalo para desarrollo, tests y despliegues pequeños; los juegos grandes usan el hub PHP con base de datos.

## Suite de conformidad

```ts
import { runConformance } from '@mesh2play/hub/server';
const results = await runConformance({ client: () => new HubClient({ url }), adminToken });
```

Unas cien comprobaciones, las mismas para cualquier hub: cuentas y claves, señalización, salas con plazas, guardados, recibos y auditorías, la economía y deshacerla, avisos, veredictos y apelaciones, loot sellado, amigos, gremios, mensajes, invitados, staff y privacidad. Cada parte que tenga tu hub se enciende con su opción (`ConformanceOptions`).

## Lotes de recibos y hubs edge

```ts
await hub.submitBatch({ receipts, signatures, members });   // firmas de signBatch
const edgeUrl = pickEdge(room, edgeUrls);                    // hashing de rendezvous
const edge = await hub.edge(edgeUrl);                        // renueva el ticket ante un 401
createHub({ secret, edgeOnly: true });                       // hub edge: solo health y señalización
```

`HubClientOptions.refreshToken` permite a cualquier cliente renovar su token una vez ante un `401` y reintentar. `timeoutMs` (30 s por defecto; las esperas largas suman su espera) corta con `HubError('timeout')` una petición que el hub nunca responde.

## Mundos y libro de cuentas

```ts
await hub.worlds();                              // { worlds: [{ id, name, region, capacity, online, full }] }
await hub.ledger({ player, after, limit });      // { entries: [{ seq, id, receipt }], cursor }
createHub({ secret, worlds: [{ id: 'eu1', name: 'Europa 1', region: 'eu', capacity: 5000 }] });
```

## Economía

```ts
await hub.assets(account?);                       // { balances, items }
await hub.shop(); await hub.buy(sku);
await hub.offerTrade({ to, give, get, ttlMs }); await hub.acceptTrade(id); await hub.cancelTrade(id); await hub.trades();
await hub.sell(uid, { currency, amount }); await hub.market({ kind }); await hub.buyListing(id); await hub.cancelListing(id);
await hub.contents(contenedorUid); await hub.setContents(contenedorUid, version, entries); // casas, coches, bases, cofres…
await hub.store(); await hub.checkout(productoId, 'stripe'); await hub.orders();          // tienda con dinero real
await hub.adminGrant(adminToken, accountId, { add, items, entitle });
createHub({ secret, catalog: [...], marketFeeBp: 500, tradeTtlMs: 600_000, store: { products, stripe, webhookSecret } });
```

Los recibos finales `grant` / `consume` / `modify` actualizan saldos, objetos, atributos y derechos automáticamente. Mira las recetas Comercio y mercado, Construcción, casas y mejoras, y Tienda con dinero real.

## Servicios sociales y del mundo

| Necesidad | `HubClient` | Receta |
|---|---|---|
| Personajes | `characters`, `createCharacter`, `renameCharacter`, `deleteCharacter`, `loadCharacter`, `saveCharacter` | [Personajes](/es/recipes/characters) |
| Emparejamiento | `findMatch`, `matchStatus`, `matchRoom`, `cancelMatch` | [Emparejamiento](/es/recipes/matchmaking) |
| Grupos | `createParty`, `party`, `inviteToParty`, `joinParty`, `leaveParty`, `kickFromParty`, `promoteInParty` | [Emparejamiento](/es/recipes/matchmaking#grupos) |
| Salas con amigos | `invite`, `invites`, `dismissInvite` | [Salas con amigos](/es/recipes/rooms) |
| Mensajes | `sendMessage`, `sendGuildMessage`, `sendPartyMessage`, `sendChannelMessage`, `messages` | [Chat](/es/recipes/chat) |
| Un mundo que se queda | `sharedGet`, `sharedPut`, `sharedList` | [Un mundo compartido persistente](/es/recipes/shared-world) |
| Operador | `adminMe`, `adminAccount`, `adminTrust`, `adminBan`, `adminGrant`, `adminUndo`, `adminRestore`, `adminFlags`, `adminOnline` | [El hub](/es/guide/hub) |
| Noticias, eventos y configuración | `publications`, `claimGift`, `claimedGifts`; `adminPublish`, `adminWithdraw`, `adminPublications` | [Llevar el juego](/es/guide/operations#noticias-eventos-y-configuracion) |
| Avisos, veredictos y apelaciones | `report`, `verdicts`, `bans`; `adminReports`, `adminVerdict`, `adminVerdicts`, `adminAppeal` | [El hub](/es/guide/hub#avisos-veredictos-y-apelaciones) |

## Cuentas en un servidor propio

Registro, email y contraseña, entrada con Google y sesiones para un servidor propio, sin hub: con cualquier framework (Express, Fastify, Hono, Cloudflare Workers…). El hub ya hace todo esto: un juego con hub no lo necesita.

### AuthService

```ts
import { AuthService, MemoryAccountStore } from '@mesh2play/hub/server';

const auth = new AuthService({
  store: new MemoryAccountStore(),            // tu implementación en producción
  sessionSecret: process.env.SESSION_SECRET!, // ≥ 32 caracteres
  googleClientId: process.env.GOOGLE_CLIENT_ID,
});

await auth.register(email, password);     // { ok, account, token } | { ok: false, error }
await auth.login(email, password);
await auth.loginWithGoogle(credential);   // ID token del botón de Google
await auth.authenticate(token);           // Account | null
await auth.revokeAllSessions(accountId);  // cerrar sesión en todos los dispositivos
await auth.changePassword(id, actual, nueva);
```

Códigos de error estables para traducir en el cliente: `invalid_email`, `too_short`, `too_long`, `too_common`, `email_taken`, `invalid_credentials`, `locked` (con `retryAfterMs`), `banned`, `google_disabled`, `google_invalid`.

### Seguridad incluida

- **bcrypt** con coste 12; se rechazan contraseñas de más de 72 bytes (límite de bcrypt) y las muy comunes.
- **Sin enumeración de cuentas**: el login tarda lo mismo y responde lo mismo exista o no el email.
- **Bloqueo creciente** tras 5 fallos: 1 min, 2, 4… (`LoginThrottle`).
- **Google**: tokens verificados contra las claves públicas de Google, con audiencia y emisor.
- **Sin fusión automática** de una cuenta de Google con una de email existente (evita robos de cuenta).
- **Revocación** mediante `sessionVersion`.

### Cookies y CSRF

```ts
res.setHeader('Set-Cookie', sessionCookie('sid', token, { secure: true, maxAgeSeconds: auth.sessions.ttlSeconds }));
const sid = readCookie(req.headers.cookie, 'sid');
res.setHeader('Set-Cookie', clearCookie('sid', true));   // cerrar sesión
if (!isAllowedOrigin(req.headers.origin, ['https://mijuego.com'])) return res.status(403);
```

### Botón de Google en el cliente

```html
<script src="https://accounts.google.com/gsi/client" async></script>
<div id="g_id_onload" data-client_id="TU_CLIENT_ID" data-callback="onGoogle"></div>
<div class="g_id_signin"></div>
<script>
  function onGoogle(r) {
    fetch('/api/auth/google', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ credential: r.credential }) });
  }
</script>
```

Crea el Client ID en Google Cloud Console → APIs y servicios → Credenciales → ID de cliente OAuth (aplicación web) y añade tu dominio como origen autorizado.

### Tu base de datos

Implementa `AccountStore` (5 métodos). Ejemplo con PostgreSQL:

```sql
CREATE TABLE accounts (
  id UUID PRIMARY KEY, email TEXT UNIQUE, password_hash TEXT, google_sub TEXT UNIQUE,
  session_version INT NOT NULL DEFAULT 0, banned BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

`create` debe devolver `null` cuando salte la restricción única (código `23505` en Postgres).

## Otras utilidades

| Export | Para qué sirve |
|---|---|
| `HUB_API_VERSION` | Versión de la API, el prefijo de las rutas (`/v1`). |
| `keyProof(accountId)` | Mensaje que firma un dispositivo para demostrar que posee la clave que registra. |
| `Receipt`, `ReceiptSignature` | Tipos de un recibo de Proof-of-Play y de una firma suya (reexportados de `@mesh2play/proof`). |
| `DEFAULT_STAFF_ROLES` | Roles de staff por defecto (`admin`, `gm`, `moderator`) y lo que puede hacer cada uno; pasa los tuyos en `staffRoles`. |
| `verifyBans(hubKey, list)`, `bannedBy(list, key, now)`, `banMark(key)` | Si una lista de quién no puede jugar (`hub.bans()`) la firmó el hub, la traiga quien la traiga; si una clave está en ella; y cómo se escribe una clave ahí. `World` hace todo esto. |
| `Published` | Lo que publicó el staff, en una pantalla: toma el documento del hub (del hub o de otro jugador), lo comprueba y da las noticias, avisos, eventos y configuración para este jugador, cada uno a su hora. `World` lleva uno (`world.published`). |
| `verifyPublications(hubKey, doc)`, `isFor(publication, reader)`, `textIn(texts, language)`, `PUBLICATION_RULES` | Sus partes: si el hub firmó el documento, si una publicación es para un jugador, su texto en un idioma; y los límites, los mismos que en el hub PHP. |
| `verifyDraw(hubKey, draw, thing, now)`, `WITNESS_RULES` | Si el hub sorteó estos [testigos](/es/guide/how-it-works#quien-vigila-al-comite) para esa cosa (`hub.drawWitnesses(room, thing)`), y sus límites, los mismos en el hub PHP. `World` hace todo esto. |
| `JUSTICE_RULES` | Límites de avisos, veredictos y apelaciones (cuántos se guardan, caracteres, cuánto vale una apelación firmada), los mismos en el hub PHP. |
| `ECONOMY_RULES` | Patrones de validación y límites de la economía (ids de moneda y objeto, tamaño de atributos, duración de subastas), compartidos con el hub PHP. |
| `verifyStripeSignature(header, body, secret, now)`, `hmacHex` | Comprueban la firma de un webhook de Stripe (HMAC-SHA256 con ventana de tiempo). |
| `GooglePlay`, `verifyAppleTransaction(jws, options)`, `verifyAppleJws`, `APPLE_ROOT_G3_SHA256` | En `@mesh2play/hub/iap`: las comprobaciones de una compra en la App Store o Google Play, para una tienda propia. El hub las hace por sí solo (mira [Tienda con dinero real](/es/recipes/store)). |
| `IapOptions`, `AppleIapOptions`, `GoogleIapOptions`, `VerifiedPurchase` | Configuración y resultado de la verificación de compras in-app (App Store, Google Play). |
| `hashPassword(pw)` / `verifyPassword(pw, hash)` | Hash bcrypt y comprobación en tiempo constante, para tu propio login fuera de `AuthService`. |
| `checkPasswordPolicy(pw, min?)` | Devuelve por qué se rechaza una contraseña (`too_short`, `too_long`, `too_common`) o `null`. |
| `SessionTokens` | Tokens de sesión firmados y con caducidad: `issue(accountId, sessionVersion)` y `verify(token)` (`null` si no vale). |
| `verifyGoogleIdToken(token, clientId)` | Comprueba un ID token de Google Sign-In y devuelve la identidad, o `null`. |

[API completa (en inglés) →](/api/)
