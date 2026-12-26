# mesh2play

La única entrada. Un juego declara qué es cada cosa y llama a `joinWorld`: el jugador inicia sesión (o juega como invitado), se conecta con los jugadores del juego, juega en salas con plazas firmadas por el hub o en el mundo abierto con los jugadores cercanos, y se encarga de lo que controla, así que nadie espera a nadie. Quien pierde la señal sigue moviéndose como un Eco; quien sale o es expulsado desaparece de todas las pantallas al instante. Forma parte de la arquitectura 0.5 ([diseño](https://github.com/serot-dev/mesh2play/blob/main/design/architecture.es.md)).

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

`hub` es una dirección (la sesión se guarda en `localStorage`; sin ella, un invitado) o una sesión hecha con `Mesh2Play.create`, con la sesión iniciada o no. `world`: uno de los mundos del hub (el selector de servidor, [Mundos](/es/recipes/worlds)): sus jugadores tienen su propia malla y su propio mundo abierto. El mundo funciona con su propio temporizador; llamar a `frame()` desde el bucle del juego también vale.

## Salas

| `world.rooms` | |
|---|---|
| `create({ type, visibility, max, spectators, settings, invite })` | Una sala de uno de los tipos del hub; este jugador es su dueño |
| `join(codeOrLink, as?)` | Con el código, el enlace de invitación o su token; una sala llena da un `Waiting` (`position`, `ready`, `cancel()`) |
| `quick({ type, mode })` | La sala pública más llena con sitio, o una nueva |
| `list({ type, filter })` | Salas públicas, de más llena a menos |

Una `Room` tiene su `code`, `owner`, `players`, `spectators`, `members` (con `away` mientras se reconecta), `settings` y la `seat` de este jugador. Su dueño puede `kick(player, { ban })`, `lock()`, `transfer(player)`, `update(settings)` e `invite(accounts)`; cualquiera crea un `link()` (firmado, con caducidad y usos). `leave()` libera el sitio al instante. `on('change')` la sigue.

Dentro de una sala, cada jugador enseña su plaza a los demás (`SeatedLinks`): un mensaje de quien no tiene plaza válida se ignora, así que los límites y las expulsiones del hub se cumplen aunque lo presente un vecino. La plaza se renueva cada 20 s; un jugador que deja de renovarla la conserva los `holdSeconds` del tipo mientras su Eco sigue jugando, y después los demás lo quitan. Si vuelve más tarde y hay sitio, entra otra vez solo; si no, `on('room')` dice `lapsed`. Cerrar la página sale de la sala al instante.

## El mundo abierto

Sin sala, un juego cuyo tipo `own` dice dónde está su cosa (`position`) y que da un alcance de vista (`sight`) juega en su mundo abierto: sin salas ni sectores. Cada jugador se conecta solo con los jugadores cercanos, recibe las cosas de los que tiene a la vista, y a ritmo completo solo le envían quienes él mira (sus más cercanos, `focus`, con quienes tuvo que ver hace poco); el resto llega cada 200 ms. El trabajo de cada jugador depende de lo que ve, no de cuántos juegan. Ver [El mundo abierto](/es/guide/open-world).

```ts
type Hero = { x: number; y: number; hp: number };
const hero = own<Hero, { dx: number; dy: number }>({
  idle: { dx: 0, dy: 0 },
  spawn: () => ({ x: 0, y: 0, hp: 100 }),
  step: (h, i) => ({ ...h, x: h.x + i.dx, y: h.y + i.dy }),
  position: (h) => h,
  // Un disparo acierta si apuntaba a donde estaba el objetivo cuando el tirador lo vio.
  affect: (h, a, ctx) => {
    const then = a.seen === undefined ? undefined : ctx.at(a.seen);
    const aim = a.data as { x: number; y: number };
    return then && Math.hypot(then.x - aim.x, then.y - aim.y) < 4 ? { ...h, hp: h.hp - 10 } : h;
  },
});
const world = await joinWorld({ hub, game: { id: 'arena', version: '1' }, things: { hero }, sight: 300 });
world.scene;                                          // 'world'
const target = world.view<Hero>('hero').get(them)!;
world.affect(them, 'shoot', { x: target.state.x, y: target.state.y });
world.sight(900);                                     // una mira
```

Entrar en una sala saca del mundo abierto (los demás ven irse al jugador al momento); salir de la sala vuelve a él. En una aglomeración, un jugador ve a sus 16 más cercanos (10 en móvil, `crowd`), más a quienes enfoca y con quienes tiene que ver. Una sala de más de 16 plazas también funciona por zonas. Con `visibleTo` en un tipo, cada cosa va solo a los jugadores que pueden verla, también en las salas, y los sitios se cuentan redondeados a `grain` (por defecto una décima parte de `sight`): ver [Lo que puede ver cada jugador](/es/guide/open-world#lo-que-puede-ver-cada-jugador).

## El mundo

| `World` | |
|---|---|
| `move(input, kind?, name?)`, `guide(value)` | La entrada de este jugador, y su rumbo para su Eco |
| `view(kind)` | Lo que hay que dibujar: `state`, `echo`, `owner`, `name` |
| `affect(player, action, data, kind?, thing?)` | Algo que se hace a una cosa de un jugador; lo aplica su dueño |
| `spawn(kind, name, state?)`, `despawn` | Otra cosa que este jugador lleva para todos (un bot) |
| `presence(kind)` | `set(value)` y `others` |
| `match(id, { start, config, spawn })` | Una partida nueva en la sala: el tick 0 en `start` del reloj del hub, igual en todas las pantallas |
| `send(msg, to?)`, `on('message')` | A los jugadores de la sala, o a quienes ven a este jugador en el mundo abierto: estado de la sala de espera, una votación, chat |
| `players`, `on('join' \| 'leave')` | Jugadores con plaza válida, o a la vista en el mundo abierto (`leave` dice `far` cuando uno sale de la vista) |
| `scene`, `sight(distance)`, `focus(players)` | En una sala, en el mundo abierto o `alone`; hasta dónde ve; a quién recibe a ritmo completo además de los más cercanos |
| `crowd()`, `affectArea(center, radius, action, data)` | El resto de la multitud a la vista, como la ven los vecinos (`far` en el tipo), y aquellos que este jugador solo puede ver de lejos (`visibleTo`); una acción sobre cada cosa dentro de un área, llevada más allá de las conexiones de este jugador, firmada |
| `topic(name, { root, ordered, reduce, paths, upMs, fanout, checks, map })` | Algo que siguen muchos (un boss, un marcador, un documento), por dos árboles por defecto: `publish` en la raíz llega a todos, firmado (`ordered`: cada mensaje, en orden; `onGap`); `add` hace crecer el total de este jugador, contado una vez en la raíz, firmado y comprobado (`onTotal(all, added)`, `totalOf`); `set` su valor, combinado por el camino (`onValue`); `onData`, `latest`, `depth`, `size`, `map()` (el recuento de la multitud por celda), `close()`. Ver [Algo que siguen muchos](/es/guide/open-world#algo-que-siguen-muchos-un-boss-un-marcador-un-documento) |
| `shared(id, { spawn, step, importance, size, tickMs, near, predict, keep, crowd, gives, fresh, lead, fair, sleep })`, o `shared('chest:north-gate')` si su tipo está declarado en `things` con `shared` | Una cosa que lleva para todos un comité de los jugadores de aquí (un boss, la pelota, una puerta): uno dirige, los demás también ejecutan cada tick y lo confirman; que se vaya su líder no detiene a nadie, y ninguna acción se pierde ni se ejecuta dos veces; mientras sus ticks no cambian nada (una puerta que nadie abre) está quieta: un tick a sus miembros de vez en cuando, su estado a los demás una vez por segundo. `add(amount)`: el total de este jugador para ella (el daño de un golpe), contado una vez dirija quien dirija (el paso lo ve en `ctx.added`). `gives(before, after, tick)`: lo que da de valor un tick (un cofre cogido: un objeto para quien lo cogió); cuando el tick está confirmado, el comité firma un recibo `grant` por cada regalo (nunca el que lo recibe) y su líder lo envía al hub, que lo guarda una vez (necesita jueces con reputación entre ellos, o `committeeValuePerHour`); con un `kind` y `data`, una nota en el libro de cuentas del jugador en su lugar (un paso de una misión). `lead(state)`: quién debería dirigirla ahora (el jugador con la pelota): se le pasa la dirección, así lo que hace no espera a nadie. `attempt(name, data)`: como `act`, con `outcome` (`confirmed`, `conflict` si el paso la rechazó con `ctx.refuse`, `undone` si nunca corrió: en 3 s o nunca). `fair` (ms): cada acción corre solo cuando ha pasado ese tiempo desde que se hizo, así una hecha antes por un jugador más lejano va primero. `sleep: { space, version, wake(state, sleptMs) }`: en el mundo abierto, se guarda en el hub cuando los jugadores dejan de hacerle cosas (firmado por su comité, en un espacio que el hub tiene en `committeeSpaces`), y la despierta con ello el siguiente comité que empieza desde `spawn`. Es del sitio donde está: la de una sala es suya, y lo que tiene el juego en la mano sigue a este jugador de un sitio a otro. `keep(player)`: si un jugador puede llevarla ahora (está cerca y vivo), preguntado por este y por cada uno que ve; uno que ya no puede sale de su comité en el acto (un líder pasa antes el mando a su suplente). `crowd`: la sigue una multitud, por dos árboles, uno con raíz en su líder y otro en su suplente, que sigue cuando el líder se va (`{ map }`: cuántos de la multitud hay por celda, `map()`). `state`, `tick` (un miembro: el tick que toca por el reloj, sin esperar a los del líder), `predicted` (pasado el tick más nuevo del líder aquí: un miembro lo predice con las acciones que tiene; fuera del comité, el estado más nuevo corrido por sí solo mientras el siguiente llega tarde, sin acciones ni posiciones; `predict: 'late'`: un miembro solo mientras los ticks del líder llegan tarde), `newest` (el tick más nuevo del líder que tiene esta pantalla), `confirmed` (lo que se guarda va por él), `provisional` (menos miembros de los que pide su importancia, o sin leer aún lo que guardó al dormirse, y entonces no da nada), `leader`, `members`, `depth`, `act(name, data)`, `onState`, `close()`. Ver [Una cosa que llevan unos pocos](/es/guide/open-world#una-cosa-que-llevan-unos-pocos-un-boss-la-pelota-una-puerta) |
| `ambient(id, { at, tickMs, config })` | Una cosa que no es de nadie y no lleva nadie (el día y la noche, el tiempo, la ruta de una patrulla, los precios de un mercado): cada pantalla calcula su estado a partir de la hora del hub con `at(tick, ctx)` (el tick 0 es el 0 del reloj del hub, `tickMs` 1000 por defecto; `ctx.random()` igual en todas las pantallas para el mismo tick), sin comité y sin mensajes. `state`, `tick`, `onState(fn)` (cada tick nuevo), `close()`. Una cosa `shared` de importancia `ambient` se rechaza: es esto. |
| `published` | Lo que publica el staff, para este jugador: `news`, `notices`, `events`, `coming` (eventos que empiezan en la próxima hora), `config(key, fallback)`, `claim(id)`, `onChange(fn)`, `reader` (su idioma, etiquetas…). En las reglas de una cosa, `ctx.config`: lo mismo en todas las pantallas en el mismo tick. Mira [Noticias, eventos y configuración](/es/guide/operations#noticias-eventos-y-configuracion) |
| `status`, `on('status')` | El estado del hub: mantenimiento y su mensaje, la versión más nueva del juego |
| `on('version')`, `on('banned')` | Un jugador de aquí juega otra versión del juego: no ven las cosas del otro, y cada versión lleva sus propias cosas compartidas (sus reglas pueden ser otras), así que la más vieja debería recargar. El staff del hub baneó a este jugador (hasta cuándo), o lo deja volver (`null`): `session.verdicts()` dice por qué ([Avisos, veredictos y apelaciones](/es/guide/hub#avisos-veredictos-y-apelaciones)); a un jugador baneado nadie lo escucha, y `joinWorld` falla con `banned` |
| `on('room')`, `on('tick')`, `on('affected')` | Entrar o salir de una sala (`left`, `kicked`, `closed`, `lapsed`); después de cada tick; acciones aplicadas aquí |
| `now()`, `net()`, `leave()` | La hora del hub; la lectura `?net` (ruta y tiempo de ida y vuelta de cada enlace, Ecos, `waits: 0`, `nat`: la red de este jugador, `nearby`: jugadores a la vista); salir |

Declara una cosa compartida una vez, en `things`, y todos los jugadores del juego conocen sus reglas: los que están cerca la corren por su nombre, y uno que está lejos puede [vigilar lo que da](/es/guide/how-it-works#quien-vigila-al-comite) (`witness: false`: este jugador no vigila las de nadie).

```ts
import { joinWorld, shared } from 'mesh2play';

type Chest = { open: string | null };
const chest = shared<Chest, null>({
  spawn: () => ({ open: null }),
  step: (c, actions) => ({ open: c.open ?? actions.find((a) => a.name === 'open')?.by ?? null }),
  gives: (was, is) => (is.open && !was.open ? [{ id: 'gold', player: is.open, add: { gold: 50 } }] : []),
  fresh: (c) => !c.open,
});
const world = await joinWorld({ hub, game: { id: 'arena', version: '1' }, things: { hero, chest }, sight: 300 });
world.shared<Chest, null>('chest:north-gate').act('open', null);
```

La forma por defecto entre jugadores es `connectWeb`, que se abre una vez al entrar el jugador: WebRTC con el STUN del hub, la malla del juego, y Weave para quien no tiene enlace directo; una conexión nueva con un jugador al que llega una de las conexiones de este jugador se señaliza a través de él, sellada (`ConnectOptions.sign`, la clave del aparato), no por el hub. Entra en cada escena: una sala (sus jugadores, en la sala `r:<id>` del hub, todos conectados) o el mundo abierto (`w:<juego>`: contactos a los que pedir sitio, conexiones solo con los jugadores cercanos). `connect` permite otra (`GameLinks`; los tests usan una red simulada; `hold` y `unhold` mantienen una conexión para un árbol en cualquier escena; `placeOf` y `rttOf`, dónde están los jugadores en el Netmap y la ida y vuelta medida a cada uno, hacen que el líder de una cosa compartida sea el miembro más cercano a los demás; `sameNetwork`, si un jugador está en la red de este, deja a los demás miembros de una cosa compartida fuera de la red de su líder). `edges` (opcional) envía la señalización a hubs edge en lugar del hub principal: ver [para qué sirven y lo que cuestan](/es/guide/hub#con-joinworld-opcional-y-cuando-merece-la-pena). `parseRoomRef` lee un código, un enlace o un token. `own`, `presence`, `committeeSize` y `Mesh2Play` vienen de los paquetes de debajo, que se pueden seguir usando por separado.

[API completa →](/api/)
