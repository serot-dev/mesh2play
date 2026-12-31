---
description: "Lleva una app de Mesh2Play en el día a día: versiones nuevas, mantenimiento, noticias y eventos, equipo, moderación, denuncias y deshacer lo que ganó una trampa."
---
# El panel y el día a día

**Tendrás** un panel en tu hub, también para el móvil, para ver quién está, publicar noticias y resolver denuncias.

<Drawing name="operate" />

## La página del staff

Abre `/admin` en tu hub (`https://tu-hub/admin`, también desde una subcarpeta; pensada también para el móvil) y entra con una cuenta de staff, para que el registro diga quién hizo qué, o con el token de administrador. La página no guarda nada en el navegador: al cerrarla, sales. Cada uno ve solo lo que permiten sus roles:

| Pestaña | Qué hace | Permiso |
|---|---|---|
| Conectados | Cada sala, sus jugadores y cómo está conectado cada uno; y cada [edge hub](/es/guide/scaling#edge-hubs), si tienes: si funciona, desde cuándo y cuántos juegan a través de él | `flags` |
| Avisos | Qué dicen jugadores y comités de quién, primero los que tienen más de cuentas con reputación | `judge` |
| Apelaciones | Quién apeló y por qué: estaba bien, o estaba mal y se le devuelve todo | `judge` |
| Cuentas | Todas, primero las más nuevas: busca por el principio de un correo, del nombre de un personaje o de un id, o muestra solo las que tienen un rol, baneadas o silenciadas (`accounts`; sin él, una cuenta por su id, clave de dispositivo o correo entero). De cada una, su estado, sus avisos y veredictos; decidir (con un baneo, y deshaciendo lo que ganó, que ves antes de hacerlo), silenciar, expulsar, dar, roles | el de cada cosa |
| Staff | Quién tiene un rol, qué puede hacer cada rol, y dar uno | `roles` |
| Publicado | Noticias, avisos, eventos, configuración y regalos, en un calendario: publicar, cambiar, terminar | `announce`, `config` |
| Salas | Todas las salas; cerrar una | `rooms` |
| Servidor | El mantenimiento y la versión más nueva del juego | `maintenance` |
| Actividad | Lo que notó el hub solo, y lo que hizo el staff | `flags` |

Lo que no tiene vuelta atrás pregunta una vez más. Todo lo que hace está en la [API](/es/packages/hub-api#api-v1): `adminMe(t)` dice qué puede hacer alguien, `adminAccount(t, q)` encuentra a un jugador, `adminAccounts(t, { q, is, after })` los da en una lista, de página en página, `adminRoleList(t)` dice qué puede hacer cada rol, y `adminEdges(t)`, cómo están los edge hubs.

### Quién está conectado

En código, `adminOnline(t)` (`flags`), de página en página.

| Columna | Qué muestra |
|---|---|
| Jugador | Cuenta (invitado o no) |
| Dispositivo | Móvil, tablet o PC, y su red: NAT fácil o difícil, UDP bloqueado, IPv6 |
| Papel | Lo que dice el juego (`player`, `spectator`) |
| Conexiones | A cuántos jugadores de su sala llega en directo (red local, internet, TURN), por otro jugador, por el hub, aún conectando o sin ninguna vía |
| Lleva a otros | Parejas que lleva para otros, sus vecinos en la malla del juego, y si llega sin TURN a jugadores con NAT difícil |

Esta nota la envía cada jugador (`describeConnections` + `HubSignaler.setInfo`) con la presencia que ya envía: ninguna petición más, y el hub solo la guarda junto a esa presencia (con hasta un minuto de retraso). Los demás jugadores de la misma sala de señalización reciben solo su parte pública (dispositivo, red, lugar en el Netmap: `publicNote`), para elegir a sus vecinos. Sirve para diagnosticar, no prueba nada: un tramposo puede mentir en ella. Un edge hub pasa la nota de cada jugador que entra por él.

![El panel del hub: quién está conectado](/captures/panel-es.png)

## Publicar una actualización

**Un juego de navegador.** Nadie descarga ni instala nada: sube la nueva versión a tu hosting o CDN. Nombra los archivos por su contenido (`buildManifest` y `AssetLoader` del [SDK](/es/guide/accounts) lo hacen) para que un jugador nunca mezcle archivos viejos y nuevos. Quien abre el juego recibe la versión nueva; a quien ya está jugando, dile al hub cuál es la versión más nueva y deja que el juego ofrezca recargar:

```ts
import { HubClient } from '@mesh2play/hub';
import { needsUpdate } from 'mesh2play';

const GAME_VERSION = '1.4.0';
const hub = new HubClient({ url: 'https://api.mygame.com' });
const s = await hub.status();
if (needsUpdate(GAME_VERSION, s.clientVersion)) ui.banner('Hay una versión nueva', () => location.reload());
```

```ts
// después de subir la 1.5.0 (un script de administración o tu página de admin):
await hub.adminStatus(adminToken, { clientVersion: '1.5.0' });
```

Las partidas en marcha se enteran solas (`world.on('status')`, o el `onStatus` de `HubSignaler`): los sondeos que ya hacen llevan la revisión del estado, así que cuesta una petición por cambio.

**¿Cambian las reglas?** Los pares ejecutan la misma simulación determinista, así que dos versiones con reglas distintas no deben jugar juntas. Pon la versión en el nombre de la sala o de la cola (`eu1@1.5`), y los jugadores con la versión vieja simplemente se encuentran entre ellos hasta que recargan.

**Una versión nativa o móvil.** El mismo `clientVersion` avisa a las versiones viejas de que se actualicen desde su tienda.

**El hub.** PHP: sube los archivos nuevos encima de los viejos; no hay proceso que reiniciar, y un esquema nuevo se migra solo en la primera petición (con un bloqueo, para que dos peticiones nunca migren dos veces). Node: reinícialo; vuelve a cargar su instantánea y los tokens de sesión sin estado siguen valiendo. En los dos, las partidas que ya están en marcha siguen mientras el hub no está.

## Mantenimiento

```ts
// 1. Avisa a todos un poco antes
await hub.adminPublish(adminToken, { id: 'maintenance', type: 'notice', body: 'Mantenimiento a las 18:00 (15 minutos)', until: Date.UTC(2026, 11, 1, 17, 15) });
// 2. Cierra el servidor: solo entran los roles y cuentas que indiques
await hub.adminStatus(adminToken, { maintenance: true, message: 'Volvemos a las 18:15', allowRoles: ['admin', 'gm', 'tester'], allowAccounts: [] });
// 3. Actualiza, prueba con tus testers…
// 4. Abre de nuevo
await hub.adminStatus(adminToken, { maintenance: false });
```

En mantenimiento cada petición de cualquier otro (inicio de sesión, registro, sondeos, guardados…) recibe `503 maintenance`, así que todos los demás quedan fuera a la vez. Sus sesiones no se cierran: cuando acaba el mantenimiento, el juego sigue sin volver a iniciar sesión. A los jugadores de un [edge hub](/es/guide/scaling#edge-hubs) se les dice en unos 20 s.

En el juego basta con un manejador:

```ts
world.on('status', (s) => {                                          // `world.status`: el último
  if (s.maintenance) ui.fullScreen(s.message || 'Mantenimiento');    // sal de la partida y muestra el mensaje
  else ui.closeFullScreen();
  if (needsUpdate(GAME_VERSION, s.clientVersion)) ui.banner('Versión nueva', () => location.reload());
});
```

Durante el mantenimiento el juego consulta al hub despacio, y vuelve solo cuando termina. Sin `joinWorld`, `HubSignaler` da lo mismo en `onStatus`.

## Noticias, eventos y configuración

Lo que publicas llega a todos los jugadores en segundos, estén jugando o no, y empieza y termina solo a su hora en cada pantalla: sin versión nueva del juego y sin nada programado en el servidor.

```ts
// Algo que leer (`news`), o una línea para todos ahora (`notice`). Un texto, o uno por idioma.
await hub.adminPublish(adminToken, { id: 'summer', type: 'news', title: { en: 'Summer is here', es: 'Ya es verano' }, body: 'Playa nueva, peces nuevos.' });
// Algo que pasa de una hora a otra, con su configuración.
await hub.adminPublish(adminToken, { id: 'double-gold', type: 'event', from: Date.UTC(2027, 0, 8, 17), until: Date.UTC(2027, 0, 10, 23), title: 'Oro doble', content: { gold: 2 } });
// Configuración del juego.
await hub.adminPublish(adminToken, { id: 'balance', type: 'config', content: { gold: 1, bossLife: 5000 } });
// Un regalo que cada cuenta puede reclamar una vez.
await hub.adminPublish(adminToken, { id: 'sorry', type: 'news', title: 'Perdón por lo de ayer', until: Date.UTC(2027, 0, 20), gift: { add: { gold: 100 } } });
```

En el juego, `world.published` tiene lo que es para este jugador:

```ts
const show = () => {
  ui.banner(world.published.notices[0]?.body ?? '');
  for (const n of world.published.news) ui.card(n.title, n.body, n.gift ? () => world.published.claim(n.id) : undefined); // como texto, nunca como HTML
  for (const e of world.published.coming) ui.countdown(e.title, e.from); // eventos que empiezan en la próxima hora
};
world.published.onChange(show);
show();
const speed = world.published.config('speed', 1); // en esta pantalla; 1 mientras nada la fije
```

**Las reglas con las que juegan todos leen `ctx.config`**, en el paso de una cosa `own`, `shared` o `ambient`. Es lo que estaba publicado para todos (o para este mundo del juego) *en ese tick*, así todo el comité usa el mismo número en el mismo tick, y nadie parece hacer trampas por haberse enterado de un cambio un segundo después:

```ts
const mine = shared<{ gold: number }, null>({
  spawn: () => ({ gold: 0 }),
  step: (m, acts, _near, ctx) => ({ gold: m.gold + acts.length * Number(ctx.config.gold ?? 1) }),
});
```

Cómo funciona, y qué conviene saber:

- **Un solo documento, firmado por el hub**, con todo lo que está en marcha. El primer jugador que oye que hay uno más nuevo se lo pide al hub y se lo cuenta a sus vecinos, estén en su sala o no; ellos comprueban la firma y se lo cuentan a los suyos. Unas pocas peticiones para todo el juego, jueguen los que jueguen.
- **Un evento o una configuración empieza, cambia y termina como pronto un minuto después de que lo digas**, para que todas las pantallas lo sepan ya y lo activen en el mismo tick. Hasta que cambia sigue la versión anterior. Las noticias y los avisos, al momento.
- **Publicar otra vez el mismo `id` lo cambia** (versión 2, 3…); `adminWithdraw(t, id)` lo termina. Un evento en marcha gana a la configuración, y lo último en empezar a lo anterior.
- **Solo para algunos jugadores** (`audience`): `languages`, `devices`, `versions`, `roles`, `worlds`, `tags` (lo que solo sabe tu juego: `world.published.reader = { ...world.published.reader, tags: ['level:50'] }`) y `percent` (una parte de las cuentas, siempre las mismas: pasar de 10 a 50 solo añade jugadores). Se tienen que cumplir todas las condiciones. Lo calcula el juego de cada jugador: elige qué enseñar, no guarda secretos.
- **No antes de tiempo**: lo que espera entra en el documento una hora antes de empezar, así nadie lee en él el evento del mes que viene.
- **Los regalos** los da el hub, una vez por cuenta, nunca a invitados. Comprueba roles, porcentaje y fechas; el idioma, el dispositivo, la versión, el mundo y las etiquetas son la palabra del jugador.
- **Límites**: 16 KB cada una, 128 KB en total de lo que no ha terminado, 200 guardadas.

Sin `joinWorld`, `Published` (`@mesh2play/hub`) hace lo mismo desde cualquier cliente.

## Roles de staff

Da roles a las cuentas; el hub sabe qué puede hacer cada rol en `/v1/admin/*` con la propia sesión de esa persona, así que el staff nunca necesita el token de administrador:

```ts
await hub.adminRoles(adminToken, accountId, ['moderator']);
// el moderador, con su propia cuenta:
await modHub.adminMute(undefined, playerId, Date.now() + 60 * 60_000); // una hora
```

| Rol | Permisos por defecto |
|---|---|
| `admin` | todo (`*`) |
| `gm` | `grant`, `resolve`, `undo`, `judge`, `kick`, `announce`, `maintenance`, `flags`, `rooms`, `accounts` |
| `moderator` | `ban`, `judge`, `mute`, `kick`, `flags`, `rooms` |
| cualquier otro (`tester`, `creator`, `vip`…) | ninguno en el hub; útil para el acceso en mantenimiento y para tu juego |

Cámbialos con `staffRoles` (Node) / `staff_roles` (PHP): `{ admin: ['*'], support: ['grant', 'flags'], moderator: ['mute', 'kick'] }`. Permisos: `grant`, `resolve`, `undo` ([lo que causó una trampa](/es/guide/operations#deshacer-lo-que-causo-una-trampa)), `judge` ([avisos, veredictos y apelaciones](/es/guide/operations#avisos-veredictos-y-apelaciones)), `trust`, `ban`, `mute`, `kick`, `flags` (las marcas, el registro del staff y quién está conectado), `announce` (publicar noticias, avisos y eventos; con regalo, también `grant`), `config` (publicar configuración), `maintenance` (también la versión del cliente), `roles` (dar roles y ver quién tiene uno), `rooms` (listar y cerrar salas), `accounts` (la lista de cuentas, con sus correos), `*`.

Reglas que mantienen honrado al staff:

- Solo un administrador completo (`*`, o el token de administrador) actúa sobre otro miembro del staff: un moderador no puede banear a un admin ni a un GM.
- Nadie da un rol que pueda hacer más que él mismo.
- La lista de cuentas enseña los correos de la gente, así que tiene su propio permiso, y un moderador no lo tiene de serie: abre la cuenta de un aviso, o una de la que le han dado el correo entero.
- Cambiar los roles de alguien cierra sus sesiones, así que los roles nuevos cuentan desde su siguiente inicio de sesión.
- Cada acción del staff queda en un registro: `GET /v1/admin/log` (quién, qué, a quién y cuándo; las últimas 1000).
- La propia cuenta ve sus roles en `me()`, así que el juego puede mostrar una insignia o herramientas de GM; todo lo que mueve valor sigue pasando por las rutas de administración del hub, que comprueban el permiso.

## Moderación

| Necesitas | Llamada | Permiso |
|---|---|---|
| Que alguien deje de escribir un rato | `adminMute(t, id, until)` (`0` lo quita) | `mute` |
| Echar a alguien ya (puede volver) | `adminKick(t, id)` | `kick` |
| Banear una semana | `adminBan(t, id, true, Date.now() + 7 * 86_400_000)` | `ban` |
| Banear hasta que se levante / levantarlo | `adminBan(t, id, true)` / `adminBan(t, id, false)` | `ban` |
| Compensar tras un fallo | `adminGrant(t, id, { add: { gold: 500 } })`; a todos: un [regalo](#noticias-eventos-y-configuracion) | `grant` |
| Ver a quién señalan los jugadores | `adminReports(t)` | `judge` |
| Decidir, con un motivo que el jugador lee y puede apelar (y banear, o deshacer lo que ganó, con ello) | `adminVerdict(t, { account, kind, reason, until, undo })` | `judge` (y `ban`, `undo`) |
| Responder a las apelaciones; si no se mantiene, todo vuelve | `adminVerdicts(t, { appealed: true })`, `adminAppeal(t, id, upheld, text)` | `judge` |
| Encontrar una cuenta por el principio de su correo o del nombre de un personaje; ver quién está baneado | `adminAccounts(t, { q: 'ana' })` · `adminAccounts(t, { is: 'banned' })` | `accounts` |
| Ver lo que notó el anticheat | `adminFlags(t)` | `flags` |

`t` es el token de administrador, o `undefined` para usar la cuenta de staff con la sesión iniciada. Un baneo temporal acaba solo. Las marcas y los avisos son para que los mire una persona, nunca un baneo por sí mismos. Un veredicto es mejor que un baneo a secas: el jugador lee por qué y puede apelar.

## Avisos, veredictos y apelaciones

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

## Deshacer lo que causó una trampa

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

## Menos que mantener que un cliente-servidor

| Tarea | Cliente-servidor clásico | Mesh2Play |
|---|---|---|
| Servidores que mantener vivos | servidores de juego por región, más el backend | un hub pequeño (PHP en cualquier hosting, o Node); el juego corre entre los jugadores |
| Publicar una actualización en navegador | subir el cliente, reiniciar y desplegar cada servidor de juego, a menudo con parada | subir los archivos nuevos; los jugadores los reciben al volver a cargar |
| Actualizar el hub (PHP) | — | subir los archivos; no hay nada que reiniciar, PHP los lee en la siguiente petición; la base de datos se migra sola una vez |
| Actualizar el hub (Node) | — | reiniciar el proceso; recarga su instantánea; las sesiones siguen valiendo |
| Un servidor se cae | sus jugadores se desconectan | las partidas en marcha siguen entre los jugadores; a quien llevaba una cosa compartida y se cae se le sustituye en unos 0,5 s |
| Moderación y soporte | tus propias herramientas | roles, silenciar, expulsar, baneos temporales, concesiones y un registro del staff en los dos hubs |

## Antes del lanzamiento

- Mantén `admin_token` largo y secreto, y da roles de staff en lugar de compartirlo.
- Ensaya una vez los pasos de mantenimiento con una cuenta de tester.
- Pon `clientVersion` en cada versión, y la versión en los nombres de sala cuando cambien las reglas.
- Haz copia de la base de datos (PHP) o de la instantánea (Node) antes de cada actualización del hub.

Mira también [Crecer](/es/guide/scaling).

## Si algo falla, y qué sigue

- `forbidden`: esa cuenta no tiene el rol, o le ha cambiado y tiene que volver a entrar.
- Sigue con [crecer](/es/guide/scaling).
