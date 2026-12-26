# mesh2play

La única entrada. Un juego declara qué es cada cosa y llama a `joinWorld`: el jugador inicia sesión (o juega como invitado), se conecta con los jugadores del juego, juega en salas con plazas firmadas por el hub o en el mundo abierto con los jugadores cercanos, y se encarga de lo que controla, así que nadie espera a nadie. Quien pierde la señal, bloquea el móvil o cambia de pestaña se queda donde estaba hasta que vuelve, y quien recarga la página vuelve a su sala; quien sale o es expulsado desaparece de todas las pantallas al instante. [Cómo funciona](/es/guide/how-it-works) cuenta lo que pasa por debajo.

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
| `match({ type, size, skill, queue, party })` | Jugadores de nivel parecido: un `Matching` (`waiting`, `ready`, `cancel()`) que acaba en una sala solo para ellos ([Emparejamiento](/es/recipes/matchmaking)) |
| `resume(within?)` | De vuelta a la sala en la que estaba este jugador cuando su página se cerró o se recargó, o la descartó un móvil con poca memoria; `null` si no hay ninguna, fue hace más de 5 minutos, la tiene abierta otra pestaña, o la sala ya no existe o está llena |
| `list({ type, filter })` | Salas públicas, de más llena a menos |

Una `Room` tiene su `code`, `owner`, `players`, `spectators`, `members` (con `away` mientras se reconecta), `settings` y la `seat` de este jugador. Su dueño puede `kick(player, { ban })`, `lock()`, `transfer(player)`, `update(settings)` e `invite(accounts)`; cualquiera crea un `link()` (firmado, con caducidad y usos). `leave()` libera el sitio al instante. `on('change')` la sigue.

Dentro de una sala, cada jugador enseña su plaza a los demás (`SeatedLinks`): un mensaje de quien no tiene plaza válida se ignora, así que los límites y las expulsiones del hub se cumplen aunque lo presente un vecino. La plaza se renueva cada 20 s; un jugador que deja de renovarla la conserva los `holdSeconds` del tipo mientras su Eco sigue jugando, y después los demás lo quitan. Si vuelve más tarde y hay sitio, entra otra vez solo; si no, `on('room')` dice `lapsed`. Si la misma cuenta entra en otro dispositivo, o en otra pestaña, su plaza pasa allí y el primero lo sabe: `elsewhere`. Cerrar la página sale de la sala al instante.

Para que un jugador vuelva tras recargar, llama a `resume` antes de enseñar el menú. `session.lastRoom(game)` dice, sin conectarse a nada, si hay una sala a la que volver:

```ts
if (await session.lastRoom('my-game')) {
  const world = await joinWorld({ hub: session, game: { id: 'my-game', version: '1' }, things });
  if (await world.rooms.resume()) startPlaying(world);
}
```

Vuelve la sala, no la partida: pide a los demás lo que tu juego guarde del jugador (su corredor, su mano de cartas) y haz `spawn` de su cosa con ello, como hace [Platform Race](/es/games/platform-race).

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
| `view(kind)` | Lo que hay que dibujar: `state`, `echo` (hace un momento que no se sabe nada de él), `away` (su jugador no está mirando: página en segundo plano, móvil bloqueado), `input`, `owner`, `name`; `exact`, el estado sin suavizar, para las reglas (quién toca a quién); `last`, el último que envió su dueño |
| `affect(player, action, data, kind?, thing?)` | Algo que se hace a una cosa de un jugador; lo aplica su dueño |
| `spawn(kind, name, state?)`, `despawn` | Otra cosa que este jugador lleva para todos (un bot) |
| `presence(kind)` | `set(value)` y `others` |
| `match(id, { start, config, spawn })` | Una partida nueva en la sala: el tick 0 en `start` del reloj del hub, igual en todas las pantallas; `config` es lo que `ctx.config` añade para sus cosas propias. Una cosa compartida es de la sala: ponle el nombre de la partida (`goal:<partida>`) para tener una nueva en cada una |
| `send(msg, to?)`, `on('message')` | A los jugadores de la sala, o a quienes ven a este jugador en el mundo abierto: estado de la sala de espera, una votación, chat |
| `players`, `on('join' \| 'leave')` | Jugadores con plaza válida, o a la vista en el mundo abierto (`leave` dice `far` cuando uno sale de la vista) |
| `scene`, `sight(distance)`, `focus(players)` | En una sala, en el mundo abierto o `alone`; hasta dónde ve; a quién recibe a ritmo completo además de los más cercanos |
| `crowd()`, `affectArea(center, radius, action, data)` | El resto de la multitud a la vista, como la ven los vecinos (`far` en el tipo), y aquellos que este jugador solo puede ver de lejos (`visibleTo`); una acción sobre cada cosa dentro de un área, llevada más allá de las conexiones de este jugador, firmada |
| `topic(name, { root, ordered, reduce, paths, upMs, fanout, checks, map })` | Algo que siguen muchos (un boss, un marcador, un documento), por dos árboles por defecto: `publish` en la raíz llega a todos, firmado (`ordered`: cada mensaje, en orden; `onGap`); `add` hace crecer el total de este jugador, contado una vez en la raíz, firmado y comprobado (`onTotal(all, added)`, `totalOf`); `set` su valor, combinado por el camino (`onValue`); `onData`, `latest`, `depth`, `size`, `map()` (el recuento de la multitud por celda), `close()`. Ver [Algo que siguen muchos](/es/guide/open-world#algo-que-siguen-muchos-un-boss-un-marcador-un-documento) |
| `shared(id, { spawn, step, importance, size, tickMs, near, predict, keep, crowd, gives, fresh, lead, fair, sleep })`, o `shared('chest:north-gate')` si su tipo está declarado en `things` con `shared` | Una cosa que lleva para todos un comité de los jugadores de aquí (un boss, la pelota, una puerta): uno dirige, los demás también ejecutan cada tick y lo confirman; que se vaya su líder no detiene a nadie, y ninguna acción se pierde ni se ejecuta dos veces; mientras sus ticks no cambian nada (una puerta que nadie abre) está quieta: un tick a sus miembros de vez en cuando, su estado a los demás una vez por segundo. `add(amount)`: el total de este jugador para ella (el daño de un golpe), contado una vez dirija quien dirija (el paso lo ve en `ctx.added`). `gives(before, after, tick)`: lo que da de valor un tick (un cofre cogido: un objeto para quien lo cogió); cuando el tick está confirmado, el comité firma un recibo `grant` por cada regalo (nunca el que lo recibe) y su líder lo envía al hub, que lo guarda una vez (necesita jueces con reputación entre ellos, o `committeeValuePerHour`); con un `kind` y `data`, una nota en el libro de cuentas del jugador en su lugar (un paso de una misión). `lead(state)`: quién debería dirigirla ahora (el jugador con la pelota): se le pasa la dirección, así lo que hace no espera a nadie. `attempt(name, data)`: como `act`, con `outcome` (`confirmed`, `conflict` si el paso la rechazó con `ctx.refuse`, `undone` si nunca corrió: en 3 s o nunca). `fair` (ms): cada acción corre solo cuando ha pasado ese tiempo desde que se hizo, así una hecha antes por un jugador más lejano va primero. `sleep: { space, version, wake(state, sleptMs) }`: en el mundo abierto, se guarda en el hub cuando los jugadores dejan de hacerle cosas (firmado por su comité, en un espacio que el hub tiene en `committeeSpaces`), y la despierta con ello el siguiente comité que empieza desde `spawn`. Es del sitio donde está: la de una sala es suya, y lo que tiene el juego en la mano sigue a este jugador de un sitio a otro. `keep(player)`: si un jugador puede llevarla ahora (está cerca y vivo), preguntado por este y por cada uno que ve; uno que ya no puede sale de su comité en el acto (un líder pasa antes el mando a su suplente). `crowd`: la sigue una multitud, por dos árboles, uno con raíz en su líder y otro en su suplente, que sigue cuando el líder se va (`{ map }`: cuántos de la multitud hay por celda, `map()`). `state`, `tick` (un miembro: el tick que toca por el reloj, sin esperar a los del líder), `predicted` (pasado el tick más nuevo del líder aquí: un miembro lo predice con las acciones que tiene; fuera del comité, el estado más nuevo corrido por sí solo mientras el siguiente llega tarde, sin acciones ni posiciones; `predict: 'late'`: un miembro solo mientras los ticks del líder llegan tarde), `newest` (el tick más nuevo del líder que tiene esta pantalla), `confirmed` (lo que se guarda va por él), `provisional` (menos miembros de los que pide su importancia, o sin leer aún lo que guardó al dormirse, y entonces no da nada), `leader`, `members`, `depth`, `act(name, data)`, `onState`, `close()`. Ver [Una cosa que llevan unos pocos](/es/guide/open-world#una-cosa-que-llevan-unos-pocos-un-boss-la-pelota-una-puerta) |
| `turns('table')` | Algo que se juega por turnos o jugada a jugada (un tablero, cartas, una votación), de un tipo declarado con `turns({ start, turn, valid, apply, time })`: `state`, `turn`, `mine`, `left` (ms de este turno), `moves`; `may(move)`, `play(move)` (se ve al momento; su `outcome`), `onMove`, `onState`; `thing`, la cosa compartida de debajo. Ver [Por turnos](/es/guide/turns) |
| `lockstep(world, { match, players, start, sim, input, emptyInput, tickMs, … })` | Una partida que cada pantalla de la sala ejecuta entera, con rollback o solo con órdenes (`maxPrediction: 0`): `play` (el `Netplay`), `tick`, `alpha`, `leave()`. Ver [Online tan fácil como en local](/es/recipes/netplay) |
| `channel` | Los jugadores de la sala uno a uno, con sus plazas comprobadas (`broadcast`, `send`, `onMessage`, fiable o no), para una pieza tuya; null fuera de una sala y con más de 16 plazas |
| `ambient(id, { at, tickMs, config })` | Una cosa que no es de nadie y no lleva nadie (el día y la noche, el tiempo, la ruta de una patrulla, los precios de un mercado): cada pantalla calcula su estado a partir de la hora del hub con `at(tick, ctx)` (el tick 0 es el 0 del reloj del hub, `tickMs` 1000 por defecto; `ctx.random()` igual en todas las pantallas para el mismo tick), sin comité y sin mensajes. `state`, `tick`, `onState(fn)` (cada tick nuevo), `close()`. Una cosa `shared` de importancia `ambient` se rechaza: es esto. |
| `published` | Lo que publica el staff, para este jugador: `news`, `notices`, `events`, `coming` (eventos que empiezan en la próxima hora), `config(key, fallback)`, `claim(id)`, `onChange(fn)`, `reader` (su idioma, etiquetas…). En las reglas de una cosa, `ctx.config`: lo mismo en todas las pantallas en el mismo tick. Mira [Noticias, eventos y configuración](/es/guide/operations#noticias-eventos-y-configuracion) |
| `status`, `on('status')` | El estado del hub: mantenimiento y su mensaje, la versión más nueva del juego |
| `on('version')`, `on('banned')` | Un jugador de aquí juega otra versión del juego: no ven las cosas del otro, y cada versión lleva sus propias cosas compartidas (sus reglas pueden ser otras), así que la más vieja debería recargar. El staff del hub baneó a este jugador (hasta cuándo), o lo deja volver (`null`): `session.verdicts()` dice por qué ([Avisos, veredictos y apelaciones](/es/guide/hub#avisos-veredictos-y-apelaciones)); a un jugador baneado nadie lo escucha, y `joinWorld` falla con `banned` |
| `on('room')`, `on('tick')`, `on('affected')` | Entrar o salir de una sala (`left`, `kicked`, `closed`, `lapsed`, `elsewhere`); después de cada tick; acciones aplicadas aquí |
| `now()`, `net()`, `leave()` | La hora del hub; la lectura `?net` (ruta y tiempo de ida y vuelta de cada enlace, Ecos, `waits: 0`, `nat`: la red de este jugador, `nearby`: jugadores a la vista, `full`: su [subida está llena](/es/guide/weave#cuando-la-subida-de-un-jugador-esta-llena)); salir |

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

La forma por defecto entre jugadores es `connectWeb`, que se abre una vez al entrar el jugador: WebRTC con el STUN del hub, la malla del juego, y Weave para quien no tiene enlace directo; una conexión nueva con un jugador al que llega una de las conexiones de este jugador se señaliza a través de él, sellada (`ConnectOptions.sign`, la clave del aparato), no por el hub. Entra en cada escena: una sala (sus jugadores, en la sala `r:<id>` del hub, todos conectados) o el mundo abierto (`w:<juego>`: contactos a los que pedir sitio, conexiones solo con los jugadores cercanos). `connect` permite otra (`GameLinks`; los tests usan una red simulada; `hold` y `unhold` mantienen una conexión para un árbol en cualquier escena; `placeOf` y `rttOf`, dónde están los jugadores en el Netmap y la ida y vuelta medida a cada uno, hacen que el líder de una cosa compartida sea el miembro más cercano a los demás; `sameNetwork`, si un jugador está en la red de este, deja a los demás miembros de una cosa compartida fuera de la red de su líder; `carries`, si un jugador está en un ordenador, hace que cuente más que un móvil para llevar una). `edges` (opcional) envía la señalización a hubs edge en lugar del hub principal: ver [para qué sirven y lo que cuestan](/es/guide/hub#con-joinworld-opcional-y-cuando-merece-la-pena). `parseRoomRef` lee un código, un enlace o un token. `own`, `presence`, `committeeSize` y `Mesh2Play` vienen de los paquetes de debajo, que se pueden seguir usando por separado.

## La sesión: `Mesh2Play`

La cuenta, la clave del dispositivo, los guardados y lo que se juega sin conexión, con valores seguros. `joinWorld` crea una con la dirección del hub; créala tú para que el jugador entre antes con su cuenta, o para un juego sin mundo. Mira [SDK en 5 minutos](/es/guide/sdk).

| API | Para qué |
|---|---|
| `Mesh2Play.create({ hubUrl?, store?, fetch?, namespace? })` | Restaura sesión, clave del dispositivo y registro offline |
| `register` / `login` / `loginWithGoogle` / `logout` | Cuentas (la clave del dispositivo se registra sola). `hub.status()` dice si el hub admite invitados y entrar con Google (`signIn`), y el id de cliente para el botón |
| `playAsGuest` / `upgrade` / `upgradeWithGoogle` | Jugar sin correo; más tarde la misma cuenta, con sus personajes, pasa a ser completa ([Invitados](/es/guide/hub#invitados)) |
| `load()` / `save(version, data)` | Partida en la nube con versiones optimistas |
| `loot(boxId)` / `claimLoot(boxId)` | `Rng` sellado (hub, igual hasta reclamarlo) o encadenado (offline); `claimLoot` lanza `conflict` si otro dispositivo de la cuenta ya lo recogió |
| `record(tick, action)` / `sync()` / `attempts()` | Cadena de intentos y detección de repeticiones |
| `close()` | Suelta el registro offline para que el juego abierto de nuevo pueda registrar al momento (se hace solo al cerrar o recargar la página) |
| `banned` / `verdicts(appeal?)` | La cuenta con la que este dispositivo inició sesión por última vez, o lo intentó, si el staff del hub la baneó; qué se decidió sobre ella y por qué, y su apelación ([Avisos, veredictos y apelaciones](/es/guide/hub#avisos-veredictos-y-apelaciones)) |
| `edge(url)` | Cliente para un hub edge regional (ticket que se renueva solo) |
| `worlds(edgeUrls?)` | Datos del selector de servidor, sumando los conectados de los edges |
| `rebuild(initial, reducer, after?)` | Estado con valor reconstruido desde el libro de recibos finales |
| `buildManifest` / `verifyAsset` / `AssetLoader` | Assets direccionados por contenido, integridad, espejos |
| `MemoryStore` | `KeyValueStore` en memoria para tests y bots |

## En la pantalla

Controles, proyección y suavizado, para cualquier motor: Phaser, PixiJS, Three.js, Canvas 2D o WebGL.

### Acciones: teclado, mando y táctil

En un juego que se envía como entradas (rollback, `Netplay`), nombra las acciones una vez y léelas como una máscara de bits por tick, use el jugador lo que use:

```ts
const input = new ActionInput(['left', 'right', 'jump', 'item'] as const, {
  bindings: {
    keys: { left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], jump: ['Space', 'ArrowUp'], item: ['KeyE'] },
    pad: { left: ['a0-', 'b14'], right: ['a0+', 'b15'], jump: ['b0'], item: ['b2'] },
  },
  storageKey: 'mi-juego.controles',
});
input.touch(document.getElementById('boton-saltar')!, 'jump'); // botones en pantalla para móviles
play.tick(input.read());                                        // bit 0 = left, bit 1 = right, bit 2 = jump…
```

- Las **teclas** son `KeyboardEvent.code` (la misma tecla física en cualquier distribución). Los controles del **mando** usan la disposición estándar del navegador: `'b0'` es el botón 0 y `'a0-'` / `'a0+'` el stick izquierdo a la izquierda / a la derecha. No hace falta ninguna librería: el navegador encuentra los mandos emparejados por Bluetooth o conectados por USB, pero solo los muestra a la página después de pulsar un botón en uno (una norma de privacidad), así que pide al jugador que pulse un botón. `padConnected` dice cuándo hay uno; `pad: 1` lee solo el segundo mando (dos jugadores en una pantalla).
- **Cambiar los controles:** `capture('keys' | 'pad')` espera la siguiente tecla o control del mando (Escape cancela) y `bind(action, device, codes)` la guarda; una tecla que pasa a una acción deja las demás. `bindings` y `label(code)` sirven para una pantalla de controles; `reset()` vuelve a los de por defecto.
- El teclado se ignora mientras se escribe en un campo de texto, Intro y Espacio sobre un botón con el foco pulsan ese botón (un menú sobre el juego), una tecla asignada no desplaza la página y todo lo pulsado se suelta cuando la ventana pierde el foco. Cada dedo en pantalla se sigue por separado, así que levantar uno nunca suelta otro.
- `press(action, source)` / `release(action, source)` mantienen una acción desde tu propio código.

### Controles

```ts
const stick = new VirtualJoystick(document.getElementById('zona-izquierda')!, { radius: 60, runThreshold: 0.75 });
const keys = new KeyboardDirection();        // WASD/flechas + Mayús para correr

const enviar = ({ dir, run }: DirectionState) => net.send({ t: 'input', dir: screenDirToIsoDir(dir), run });
stick.onChange(enviar);
keys.onChange(enviar);
```

- Solo se avisa cuando algo cambia, así que la red nunca se inunda.
- `screenDirToIsoDir` convierte «arriba en pantalla» en «noroeste del mapa».
- El teclado se ignora mientras se escribe en el chat.
- El joystick usa *pointer events* (dedo y ratón por igual). Personalízalo con la clase CSS `m2p-joystick`.

### Proyección isométrica

```ts
const iso = new IsoProjection(64, 32);       // rombo de 64x32 px
const { sx, sy } = iso.toScreen(x, y);       // centro de la casilla
const tile = iso.toTile(ratonX - camX, ratonY - camY);
sprite.zIndex = iso.depth(x, y, capa);       // orden de dibujado
```

### Interpolación

```ts
const buf = new InterpolationBuffer(100, { extrapolateMs: 150 }); // dibuja 100 ms en el pasado
buf.push(performance.now(), e.x, e.y);        // al recibir datos
const p = buf.sample(performance.now());      // en cada frame
buf.reset(t, x, y);                           // teletransporte
```

`extrapolateMs`: si la siguiente posición llega tarde o se pierde, sigue moviéndolo a su última velocidad hasta ese tiempo en vez de congelarlo (por defecto 0). Que sea corto (100–250 ms). Mira [Ocultar la latencia](/es/guide/latency#interpolacion-de-entidades-mostrar-a-los-demas-jugadores).

Para 3D, `InterpolationBuffer.push(t, x, y, z)` y `sample()` llevan la altura, y `lerpAngle(a, b, k)` gira por el camino corto. Mira [Juegos 3D](/es/guide/3d).

### Idiomas

Aparte, en `mesh2play/i18n`, sobre [i18next](https://www.i18next.com/) (`npm i i18next`): solo lo lleva la página que lo usa.

```ts
import { createI18n, setLanguage, translateDom } from 'mesh2play/i18n';

const i18n = await createI18n({
  resources: { en: { translation: en }, es: { translation: es }, pt: { translation: pt } },
  fallback: 'en',
});
i18n.t('loot.picked', { item: i18n.t('item.bronze_sword') });
await setLanguage(i18n, 'pt');               // se recuerda en localStorage
translateDom(i18n);                           // <button data-i18n="menu.play"></button>
```

`translateDom` también rellena `aria-label`, `title`, `alt` y `placeholder` desde `data-i18n-aria-label`, `data-i18n-title`, `data-i18n-alt` y `data-i18n-placeholder` (`<button data-i18n-aria-label="menu.close">✕</button>`), para que un lector de pantalla hable el idioma del jugador. `createI18n` pone `<html lang>` y `<html dir>`: las páginas en árabe, hebreo, persa y urdu se maquetan de derecha a izquierda (usa propiedades lógicas de CSS, `margin-inline-start`, para que tu maquetación lo siga). El joystick queda oculto para los lectores de pantalla; para jugar con teclado está `KeyboardDirection`.

Buena práctica: el servidor envía **claves** (`{ t: 'sys', key: 'loot.picked', p: { item: 'bronze_sword' } }`) y el cliente las traduce. Añadir un idioma es un archivo JSON.

[Referencia completa (inglés) →](/api/)

## Otras utilidades

| Export | Para qué sirve |
|---|---|
| `detectLanguage(supported)` | El mejor idioma soportado según las preferencias del navegador. |
| `keysToDir(pressed)` / `vectorToDir(dx, dy, deadzone?)` | Dirección de pantalla 0–7 a partir de teclas pulsadas o de un vector de stick (`-1` = ninguna). |
| `needsUpdate(mine, newest)` | Si esta versión del juego es más antigua que la última que anuncia el hub. |
| `VERSION` | La versión de la librería. |

[API completa (en inglés) →](/api/)
