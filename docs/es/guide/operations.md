# Gestionar el juego: actualizaciones, staff y mantenimiento

Cómo es el trabajo del día a día una vez publicado el juego, y las herramientas que te da el hub para ello.

## Menos que mantener que un cliente-servidor

| Tarea | Cliente-servidor clásico | Mesh2Play |
|---|---|---|
| Servidores que mantener vivos | servidores de juego por región, más el backend | un hub pequeño (PHP en cualquier hosting, o Node); el juego corre entre los jugadores |
| Publicar una actualización en navegador | subir el cliente, reiniciar y desplegar cada servidor de juego, a menudo con parada | subir los archivos nuevos; los jugadores los reciben al volver a cargar |
| Actualizar el hub (PHP) | — | subir los archivos; no hay nada que reiniciar, PHP los lee en la siguiente petición; la base de datos se migra sola una vez |
| Actualizar el hub (Node) | — | reiniciar el proceso; recarga su instantánea; las sesiones siguen valiendo |
| Un servidor se cae | sus jugadores se desconectan | las partidas en marcha siguen entre los jugadores; un anfitrión que cae se sustituye en unos 0,5 s |
| Moderación y soporte | tus propias herramientas | roles, silenciar, expulsar, baneos temporales, concesiones y un registro del staff en los dos hubs |

## Publicar una actualización

**Un juego de navegador.** Nadie descarga ni instala nada: sube la nueva versión a tu hosting o CDN. Nombra los archivos por su contenido (`buildManifest` y `AssetLoader` del [SDK](/es/guide/sdk) lo hacen) para que un jugador nunca mezcle archivos viejos y nuevos. Quien abre el juego recibe la versión nueva; a quien ya está jugando, dile al hub cuál es la versión más nueva y deja que el juego ofrezca recargar:

```ts
import { HubClient } from '@mesh2play/hub';
import { needsUpdate } from '@mesh2play/sdk';

const GAME_VERSION = '1.4.0';
const hub = new HubClient({ url: 'https://api.mygame.com' });
const s = await hub.status();
if (needsUpdate(GAME_VERSION, s.clientVersion)) ui.banner('Hay una versión nueva', () => location.reload());
```

```ts
// después de subir la 1.5.0 (un script de administración o tu página de admin):
await hub.adminStatus(adminToken, { clientVersion: '1.5.0' });
```

El `onStatus` de `HubSignaler` avisa a las partidas en marcha en cuanto cambia (sus sondeos llevan la revisión del estado, así que cuesta una petición por cambio), así que no hace falta consultarlo.

**¿Cambian las reglas?** Los pares ejecutan la misma simulación determinista, así que dos versiones con reglas distintas no deben jugar juntas. Pon la versión en el nombre de la sala o de la cola (`eu1@1.5`), y los jugadores con la versión vieja simplemente se encuentran entre ellos hasta que recargan.

**Una versión nativa o móvil.** El mismo `clientVersion` avisa a las versiones viejas de que se actualicen desde su tienda.

**El hub.** PHP: sube los archivos nuevos encima de los viejos; no hay proceso que reiniciar, y un esquema nuevo se migra solo en la primera petición (con un bloqueo, para que dos peticiones nunca migren dos veces). Node: reinícialo; vuelve a cargar su instantánea y los tokens de sesión sin estado siguen valiendo. En los dos, las partidas que ya están en marcha siguen mientras el hub no está.

## Mantenimiento

```ts
// 1. Avisa a todos un poco antes
await hub.adminStatus(adminToken, { notice: 'Mantenimiento a las 18:00 (15 minutos)', noticeUntil: Date.UTC(2026, 11, 1, 17, 15) });
// 2. Cierra el servidor: solo entran los roles y cuentas que indiques
await hub.adminStatus(adminToken, { maintenance: true, message: 'Volvemos a las 18:15', allowRoles: ['admin', 'gm', 'tester'], allowAccounts: [] });
// 3. Actualiza, prueba con tus testers…
// 4. Abre de nuevo
await hub.adminStatus(adminToken, { maintenance: false, notice: '' });
```

En mantenimiento cada petición de cualquier otro (inicio de sesión, registro, sondeos, guardados…) recibe `503 maintenance`, así que todos los demás quedan fuera a la vez. Sus sesiones no se cierran: cuando acaba el mantenimiento, el juego sigue sin volver a iniciar sesión. Los hubs de borde siguen al hub principal en su sondeo de revocaciones (10 s por defecto).

En el juego basta con un manejador:

```ts
import { HubSignaler } from '@mesh2play/mesh';

const signaler = new HubSignaler({
  hub, room: 'eu1@1.5', peer: myKey,
  onStatus: (s) => {
    if (s.maintenance) ui.fullScreen(s.message || 'Mantenimiento');    // sal de la partida y muestra el mensaje
    else ui.closeFullScreen();
    if (s.notice) ui.banner(s.notice);
    if (needsUpdate(GAME_VERSION, s.clientVersion)) ui.banner('Versión nueva', () => location.reload());
  },
});
```

Durante el mantenimiento el signaler consulta despacio, y el juego vuelve solo cuando termina.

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
| `gm` | `grant`, `resolve`, `undo`, `judge`, `kick`, `announce`, `maintenance`, `flags`, `rooms` |
| `moderator` | `ban`, `judge`, `mute`, `kick`, `flags`, `rooms` |
| cualquier otro (`tester`, `creator`, `vip`…) | ninguno en el hub; útil para el acceso en mantenimiento y para tu juego |

Cámbialos con `staffRoles` (Node) / `staff_roles` (PHP): `{ admin: ['*'], support: ['grant', 'flags'], moderator: ['mute', 'kick'] }`. Permisos: `grant`, `resolve`, `undo` ([lo que causó una trampa](/es/guide/hub#deshacer-lo-que-causo-una-trampa)), `judge` ([avisos, veredictos y apelaciones](/es/guide/hub#avisos-veredictos-y-apelaciones)), `trust`, `ban`, `mute`, `kick`, `flags` (las marcas, el registro del staff y quién está conectado), `announce` (el aviso), `maintenance` (también la versión del cliente), `roles`, `rooms` (listar y cerrar salas), `*`.

Reglas que mantienen honrado al staff:

- Solo un administrador completo (`*`, o el token de administrador) actúa sobre otro miembro del staff: un moderador no puede banear a un admin ni a un GM.
- Cambiar los roles de alguien cierra sus sesiones, así que los roles nuevos cuentan desde su siguiente inicio de sesión (los tickets de borde los llevan).
- Cada acción del staff queda en un registro: `GET /v1/admin/log` (quién, qué, a quién y cuándo; las últimas 1000).
- La propia cuenta ve sus roles en `me()`, así que el juego puede mostrar una insignia o herramientas de GM; todo lo que mueve valor sigue pasando por las rutas de administración del hub, que comprueban el permiso.

## Moderación

| Necesitas | Llamada | Permiso |
|---|---|---|
| Que alguien deje de escribir un rato | `adminMute(t, id, until)` (`0` lo quita) | `mute` |
| Echar a alguien ya (puede volver) | `adminKick(t, id)` | `kick` |
| Banear una semana | `adminBan(t, id, true, Date.now() + 7 * 86_400_000)` | `ban` |
| Banear hasta que se levante / levantarlo | `adminBan(t, id, true)` / `adminBan(t, id, false)` | `ban` |
| Compensar tras un fallo | `adminGrant(t, id, { add: { gold: 500 } })` | `grant` |
| Ver a quién señalan los jugadores | `adminReports(t)` | `judge` |
| Decidir, con un motivo que el jugador lee y puede apelar (y banear, o deshacer lo que ganó, con ello) | `adminVerdict(t, { account, kind, reason, until, undo })` | `judge` (y `ban`, `undo`) |
| Responder a las apelaciones; si no se mantiene, todo vuelve | `adminVerdicts(t, { appealed: true })`, `adminAppeal(t, id, upheld, text)` | `judge` |
| Ver lo que notó el anticheat | `adminFlags(t)` | `flags` |

`t` es el token de administrador, o `undefined` para usar la cuenta de staff con la sesión iniciada. Un baneo temporal acaba solo. Las marcas y los avisos son para que los mire una persona, nunca un baneo por sí mismos. Un veredicto es mejor que un baneo a secas: el jugador lee por qué y puede apelar.

## Quién está conectado

Abre `/admin` en tu hub (`https://tu-hub/admin`, también desde una subcarpeta) y pon el token de administrador: lista cada sala, sus jugadores y cómo está conectado cada uno. La página guarda el token solo en memoria; sin él no muestra nada. En código: `adminOnline(t)` (`flags`), por páginas.

| Columna | Qué muestra |
|---|---|
| Jugador | Cuenta (invitado o no) |
| Dispositivo | Móvil, tablet o PC, y su red: NAT fácil o difícil, UDP bloqueado, IPv6 |
| Papel | Lo que dice el juego (`host`, `client`) |
| Conexiones | A cuántos jugadores de su sala llega en directo (red local, internet, TURN), por otro jugador, por el hub, aún conectando o sin ninguna vía |
| Lleva a otros | Parejas que lleva para otros, sus vecinos en la malla del juego, y si llega sin TURN a jugadores con NAT difícil |

Esta nota la envía cada jugador (`describeConnections` + `HubSignaler.setInfo`) con la presencia que ya envía: ninguna petición más, y el hub solo la guarda junto a esa presencia (con hasta un minuto de retraso). Los demás jugadores de la misma sala de señalización reciben solo su parte pública (dispositivo, red, lugar en el Netmap: `publicNote`), para elegir a sus vecinos. Sirve para diagnosticar, no prueba nada: un tramposo puede mentir en ella. Con hubs de borde, el hub principal solo lista a los jugadores que señalizan a través de él.

## Antes del lanzamiento

- Mantén `admin_token` largo y secreto, y da roles de staff en lugar de compartirlo.
- Ensaya una vez los pasos de mantenimiento con una cuenta de tester.
- Pon `clientVersion` en cada versión, y la versión en los nombres de sala cuando cambien las reglas.
- Haz copia de la base de datos (PHP) o de la instantánea (Node) antes de cada actualización del hub.

Mira también [Despliegue y escalado](/es/recipes/deployment).
