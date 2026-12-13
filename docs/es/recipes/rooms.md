# Salas con amigos

Un juego en el que un jugador abre una sala e invita a sus amigos. El hub guarda la sala y sus plazas; el juego en sí va entre los jugadores.

## 1. Abrir una sala

```ts
import { joinWorld, own } from 'mesh2play';

const avatar = own<{ x: number }, number>({ idle: 0, spawn: () => ({ x: 0 }), step: (a, dx) => ({ x: a.x + dx }) });
const world = await joinWorld({ hub: 'https://api.mygame.com', game: { id: 'party', version: '1' }, things: { avatar } });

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

## Lo que construyes tú

La ventana de invitaciones, la lista de salas, el aspecto del chat y las reglas de emparejamiento son diseño del juego, así que la librería te los deja. Lo que tiene que ser seguro está en la librería: plazas firmadas por el hub, quién puede invitar a quién, bloqueos, límites, expulsiones e identidad.
