# mesh2play

La única entrada. Un juego declara qué es cada cosa y llama a `joinWorld`: el jugador inicia sesión (o juega como invitado), entra en salas con plazas firmadas por el hub y se encarga de lo que controla, así que nadie espera a nadie. Quien pierde la señal sigue moviéndose como un Eco; quien sale o es expulsado desaparece de todas las pantallas al instante. Forma parte de la arquitectura 0.5 ([diseño](https://github.com/serot-dev/mesh2play/blob/main/design/architecture.es.md)).

```bash
npm i mesh2play
```

```ts
import { joinWorld, own, presence } from 'mesh2play';

type Runner = { x: number };
const runner = own<Runner, number>({ idle: 0, spawn: () => ({ x: 0 }), step: (r, dx) => ({ x: r.x + dx }) });

const world = await joinWorld({
  hub: 'https://my-hub.example',
  game: { id: 'race', version: '1.0.0' },
  things: { runner, cursor: presence<{ x: number; y: number }>() },
  room: { quick: { type: 'race' } },           // o { join: código o enlace } o { create: { type, visibility } }
});
world.move(1);                                  // lo mío: al instante
for (const r of world.view<Runner>('runner').values()) draw(r.state, r.echo);
```

`hub` es una dirección (la sesión se guarda en `localStorage`; sin ella, un invitado) o una sesión hecha con `Mesh2Play.create`, con la sesión iniciada o no. El mundo funciona con su propio temporizador; llamar a `frame()` desde el bucle del juego también vale.

## Salas

| `world.rooms` | |
|---|---|
| `create({ type, visibility, max, spectators, settings, invite })` | Una sala de uno de los tipos del hub; este jugador es su dueño |
| `join(codeOrLink, as?)` | Con el código, el enlace de invitación o su token; una sala llena da un `Waiting` (`position`, `ready`, `cancel()`) |
| `quick({ type, mode })` | La sala pública más llena con sitio, o una nueva |
| `list({ type, filter })` | Salas públicas, de más llena a menos |

Una `Room` tiene su `code`, `owner`, `players`, `spectators`, `members` (con `away` mientras se reconecta), `settings` y la `seat` de este jugador. Su dueño puede `kick(player, { ban })`, `lock()`, `transfer(player)`, `update(settings)` e `invite(accounts)`; cualquiera crea un `link()` (firmado, con caducidad y usos). `leave()` libera el sitio al instante. `on('change')` la sigue.

Dentro de una sala, cada jugador enseña su plaza a los demás (`SeatedLinks`): un mensaje de quien no tiene plaza válida se ignora, así que los límites y las expulsiones del hub se cumplen aunque lo presente un vecino. La plaza se renueva cada 20 s; un jugador que deja de renovarla la conserva los `holdSeconds` del tipo mientras su Eco sigue jugando, y después los demás lo quitan. Si vuelve más tarde y hay sitio, entra otra vez solo; si no, `on('room')` dice `lapsed`. Cerrar la página sale de la sala al instante.

## El mundo

| `World` | |
|---|---|
| `move(input, kind?, name?)`, `guide(value)` | La entrada de este jugador, y su rumbo para su Eco |
| `view(kind)` | Lo que hay que dibujar: `state`, `echo`, `owner`, `name` |
| `affect(player, action, data, kind?, thing?)` | Algo que se hace a una cosa de un jugador; lo aplica su dueño |
| `spawn(kind, name, state?)`, `despawn` | Otra cosa que este jugador lleva para todos (un bot) |
| `presence(kind)` | `set(value)` y `others` |
| `match(id, { start, config, spawn })` | Una partida nueva en la sala: el tick 0 en `start` del reloj del hub, igual en todas las pantallas |
| `send(msg, to?)`, `on('message')` | Mensajes de la sala: estado de la sala de espera, una votación, chat |
| `players`, `on('join' \| 'leave')` | Jugadores con plaza válida |
| `on('room')`, `on('tick')`, `on('affected')` | Entrar o salir de una sala (`left`, `kicked`, `closed`, `lapsed`); después de cada tick; acciones aplicadas aquí |
| `now()`, `net()`, `leave()` | La hora del hub; la lectura `?net` (ruta y tiempo de ida y vuelta de cada enlace, Ecos, `waits: 0`, y `nat`: la red de este jugador); salir |

La forma por defecto entre jugadores es `connectWeb`: WebRTC con el STUN del hub, y Weave para quien no tiene enlace directo. `connect` permite otra (los tests usan una red simulada). `parseRoomRef` lee un código, un enlace o un token. `own`, `presence`, `committeeSize` y `Mesh2Play` vienen de los paquetes de debajo, que se pueden seguir usando por separado.

[API completa →](/api/)
