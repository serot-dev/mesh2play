---
description: "Salas con plazas, invitaciones, una cola que busca con quién jugar, grupos y mundos, con Mesh2Play."
---
# Salas y emparejamiento

**Tendrás** una sala con código o enlace para invitar, una lista de salas abiertas y una cola que busca gente de nivel parecido. Para una partida, una sala virtual o la reunión de un equipo. El hub guarda la sala y sus plazas; lo que pasa dentro corre entre su gente.

<Drawing name="room" />

## 1. Abrir una sala

```ts
import { joinWorld, own } from 'mesh2play';

const avatar = own<{ x: number }, number>({ idle: 0, spawn: () => ({ x: 0 }), step: (a, dx) => ({ x: a.x + dx }) });
const world = await joinWorld({ hub: 'https://api.mygame.com', app: { id: 'party', version: '1' }, things: { avatar } });

const room = await world.rooms.create({ type: 'party', visibility: 'private' });
show(room.code);                                   // seis caracteres para escribir o decir
const link = await room.link({ uses: 5 });         // un enlace de invitación: firmado, caduca en un día
```

`type` es uno de los tipos de sala del hub (`roomTypes`): cuántos jugadores, espectadores, qué visibilidades, si entran invitados, cuánto se guarda la plaza de quien pierde la señal. Los amigos entran con el código o el enlace: `await world.rooms.join(codeOrLink)`. Una sala llena da un sitio en su cola (`position`, `ready`, `cancel()`).

## 2. Invitar a los amigos

```ts
const { friends } = await world.hub.friends();
for (const f of friends.filter((f) => f.status === 'friends')) await world.hub.invite(f.account, room.code);
```

En el lado del amigo, mira las invitaciones mientras haya un menú abierto:

```ts
const { invites } = await world.hub.invites();     // las más nuevas primero: { from, room, at }
// enséñalas; cuando el jugador acepte:
await world.hub.dismissInvite(invites[0]!.from);
await world.rooms.join(invites[0]!.room);
```

Las reglas, iguales en los dos hubs:

- Solo se invitan entre amigos; a cualquier otro el hub contesta `not_found`, así que nadie puede llenar de invitaciones a desconocidos.
- Una invitación por amigo: una nueva sustituye a la anterior. Duran 10 minutos.
- Dejar de ser amigos o bloquear oculta al instante las invitaciones de ese amigo.

Una sala `friends` deja entrar a los amigos del dueño sin invitación; una sala `invite`, solo a los invitados por nombre (`room.invite(accounts)`).

## 3. Jugar

Cada jugador se encarga de sus cosas: `world.move(input)`, y `world.view('avatar')` para dibujar a todos. Los mensajes de la sala (una votación, el chat, quién está listo) van con `world.send(msg)` y `world.on('message')`. El dueño expulsa (`room.kick(player)`; los demás dejan de aceptar a ese jugador al instante), cierra la entrada, cambia los ajustes y cede la sala; si el dueño se va, la sala pasa al jugador que lleva más tiempo.

## Buscar con quién jugar

Encuentra jugadores con quien jugar: una arena 2c2, un grupo de mazmorra, una carrera de ocho. El hub guarda la cola; el juego va entre los jugadores, como en [Salas y emparejamiento](/es/guide/rooms).

### 1. Buscar partida

```ts
const busqueda = await world.rooms.match({ type: 'arena', size: 4, skill: rating });
mostrar(`buscando… (${busqueda.waiting} en la cola)`);
busqueda.on('change', (n) => mostrar(`buscando… (${n} en la cola)`));
botonCancelar.onclick = () => busqueda.cancel();

const room = await busqueda.ready;                     // en la sala, con los otros tres
```

`type` es uno de los tipos de sala del hub (`roomTypes`), con plazas para `size` jugadores. La sala se hace para los emparejados y nadie más, permita lo que permita su tipo; cuando se van todos, desaparece. Si el móvil se duerme o el hub se reinicia, la búsqueda vuelve a la cola sola.

Sin `joinWorld`, lo mismo a mano: `hub.findMatch(cola, size, skill)`, después `hub.matchStatus()` cada 3 s hasta que diga `matched`, y `hub.matchRoom(yo, type)` para tener plaza.

### 2. Cuando no hay gente suficiente

Sin `min`, una partida solo empieza llena. Con él, basta con los que haya cuando el primero lleva esperando `waitSeconds`:

```ts
const busqueda = await world.rooms.match({ type: 'royale', size: 40, min: 1, waitSeconds: 30, party: true });
const room = await busqueda.ready;                     // 40 al momento, o a los 30 s los que haya
setTimeout(() => fillWithBots(world, 40 - room.players.length, empezar), 5000); // de la guía de bots
```

- **Qué da:** nadie espera más de lo que digas. **Qué cuesta:** partidas que no están llenas. No lo pongas donde cada plaza necesita a una persona: un ajedrez, un 2c2.
- **`min: 1`** empieza incluso con uno solo; con uno mayor, si hay menos siguen esperando hasta que lleguen más. Si das `skill`, cuentan los que estén cerca en él.
- **Los huecos son cosa de tu juego**: [bots que mueven los jugadores](/es/guide/bots), un mapa más pequeño o nada. Cuenta `room.players` a los pocos segundos, no al momento: cada uno llega en unos 3 s, y alguno de los emparejados puede haber cerrado la página.
- **Nadie entra después**: la sala es solo para los emparejados.

### 3. Las reglas, iguales en los dos hubs

- **Un ticket por cuenta.** Volver a entrar en la cola lo sustituye.
- **Misma cola, mismo tamaño.** Los jugadores solo coinciden con quien pidió lo mismo: `queue`, `size` (2–100), `min` y `waitSeconds` (0–600; 30 si solo das `min`). La cola es el tipo de sala si no das una: para un modo, un mapa o una región, `queue: 'arena-2v2:eu'`.
- **Cerca en habilidad.** El ticket más antiguo toma los siguientes que estén a menos de 100 de su `skill`, y la ventana crece 10 por cada segundo que lleva esperando, así que nadie espera para siempre. Un jugador al que nadie se acerca nunca retiene a los demás.
- **Un grupo nunca se separa.** Con grupos, una partida puede empezar con un hueco en el que no cabe ninguno de los que esperan; sin `min`, espera a quien quepa.
- **Se respetan los bloqueos.** Dos jugadores que se han bloqueado nunca acaban en la misma partida.
- **Consultar te mantiene dentro.** Un ticket que no se consulta en 30 s sale de la cola (un juego cerrado no se empareja), y son las consultas las que empiezan la partida: con poca gente, hasta 3 s después de su hora. Una partida se muestra durante 2 minutos.

## Grupos

Un grupo (party) juega junto (un grupo de incursión, una party de mazmorra, una banda): tiene un líder, su propio chat, y entra en la cola como un solo ticket.

```ts
const party = await game.hub!.createParty(4);              // lo lideras tú; hasta 4 jugadores
await game.hub!.inviteToParty(idAmigo);                     // 10 minutos
// el amigo:
const { invites } = await game.hub!.party();                // [{ party, from }]
await game.hub!.joinParty(invites[0]!.party);

// todos ellos, para entrar juntos: el líder busca para todos y los demás esperan esa partida
const busqueda = await world.rooms.match({ type: 'dungeon', queue: 'dungeon:crypt', size: 5, skill: nivelMedio, party: true });
await busqueda.ready;
```

- El líder invita, expulsa (`kickFromParty`) y cede el liderazgo (`promoteInParty`). Cuando el líder se va, lidera quien entró primero.
- Un grupo llena una partida con todos sus miembros: un grupo de 4 en una cola de 5 coincide con un jugador más.
- Cualquier cambio en el grupo (alguien entra, sale, es expulsado, nuevo líder) saca su ticket de la cola; `rooms.match` vuelve a entrar con los que haya.
- Para jugar entre vosotros, el líder abre una sala para ellos (`world.rooms.create({ type, visibility: 'invite', invite: party.members })`) y dice su código en el chat del grupo (`hub.sendPartyMessage(room.code)`).
- A un jugador bloqueado no se le puede invitar, y nunca acaba en tu partida.

## Mundos y selector de servidores

En Mesh2Play un **mundo** es solo un prefijo para las salas de señalización: `joinWorld({ world })` da a sus jugadores su propia malla y su propio mundo abierto (las salas del hub `m:<mundo>:<app>` y `w:<mundo>:<app>`). Cuentas, amigos, gremios, clasificaciones y el libro de cuentas son globales; lo único que depende del mundo es *quién se encuentra con quién*. Jugadores de mundos distintos no se ven en la partida, pero pueden ser amigos, hablar a través del hub y compartir gremio.

### Configurar los mundos

Hub PHP (`config.php`):

```php
'worlds' => [
  ['id' => 'global', 'name' => 'Global', 'region' => 'global'],
  ['id' => 'eu1', 'name' => 'Europa 1', 'region' => 'eu', 'capacity' => 5000],
  ['id' => 'na1', 'name' => 'América 1', 'region' => 'na', 'capacity' => 5000],
],
```

Hub TypeScript: `createHub({ secret, worlds: [...] })`.

`capacity` es lo que el selector enseña como lleno. Lo que el hub deja entrar es `roomLimits`: 1.000 jugadores por mundo si no dices otra cosa (`'room_limits' => ['m:' => 5000, 'w:' => 5000]` para estos).

### Un mundo para todos

Sin `world`: todos los jugadores del juego comparten una malla y un mundo abierto, vivan donde vivan. Cada uno se enlaza con los jugadores que tiene cerca en el juego y en el [Netmap](/es/guide/connection), así que el ping es tan bajo como permita la ubicación de los jugadores.

```ts
const world = await joinWorld({ hub, app: { id: 'mi-juego', version: '1' }, things });
```

### Un mundo por región

Como los servidores clásicos de un MMO: menos ping, y economías separadas o compartidas, como prefieras (el libro de cuentas es global salvo que filtres por mundo con `data.world` en tus recibos).

```ts
const world = await joinWorld({ hub, app: { id: 'mi-juego', version: '1' }, things, world: 'eu1' }); // m:eu1:mi-juego
```

### Selector de servidor

```ts
const worlds = await game.worlds();      // [{ id, name, region, online, capacity, full }]
pintarLista(worlds.map((w) => `${w.name} (${w.region}) — ${w.online} conectados${w.full ? ' · LLENO' : ''}`));
const elegido = await esperarEleccion(worlds);
localStorage.setItem('world', elegido.id);
```

`online` cuenta los jugadores de las salas del mundo (`<mundo>:…`, y las de `joinWorld`, `m:<mundo>:…` y `w:<mundo>:…`), cada uno una vez, esté o no en un edge hub. El id de un mundo: letras, dígitos, `_`, `.` o `-`, 24 como mucho.

### Cambiar de mundo

Un personaje pertenece a una cuenta, no a un mundo: cambiar es salir y volver a entrar con otro `world`. Si tu diseño necesita personajes distintos por mundo, guárdalos en el guardado bajo `characters[worldId]` y anota `data.world` en los recibos.

## Lo que garantiza el hub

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

Los jugadores se encuentran en **salas de señalización** para abrir sus conexiones: una sala con plazas usa `r:<id>`, el mundo abierto `w:<app>` ([El mundo abierto](/es/guide/open-world)), y cada jugador de un juego está también en la sala de malla del juego `m:<app>` ([Weave](/es/guide/connection)). `announce` devuelve quién está, los más activos primero (50 como mucho), con la **parte pública** de la nota de cada uno (`notes`: dispositivo, red y lugar en el Netmap; el resto de la nota es para el staff). El propio hub rechaza con `room_full` a quien llega a una llena, haga lo que haga un cliente modificado: la malla de un juego y su mundo abierto admiten 1.000 jugadores cada uno, una sala con plazas tantos como el mayor de los `roomTypes` (espectadores incluidos, 64 como mínimo) y cualquier otra `maxRoomPeers` (64). `roomLimits` pone otros por el principio del nombre: `{ 'w:': 5000, 'm:': 5000 }`.

## Lo que construyes tú

La ventana de invitaciones, la lista de salas, el aspecto del chat y las reglas de emparejamiento son diseño del juego, así que la librería te los deja. Lo que tiene que ser seguro está en la librería: plazas firmadas por el hub, quién puede invitar a quién, bloqueos, límites, expulsiones e identidad.

## Pruébalo

<Demo src="/demos/concepts/rooms.html" title="Salas e invitaciones" code="examples/concepts/rooms/main.ts" />

## Si algo falla, y qué sigue

- `room_full`: no quedan plazas; `join` da sitio en la cola. `not_found` al invitar: no sois amigos.
- Sigue con [por turnos](/es/guide/turns), [el mundo abierto](/es/guide/open-world) o [el chat](/es/guide/chat).
