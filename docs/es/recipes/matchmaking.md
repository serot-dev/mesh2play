# Emparejamiento

Encuentra jugadores con quien jugar: una arena 2c2, un grupo de mazmorra, una carrera de ocho. El hub guarda la cola; el juego va entre los jugadores, como en [Salas con amigos](/es/recipes/rooms).

## 1. Buscar partida

```ts
const busqueda = await world.rooms.match({ type: 'arena', size: 4, skill: rating });
mostrar(`buscando… (${busqueda.waiting} en la cola)`);
busqueda.on('change', (n) => mostrar(`buscando… (${n} en la cola)`));
botonCancelar.onclick = () => busqueda.cancel();

const room = await busqueda.ready;                     // en la sala, con los otros tres
```

`type` es uno de los tipos de sala del hub (`roomTypes`), con plazas para `size` jugadores. La sala se hace para los emparejados y nadie más, permita lo que permita su tipo; cuando se van todos, desaparece. Si el móvil se duerme o el hub se reinicia, la búsqueda vuelve a la cola sola.

Sin `joinWorld`, lo mismo a mano: `hub.findMatch(cola, size, skill)`, después `hub.matchStatus()` cada 3 s hasta que diga `matched`, y `hub.matchRoom(yo, type)` para tener plaza.

## 2. Las reglas, iguales en los dos hubs

- **Un ticket por cuenta.** Volver a entrar en la cola lo sustituye.
- **Misma cola, mismo tamaño.** Los jugadores solo coinciden con quien pidió la misma `queue` y el mismo `size` (2–64). La cola es el tipo de sala si no das una: para un modo, un mapa o una región, `queue: 'arena-2v2:eu'`.
- **Cerca en habilidad.** El ticket más antiguo toma los siguientes que estén a menos de 100 de su `skill`, y la ventana crece 10 por cada segundo que lleva esperando, así que nadie espera para siempre. Un jugador al que nadie se acerca nunca retiene a los demás.
- **Se respetan los bloqueos.** Dos jugadores que se han bloqueado nunca acaban en la misma partida.
- **Consultar te mantiene dentro.** Un ticket que no se consulta en 30 s sale de la cola (un juego cerrado no se empareja). Una partida se muestra durante 2 minutos.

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

## Lo que construyes tú

El número de habilidad (Elo, nivel, puntuación de equipo…), los nombres de las colas, la pantalla de «buscando» y lo que pasa en la partida. El equilibrado de equipos (quién juega en cada bando) es regla de tu juego: `room.players` los tiene, primero los que llegaron antes.
