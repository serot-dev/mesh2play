# Emparejamiento

Encuentra jugadores con quien jugar: una arena 2c2, un grupo de mazmorra, una carrera de ocho. El hub guarda la cola; el juego va entre los jugadores, como en [Salas con amigos](/es/recipes/rooms).

## 1. Entrar en la cola y esperar

```ts
await game.hub!.findMatch('arena-2v2', 4, rating);   // cola, cuántos jugadores, habilidad (opcional)

let m = await game.hub!.matchStatus();
while (m.status === 'waiting') {                       // muestra «buscando… (m.waiting en cola)»
  await new Promise((r) => setTimeout(r, 3000));
  m = await game.hub!.matchStatus();                   // consultar mantiene vivo tu ticket
}
if (m.status === 'matched') unirseASala(m.room, m.players); // todos los de la partida reciben la misma sala
```

`unirseASala` es el mismo código que en [Salas con amigos](/es/recipes/rooms): un `HubSignaler` sobre `m.room` y `PeerLinks`. Para abandonar, `await game.hub!.cancelMatch()`.

## 2. Las reglas, iguales en los dos hubs

- **Un ticket por cuenta.** Volver a entrar en la cola lo sustituye.
- **Misma cola, mismo tamaño.** Los jugadores solo coinciden con quien pidió la misma `queue` y el mismo `size` (2–64). Usa el nombre de la cola para el modo, el mapa o la región: `'arena-2v2:eu'`.
- **Cerca en habilidad.** El ticket más antiguo toma los siguientes que estén a menos de 100 de su `skill`, y la ventana crece 10 por cada segundo que lleva esperando, así que nadie espera para siempre. Un jugador al que nadie se acerca nunca retiene a los demás.
- **Se respetan los bloqueos.** Dos jugadores que se han bloqueado nunca acaban en la misma partida.
- **Consultar te mantiene dentro.** Un ticket que no se consulta en 30 s sale de la cola (un juego cerrado no se empareja). Una partida se muestra durante 2 minutos.

## Grupos

Un grupo (party) juega junto (un grupo de incursión, una party de mazmorra, una banda): tiene un líder, su propia sala para conectarse, y entra en la cola como un solo ticket.

```ts
const party = await game.hub!.createParty(4);              // lo lideras tú; hasta 4 jugadores
await game.hub!.inviteToParty(idAmigo);                     // 10 minutos
// el amigo:
const { invites } = await game.hub!.party();                // [{ party, from }]
await game.hub!.joinParty(invites[0]!.party);

unirseASala(party.room);                                    // la sala del grupo: hablar, comerciar, jugar
await game.hub!.findMatch('dungeon:crypt', 5, nivelMedio, { party: true }); // el líder pone a todos en la cola
```

- El líder invita, expulsa (`kickFromParty`) y cede el liderazgo (`promoteInParty`). Cuando el líder se va, lidera quien entró primero.
- Un grupo llena una partida con todos sus miembros: un grupo de 4 en una cola de 5 coincide con un jugador más.
- Cualquier cambio en el grupo (alguien entra, sale, es expulsado, nuevo líder) saca su ticket de la cola: hay que volver a entrar.
- A un jugador bloqueado no se le puede invitar, y nunca acaba en tu partida.

## Lo que construyes tú

El número de habilidad (Elo, nivel, puntuación de equipo…), los nombres de las colas, la pantalla de «buscando» y lo que pasa en la partida. El equilibrado de equipos (quién juega en cada bando) es regla de tu juego: la partida te da los jugadores, ordenados.
