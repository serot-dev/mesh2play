# Salas con amigos

Un juego casual en el que un jugador abre una sala e invita a sus amigos. El hub solo presenta a los jugadores; el juego va entre ellos.

## 1. Abrir una sala

Una sala es solo un nombre. Hazlo difícil de adivinar, para que solo la encuentre quien lo reciba:

```ts
import { HubSignaler, PeerLinks } from '@mesh2play/mesh';

const codigo = crypto.randomUUID().slice(0, 8);        // p. ej. "3f9a1c2e": muéstralo o ponlo en un enlace
const room = `room:${codigo}`;
const me = (await game.deviceKey()).publicKey;

const signaler = new HubSignaler({ hub: game.hub!, room, peer: me, greeter: true }); // el dueño responde rápido
const { iceServers } = await game.hub!.iceServers(); // STUN/TURN del hub (ver la guía del hub)
const links = new PeerLinks({ signaler, me, rtc: { iceServers } });
links.connectAll(await signaler.start());
```

Los amigos que entran ejecutan las mismas líneas con la misma `room` (sin `greeter`). `signaler.start()` devuelve quién está ya dentro y `links` se conecta a cada uno. Para que los jugadores cuyas redes no les dejan conectarse directamente jueguen igualmente juntos, envuelve los enlaces en [Weave Relays](/es/guide/weave): `const weave = new Weave({ links, signaler, me })`, y usa `weave` desde entonces.

## 2. Invitar a amigos

```ts
const { friends } = await game.hub!.friends();
for (const f of friends.filter((f) => f.status === 'friends')) await game.hub!.invite(f.account, room);
```

En el lado del amigo, consulta las invitaciones mientras haya un menú abierto:

```ts
const { invites } = await game.hub!.invites();     // las más nuevas primero: { from, room, at }
// muéstralas; cuando el jugador acepta:
await game.hub!.dismissInvite(invites[0]!.from);
unirseASala(invites[0]!.room);
```

Las reglas, iguales en los dos hubs:

- Solo se pueden invitar entre amigos; a cualquier otro el hub responde `not_found`, así que nadie puede llenar de invitaciones a desconocidos.
- Una invitación por amigo: una nueva sustituye a la anterior. Duran 10 minutos.
- Dejar de ser amigos o bloquear oculta al momento las invitaciones de esa persona.

## 3. Jugar

Usa [`Netplay`](/es/recipes/netplay) sobre los mismos `links` para juegos de acción, o envía mensajes para los de turnos. El resto lo decide tu juego: cuántos jugadores caben, quién puede expulsar a quién, qué pasa cuando el dueño se va (la sala sigue funcionando mientras quede alguien dentro).

## Lo que construyes tú

La ventana de invitación, la lista de salas, el aspecto del chat y las reglas de emparejamiento son diseño del juego, así que la librería te los deja a ti. Lo que tiene que ser seguro está en la librería: quién puede invitar a quién, los bloqueos, los límites y la identidad (el hub sella quién señalizó).
